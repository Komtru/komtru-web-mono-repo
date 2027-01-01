// M13 against a real database: what only Postgres proves. Needs migration 0061; skipped unless
// KOMTRU_INFRA_TESTS=1 (the orchestrator's run, never an implementer's).
//
// The subscribers and services are called inside a transaction exactly as the bus and the routes call them, so what
// is asserted is what they wrote, in the shape the console reads it back.
import { describe, expect, it, beforeEach } from 'vitest';
import {
  getReview,
  listReviews,
  openManualReview,
  resolveReview,
  restrictFromReview,
  reviewCounts,
  takeReview,
} from '../../../src/modules/risk/services/cases.service.js';
import type { PayoutHoldPort, RiskPorts, StaffActor } from '../../../src/modules/risk/services/ports.js';
import {
  activeRestrictions,
  approveRestriction,
  isPayoutRestricted,
  isTradeRestricted,
  liftRestriction,
  requestReviewerRestriction,
} from '../../../src/modules/risk/services/restrictions.service.js';
import { seedRiskRules } from '../../../src/modules/risk/services/seed.js';
import { recordSignal } from '../../../src/modules/risk/services/signals.service.js';
import { onDeviceRegistered, onSignedIn } from '../../../src/modules/risk/services/subscribers.js';
import {
  addEntry,
  approveEntry,
  removeEntry,
  listScreeningHits,
  listWatchlist,
} from '../../../src/modules/risk/services/watchlist.service.js';
import { infraEnabled } from '../../support/db-urls.js';
import { useTestDatabase } from '../../support/db.js';
import { outboxEventTypes, seedUser } from '../identity/support.js';

describe.runIf(infraEnabled)('risk (T-101)', () => {
  const t = useTestDatabase();
  const db = () => t.db();
  let now: Date;
  let subject: string;
  let alice: StaffActor;
  let bob: StaffActor;
  let held: { holdType: string; source: string; expiresAt: Date | null }[];
  let released: string[];

  const payoutHolds: PayoutHoldPort = {
    place: (_tx, input) => {
      held.push({ holdType: input.holdType, source: input.source, expiresAt: input.expiresAt });
      return Promise.resolve({ id: crypto.randomUUID() });
    },
    release: (_tx, input) => {
      released.push(input.holdId);
      return Promise.resolve();
    },
  };
  const ports: RiskPorts = { payoutHolds, hashPhone: (n) => `hash:${n}` };
  const deps = () => ({ db: db(), ports, singleReviewerMaxHours: () => Promise.resolve(24), now: () => now });
  const staff = async (): Promise<StaffActor> => ({
    userId: (await seedUser(t.app())).userId,
    roles: ['FRAUD_ANALYST'],
  });
  const signal = (type: string, at = now) =>
    db().transaction((tx) =>
      recordSignal(tx, ports, { userId: subject, signalType: type, sourceEvent: 'test', now: at }),
    );
  interface RestrictionRow {
    type: string;
    source_type: string;
    source_id: string;
    status: string;
    expires_at: Date | null;
    requested_by: string | null;
  }
  const restrictionRows = async () =>
    (
      await t
        .owner()
        .query<RestrictionRow>('SELECT * FROM risk.restrictions WHERE user_id = $1 ORDER BY created_at', [
          subject,
        ])
    ).rows;

  beforeEach(async () => {
    now = new Date('2026-11-29T09:00:00.000Z');
    held = [];
    released = [];
    subject = (await seedUser(t.app())).userId;
    alice = await staff();
    bob = await staff();
    await seedRiskRules(db());
  });

  describe('signals and rules', () => {
    it('records a fact, keeps the score internal and publishes the event', async () => {
      await signal('SESSION_REUSE');
      const { rows } = await t.owner().query('SELECT * FROM risk.profiles WHERE user_id = $1', [subject]);
      expect(rows[0]).toMatchObject({ signal_count_30d: 1, score: '1.00' });
      expect(await outboxEventTypes(t.owner())).toContain('risk.signal.recorded');
    });

    it('keeps signals append-only, even against the owner', async () => {
      await signal('SESSION_REUSE');
      await expect(t.owner().query('UPDATE risk.signals SET signal_type = $1', ['X'])).rejects.toMatchObject({
        code: 'KT001',
      });
      await expect(t.owner().query('DELETE FROM risk.signals')).rejects.toMatchObject({ code: 'KT001' });
    });

    it('holds payouts for 24 hours on the third decline in an hour, and opens one review', async () => {
      await signal('PAYMENT_DECLINED');
      await signal('PAYMENT_DECLINED');
      expect(await restrictionRows()).toHaveLength(0);
      await signal('PAYMENT_DECLINED');

      const [restriction] = await restrictionRows();
      expect(restriction).toMatchObject({
        type: 'PAYOUT_HOLD',
        source_type: 'RULE',
        source_id: 'VELOCITY_PAYMENT_DECLINE',
        status: 'ACTIVE',
      });
      expect(new Date(restriction!.expires_at!).getTime() - now.getTime()).toBe(24 * 3_600_000);
      expect(held).toEqual([
        expect.objectContaining({ holdType: 'PAYOUT_HOLD', source: 'RISK_RULE:VELOCITY_PAYMENT_DECLINE' }),
      ]);
      expect(await isPayoutRestricted(db(), subject, now)).toBe(true);
      expect(await isTradeRestricted(db(), subject, now)).toBe(false);

      // A fourth decline while the hold stands adds a fact and nothing else.
      await signal('PAYMENT_DECLINED');
      expect(await restrictionRows()).toHaveLength(1);
      const { rows: cases } = await t
        .owner()
        .query<{ id: string }>('SELECT * FROM risk.review_cases WHERE user_id = $1', [subject]);
      expect(cases).toHaveLength(1);
      expect(cases[0]).toMatchObject({
        status: 'OPEN',
        category: 'PAYMENTS',
        triggered_by: 'VELOCITY_PAYMENT_DECLINE',
      });
      const { rows: indexed } = await t
        .owner()
        .query<{ type: string; subject_type: string }>(
          `SELECT type, subject_type FROM cases.cases WHERE subject_id = $1`,
          [cases[0]?.id],
        );
      expect(indexed).toEqual([{ type: 'FRAUD', subject_type: 'risk_review' }]);
    });

    it('does not count declines outside the window', async () => {
      const old = new Date(now.getTime() - 3 * 3_600_000);
      await signal('PAYMENT_DECLINED', old);
      await signal('PAYMENT_DECLINED', old);
      await signal('PAYMENT_DECLINED');
      expect(await restrictionRows()).toHaveLength(0);
    });

    it('refuses, in the database, a rule-sourced restriction with no end (D1)', async () => {
      await expect(
        t.owner().query(
          `INSERT INTO risk.restrictions (user_id, type, source_type, source_id, reason, applied_at)
           VALUES ($1, 'TRADE_HOLD', 'RULE', 'X', 'because', now())`,
          [subject],
        ),
      ).rejects.toMatchObject({ code: '23514' });
    });
  });

  describe('a reviewer', () => {
    const open = async () => {
      const review = await openManualReview(
        { db: db() },
        { actor: alice, subject, category: 'BEHAVIOUR', reason: 'Nine cancellations' },
      );
      await takeReview({ db: db() }, { actor: alice, id: review.id });
      return review;
    };

    it('opens a review by hand, once per person, and takes it', async () => {
      const review = await open();
      const again = await openManualReview(
        { db: db() },
        { actor: bob, subject, category: 'IDENTITY', reason: 'Also this' },
      );
      expect(again.id).toBe(review.id);
      expect((await reviewCounts(db())).open).toBe(1);
      const list = await listReviews(db(), { view: 'open', page: 1, limit: 20 });
      expect(list.items[0]).toMatchObject({ id: review.id, status: 'IN_REVIEW', ownerUserId: alice.userId });
    });

    it('pauses trades for a day alone, and a freeze needs a second person who is not the one who asked', async () => {
      const review = await open();
      const pause = await restrictFromReview(deps(), {
        actor: alice,
        id: review.id,
        type: 'TRADE_HOLD',
        hours: 24,
        reason: 'Pause',
      });
      expect(pause.awaitingApproval).toBe(false);
      expect(await isTradeRestricted(db(), subject, now)).toBe(true);

      const freeze = await restrictFromReview(deps(), {
        actor: alice,
        id: review.id,
        type: 'FULL_FREEZE',
        hours: null,
        reason: 'Freeze',
      });
      expect(freeze.awaitingApproval).toBe(true);
      expect(held).toHaveLength(0);
      expect(await isPayoutRestricted(db(), subject, now)).toBe(false);

      await expect(
        approveRestriction(deps(), { actor: alice, id: freeze.restriction.id, reason: 'Me' }),
      ).rejects.toMatchObject({ status: 403 });
      const approved = await approveRestriction(deps(), {
        actor: bob,
        id: freeze.restriction.id,
        reason: 'Agreed',
      });
      expect(approved).toMatchObject({ status: 'ACTIVE', approvedBy: bob.userId, expiresAt: null });
      expect(held.map((h) => h.holdType)).toEqual(['FULL_FREEZE']);
      expect(await isPayoutRestricted(db(), subject, now)).toBe(true);
    });

    it('refuses, in the database, a self-approved restriction', async () => {
      const review = await open();
      const freeze = await restrictFromReview(deps(), {
        actor: alice,
        id: review.id,
        type: 'FULL_FREEZE',
        hours: null,
        reason: 'Freeze',
      });
      await expect(
        t
          .owner()
          .query('UPDATE risk.restrictions SET approved_by = $2 WHERE id = $1', [
            freeze.restriction.id,
            alice.userId,
          ]),
      ).rejects.toMatchObject({ code: '23514' });
    });

    it('lifts one early, releasing the ledger hold', async () => {
      const review = await open();
      const pay = await restrictFromReview(deps(), {
        actor: alice,
        id: review.id,
        type: 'PAYOUT_HOLD',
        hours: 12,
        reason: 'Hold',
      });
      expect(held).toHaveLength(1);
      await liftRestriction(deps(), { actor: bob, id: pay.restriction.id, reason: 'Seller explained' });
      expect(released).toHaveLength(1);
      expect(await activeRestrictions(db(), subject, now)).toHaveLength(0);
      await expect(
        liftRestriction(deps(), { actor: bob, id: pay.restriction.id, reason: 'again' }),
      ).rejects.toMatchObject({ status: 409 });
    });

    it('may not restrict or review their own account, and only the one who took a review decides it', async () => {
      await expect(
        requestReviewerRestriction(
          { ...deps() },
          {
            actor: alice,
            userId: alice.userId,
            type: 'TRADE_HOLD',
            hours: 1,
            reason: 'x',
            reviewCaseId: null,
          },
        ),
      ).rejects.toMatchObject({ status: 403 });
      const review = await open();
      await expect(
        resolveReview(deps(), { actor: bob, id: review.id, outcome: 'CLEARED', reason: 'Not mine' }),
      ).rejects.toMatchObject({ status: 403 });
    });

    it('clearing lifts what a rule applied, and closes the indexed case', async () => {
      for (let n = 0; n < 3; n += 1) await signal('PAYMENT_DECLINED');
      const [review] = (await listReviews(db(), { view: 'open', page: 1, limit: 5 })).items;
      await takeReview({ db: db() }, { actor: alice, id: review!.id });
      expect(await isPayoutRestricted(db(), subject, now)).toBe(true);
      await resolveReview(deps(), {
        actor: alice,
        id: review!.id,
        outcome: 'CLEARED',
        reason: 'Card issuer outage',
      });
      expect(await isPayoutRestricted(db(), subject, now)).toBe(false);
      expect(released).toHaveLength(1);
      const detail = await getReview(db(), {
        id: review!.id,
        viewerUserId: alice.userId,
        singleReviewerMaxHours: 24,
        now,
      });
      expect(detail.status).toBe('CLEARED');
      const { rows } = await t
        .owner()
        .query<{ state: string }>(`SELECT state FROM cases.cases WHERE subject_id = $1`, [review!.id]);
      expect(rows[0]?.state).toBe('CLOSED');
      expect(await outboxEventTypes(t.owner())).toContain('risk.case.resolved');
    });

    it('confirming fraud files an indefinite freeze that a second person must approve', async () => {
      const review = await open();
      await resolveReview(deps(), {
        actor: alice,
        id: review.id,
        outcome: 'CONFIRMED_FRAUD',
        reason: 'Seen the listings',
      });
      const [freeze] = await restrictionRows();
      expect(freeze).toMatchObject({
        type: 'FULL_FREEZE',
        status: 'PENDING_APPROVAL',
        requested_by: alice.userId,
      });
      expect(await isTradeRestricted(db(), subject, now)).toBe(false);
    });

    it('never puts a risk score in what the console reads', async () => {
      const review = await open();
      await signal('SESSION_REUSE');
      const detail = await getReview(db(), {
        id: review.id,
        viewerUserId: alice.userId,
        singleReviewerMaxHours: 24,
        now,
      });
      expect(JSON.stringify(detail)).not.toMatch(/score/i);
    });
  });

  describe('watchlists', () => {
    const device = 'abcdef0123456789abcdef';

    it('lists a review entry at once, and a block only once a second person approves it', async () => {
      const review = await addEntry(deps(), {
        actor: alice,
        kind: 'DEVICE',
        value: device,
        effect: 'REVIEW',
        reason: 'Seen on 3 accounts',
        expiresInDays: 30,
      });
      expect(review.status).toBe('ACTIVE');
      const block = await addEntry(deps(), {
        actor: alice,
        kind: 'PHONE',
        value: '0802 123 9921',
        effect: 'BLOCK',
        reason: 'Scam pattern',
        expiresInDays: 30,
      });
      expect(block.status).toBe('PENDING_APPROVAL');
      expect(block.value).toBe('hash:08021239921');
      await expect(
        approveEntry({ db: db(), now: () => now }, { actor: alice, id: block.id, reason: 'me' }),
      ).rejects.toMatchObject({ status: 403 });
      expect(
        (await approveEntry({ db: db(), now: () => now }, { actor: bob, id: block.id, reason: 'ok' })).status,
      ).toBe('ACTIVE');
      const page = await listWatchlist(db(), {
        kind: 'PHONE',
        page: 1,
        limit: 10,
        viewerUserId: bob.userId,
        now,
      });
      expect(page.items[0]).toMatchObject({ display: 'number •••• 9921', hits30d: null });
    });

    it('refuses the same value twice while one entry stands', async () => {
      const entry = {
        actor: alice,
        kind: 'DEVICE' as const,
        value: device,
        effect: 'REVIEW' as const,
        reason: 'r',
        expiresInDays: 7,
      };
      await addEntry(deps(), entry);
      await expect(addEntry(deps(), entry)).rejects.toMatchObject({ status: 409 });
    });

    it('counts a hit on a device, records the signal, and for a block freezes the account until the entry ends', async () => {
      const entry = await addEntry(deps(), {
        actor: alice,
        kind: 'DEVICE',
        value: device,
        effect: 'BLOCK',
        reason: 'Chargebacks',
        expiresInDays: 90,
      });
      await approveEntry({ db: db(), now: () => now }, { actor: bob, id: entry.id, reason: 'ok' });
      await db().transaction((tx) =>
        onDeviceRegistered(tx, ports, {
          userId: subject,
          deviceId: crypto.randomUUID(),
          fingerprintHash: device.toUpperCase(),
          at: now,
        }),
      );

      const [freeze] = await restrictionRows();
      expect(freeze).toMatchObject({
        type: 'FULL_FREEZE',
        source_type: 'RULE',
        source_id: `WATCHLIST_BLOCK:${entry.id}`,
      });
      expect(new Date(freeze!.expires_at!).getTime()).toBe(entry.expiresAt.getTime());
      const page = await listWatchlist(db(), {
        kind: 'DEVICE',
        page: 1,
        limit: 10,
        viewerUserId: bob.userId,
        now,
      });
      expect(page.items[0]?.hits30d).toBe(1);
      expect((await reviewCounts(db())).identity).toBe(1);
      const hits = await listScreeningHits(db(), { page: 1, limit: 10 });
      expect(hits.items[0]).toMatchObject({ kind: 'DEVICE', effect: 'BLOCK' });
      expect(hits.items[0]?.subject).not.toContain(subject);
    });

    it('matches an account on sign-in, and ignores an entry that has ended', async () => {
      const entry = await addEntry(deps(), {
        actor: alice,
        kind: 'ACCOUNT',
        value: subject,
        effect: 'REVIEW',
        reason: 'Watching',
        expiresInDays: 1,
      });
      await db().transaction((tx) => onSignedIn(tx, ports, { userId: subject, at: now }));
      expect((await listScreeningHits(db(), { page: 1, limit: 10 })).total).toBe(1);
      const later = new Date(entry.expiresAt.getTime() + 1000);
      await db().transaction((tx) => onSignedIn(tx, ports, { userId: subject, at: later }));
      expect((await listScreeningHits(db(), { page: 1, limit: 10 })).total).toBe(1);
    });

    it('records a shared device when another account already uses it, matching the raw fingerprint by device id', async () => {
      const other = (await seedUser(t.app())).userId;
      const raw = 'raw-fingerprint-from-the-handset';
      const ids: string[] = [];
      for (const userId of [other, subject]) {
        const { rows } = await t
          .owner()
          .query<{ id: string }>(
            `INSERT INTO identity.devices (user_id, device_fingerprint, platform) VALUES ($1, $2, 'ios') RETURNING id`,
            [userId, raw],
          );
        ids.push(rows[0]!.id);
      }
      await db().transaction((tx) =>
        onDeviceRegistered(tx, ports, {
          userId: subject,
          deviceId: ids[1]!,
          // What the event carries: a hash, not the raw value.
          fingerprintHash: 'a'.repeat(64),
          at: now,
        }),
      );
      const { rows } = await t
        .owner()
        .query<{ signal_type: string }>(`SELECT signal_type FROM risk.signals WHERE user_id = $1`, [subject]);
      expect(rows.map((r) => r.signal_type)).toContain('DEVICE_SHARED');
    });

    it('takes the account off the freeze when the block entry is removed', async () => {
      const entry = await addEntry(deps(), {
        actor: alice,
        kind: 'DEVICE',
        value: device,
        effect: 'BLOCK',
        reason: 'Chargebacks',
        expiresInDays: 90,
      });
      await approveEntry({ db: db(), now: () => now }, { actor: bob, id: entry.id, reason: 'ok' });
      await db().transaction((tx) =>
        onDeviceRegistered(tx, ports, {
          userId: subject,
          deviceId: crypto.randomUUID(),
          fingerprintHash: device,
          at: now,
        }),
      );
      expect(await isTradeRestricted(db(), subject, now)).toBe(true);
      await removeEntry(deps(), { actor: bob, id: entry.id, reason: 'Cleared by the owner' });
      expect(await isTradeRestricted(db(), subject, now)).toBe(false);
      expect(released).toHaveLength(1);
    });

    it('puts a review-entry match in the fraud queue without restricting anyone', async () => {
      await addEntry(deps(), {
        actor: alice,
        kind: 'DEVICE',
        value: device,
        effect: 'REVIEW',
        reason: 'Watching',
        expiresInDays: 14,
      });
      await db().transaction((tx) =>
        onDeviceRegistered(tx, ports, {
          userId: subject,
          deviceId: crypto.randomUUID(),
          fingerprintHash: device,
          at: now,
        }),
      );
      expect((await reviewCounts(db())).identity).toBe(1);
      expect(await restrictionRows()).toHaveLength(0);
    });

    it('lets a value be listed again once its earlier entry has ended', async () => {
      const first = await addEntry(deps(), {
        actor: alice,
        kind: 'DEVICE',
        value: device,
        effect: 'REVIEW',
        reason: 'r',
        expiresInDays: 1,
      });
      now = new Date(first.expiresAt.getTime() + 1000);
      await expect(
        addEntry(deps(), {
          actor: alice,
          kind: 'DEVICE',
          value: device,
          effect: 'REVIEW',
          reason: 'again',
          expiresInDays: 7,
        }),
      ).resolves.toMatchObject({ status: 'ACTIVE' });
    });
  });

  describe('decisions about oneself and about the wrong thing', () => {
    it('will not let a person lift or refuse a restriction on their own account', async () => {
      const review = await openManualReview(
        { db: db() },
        { actor: alice, subject, category: 'BEHAVIOUR', reason: 'x' },
      );
      await takeReview({ db: db() }, { actor: alice, id: review.id });
      const pay = await restrictFromReview(deps(), {
        actor: alice,
        id: review.id,
        type: 'PAYOUT_HOLD',
        hours: 12,
        reason: 'Hold',
      });
      const subjectActor: StaffActor = { userId: subject, roles: ['FRAUD_ANALYST'] };
      await expect(
        liftRestriction(deps(), { actor: subjectActor, id: pay.restriction.id, reason: 'mine' }),
      ).rejects.toMatchObject({ status: 403 });
    });

    it('still files an indefinite freeze when confirming fraud, even with a rule freeze standing', async () => {
      for (let n = 0; n < 3; n += 1) await signal('PAYMENT_DECLINED');
      const [review] = (await listReviews(db(), { view: 'open', page: 1, limit: 5 })).items;
      await takeReview({ db: db() }, { actor: alice, id: review!.id });
      await resolveReview(deps(), {
        actor: alice,
        id: review!.id,
        outcome: 'CONFIRMED_FRAUD',
        reason: 'Seen it',
      });
      const rows = await restrictionRows();
      expect(
        rows.some(
          (r) => r.type === 'FULL_FREEZE' && r.source_type === 'REVIEWER' && r.status === 'PENDING_APPROVAL',
        ),
      ).toBe(true);
    });

    it('refuses a pending request once its review is cleared', async () => {
      const review = await openManualReview(
        { db: db() },
        { actor: alice, subject, category: 'BEHAVIOUR', reason: 'x' },
      );
      await takeReview({ db: db() }, { actor: alice, id: review.id });
      const freeze = await restrictFromReview(deps(), {
        actor: alice,
        id: review.id,
        type: 'FULL_FREEZE',
        hours: null,
        reason: 'Freeze',
      });
      await resolveReview(deps(), { actor: alice, id: review.id, outcome: 'CLEARED', reason: 'Fine' });
      await expect(
        approveRestriction(deps(), { actor: bob, id: freeze.restriction.id, reason: 'late' }),
      ).rejects.toMatchObject({ status: 409 });
    });
  });
});
