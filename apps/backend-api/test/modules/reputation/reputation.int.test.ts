// M12 against a real database: what only Postgres proves. Needs migration 0060; skipped unless
// KOMTRU_INFRA_TESTS=1 (the orchestrator's run, never an implementer's).
//
// The subscribers are called inside a transaction exactly as the bus calls them, so what is asserted is
// what the handler wrote, in the shape the services read it back.
import { describe, expect, it, beforeEach } from 'vitest';
import {
  onDisputeClosed,
  onDisputeDecided,
  onDisputeOpened,
  onTradeStateChanged,
} from '../../../src/modules/reputation/services/subscribers.js';
import { respondToRating, submitRating } from '../../../src/modules/reputation/services/ratings.service.js';
import { getPassport } from '../../../src/modules/reputation/services/passport.service.js';
import {
  blockUser,
  isBlockedBy,
  unblockUser,
} from '../../../src/modules/reputation/services/safety.service.js';
import { infraEnabled } from '../../support/db-urls.js';
import { useTestDatabase } from '../../support/db.js';
import { outboxEventTypes, seedUser } from '../identity/support.js';
import { driveTo, insertTrade } from '../trades/support.js';

describe.runIf(infraEnabled)('reputation (T-102)', () => {
  const t = useTestDatabase();
  const db = () => t.db();
  let buyer: string;
  let seller: string;
  let tradeId: string;
  let now: Date;

  const profile = async (userId: string) => {
    const { rows } = await t.owner().query<{
      completed_trades: number;
      cancelled_trades: number;
      disputes_involved: number;
      disputes_at_fault: number;
      score: string;
    }>('SELECT * FROM reputation.reputation_profiles WHERE user_id = $1', [userId]);
    return rows[0];
  };
  const settle = async () => {
    await driveTo(t.owner(), tradeId, 'SETTLED');
    await t.owner().query('UPDATE trade.trades SET completed_at = $2 WHERE id = $1', [tradeId, now]);
    await db().transaction((tx) => onTradeStateChanged(tx, { tradeId, to: 'SETTLED' }));
  };
  const ratingDeps = () => ({ db: db(), windowDays: () => Promise.resolve(14), now: () => now });
  const disputeId = '0199a2b3-c4d5-7e6f-8a9b-0c1d2e3f4a99';

  beforeEach(async () => {
    now = new Date('2026-11-29T09:00:00.000Z');
    buyer = (await seedUser(t.app())).userId;
    seller = (await seedUser(t.app())).userId;
    tradeId = await insertTrade(t.owner(), { buyer, seller });
  });

  it('counts a settled trade for both parties and moves the score, in the log and on the outbox', async () => {
    await settle();
    expect(await profile(buyer)).toMatchObject({ completed_trades: 1, score: '60.00' });
    expect(await profile(seller)).toMatchObject({ completed_trades: 1, score: '60.00' });
    expect(await outboxEventTypes(t.owner())).toContain('reputation.score.changed');
    const { rows } = await t
      .owner()
      .query('SELECT * FROM reputation.reputation_score_events WHERE user_id = $1', [buyer]);
    expect(rows).toHaveLength(1);
  });

  it('keeps the derivation log append-only, even against the owner', async () => {
    await settle();
    await expect(
      t.owner().query('UPDATE reputation.reputation_score_events SET score_after = 0'),
    ).rejects.toMatchObject({
      code: 'KT001',
    });
  });

  it('counts a dispute opening without moving the score (D3)', async () => {
    await settle();
    await db().transaction((tx) =>
      onDisputeOpened(tx, { disputeId, buyerUserId: buyer, sellerUserId: seller }),
    );
    expect(await profile(seller)).toMatchObject({
      disputes_involved: 1,
      disputes_at_fault: 0,
      score: '60.00',
    });
    expect(await getPassport(db(), 'nobody').catch(() => null)).toBeNull();
  });

  it('faults the seller on a full refund, and moves the fault to the buyer when an appeal overturns it', async () => {
    await settle();
    await db().transaction((tx) =>
      onDisputeOpened(tx, { disputeId, buyerUserId: buyer, sellerUserId: seller }),
    );
    await db().transaction((tx) =>
      onDisputeDecided(tx, {
        disputeId,
        outcome: 'REFUND_BUYER_FULL',
        decisionType: 'ORIGINAL',
        eventName: 'disputes.dispute.resolved',
        now,
      }),
    );
    expect(await profile(seller)).toMatchObject({ disputes_at_fault: 1 });
    await db().transaction((tx) =>
      onDisputeDecided(tx, {
        disputeId,
        outcome: 'RELEASE_SELLER_FULL',
        decisionType: 'APPEAL',
        eventName: 'disputes.appeal.resolved',
        now,
      }),
    );
    expect(await profile(seller)).toMatchObject({ disputes_at_fault: 0 });
    expect(await profile(buyer)).toMatchObject({ disputes_at_fault: 1 });
  });

  it('does not let an original decision that arrives late undo the appeal', async () => {
    await settle();
    await db().transaction((tx) =>
      onDisputeOpened(tx, { disputeId, buyerUserId: buyer, sellerUserId: seller }),
    );
    await db().transaction((tx) =>
      onDisputeDecided(tx, {
        disputeId,
        outcome: 'RELEASE_SELLER_FULL',
        decisionType: 'APPEAL',
        eventName: 'disputes.appeal.resolved',
        now,
      }),
    );
    await db().transaction((tx) =>
      onDisputeDecided(tx, {
        disputeId,
        outcome: 'REFUND_BUYER_FULL',
        decisionType: 'ORIGINAL',
        eventName: 'disputes.dispute.resolved',
        now,
      }),
    );
    expect(await profile(buyer)).toMatchObject({ disputes_at_fault: 1 });
    expect(await profile(seller)).toMatchObject({ disputes_at_fault: 0 });
  });

  it('leaves a withdrawn dispute resolved and nobody at fault', async () => {
    await db().transaction((tx) =>
      onDisputeOpened(tx, { disputeId, buyerUserId: buyer, sellerUserId: seller }),
    );
    await db().transaction((tx) => onDisputeClosed(tx, { disputeId, now }));
    const { rows } = await t
      .owner()
      .query<{ resolved_at: Date | null; at_fault_user_id: string | null }>(
        'SELECT resolved_at, at_fault_user_id FROM reputation.dispute_records',
      );
    expect(rows[0]?.at_fault_user_id).toBeNull();
    expect(rows[0]?.resolved_at).not.toBeNull();
  });

  it('records one rating per party, moves the rated party, and refuses a second, a stranger and a late one', async () => {
    await settle();
    const first = await submitRating(ratingDeps(), {
      userId: buyer,
      tradeId,
      stars: 5,
      comment: 'Shipped same day',
    });
    expect(first.stars).toBe(5);
    expect(await profile(seller)).toMatchObject({ score: '80.00' });
    await expect(
      submitRating(ratingDeps(), { userId: buyer, tradeId, stars: 4, comment: null }),
    ).rejects.toMatchObject({ status: 409 });
    const stranger = (await seedUser(t.app())).userId;
    await expect(
      submitRating(ratingDeps(), { userId: stranger, tradeId, stars: 4, comment: null }),
    ).rejects.toMatchObject({ status: 404 });
    // the seller can rate the buyer: the two directions are independent
    await submitRating(ratingDeps(), { userId: seller, tradeId, stars: 3, comment: null });
  });

  it('refuses a rating once the window has closed, from a party who has not rated yet', async () => {
    await settle();
    now = new Date('2026-12-20T09:00:00.000Z');
    await expect(
      submitRating(ratingDeps(), { userId: seller, tradeId, stars: 3, comment: null }),
    ).rejects.toMatchObject({ status: 409 });
    expect((await t.owner().query('SELECT 1 FROM reputation.ratings')).rowCount).toBe(0);
  });

  it('lets only the rated party respond, once', async () => {
    await settle();
    await submitRating(ratingDeps(), { userId: buyer, tradeId, stars: 5, comment: null });
    const { rows } = await t.owner().query<{ id: string }>('SELECT id FROM reputation.ratings');
    const ratingId = rows[0]?.id ?? '';
    await expect(respondToRating({ db: db() }, { userId: buyer, ratingId, body: 'x' })).rejects.toMatchObject(
      { status: 404 },
    );
    await respondToRating({ db: db() }, { userId: seller, ratingId, body: 'Thank you' });
    await expect(
      respondToRating({ db: db() }, { userId: seller, ratingId, body: 'again' }),
    ).rejects.toMatchObject({ status: 409 });
  });

  it('answers a blocked sender as the blocker sees it, and stops at an unblock', async () => {
    await t
      .owner()
      .query(
        `UPDATE identity.users SET username = 'buyerone', username_skeleton = 'buyerone' WHERE id = $1`,
        [buyer],
      );
    await blockUser(db(), seller, 'buyerone');
    expect(await isBlockedBy(db(), seller, buyer)).toBe(true);
    expect(await isBlockedBy(db(), buyer, seller)).toBe(false);
    await unblockUser(db(), seller, 'buyerone');
    expect(await isBlockedBy(db(), seller, buyer)).toBe(false);
  });

  it('shows a passport by username, and 404s a person who is not discoverable or not there', async () => {
    await t
      .owner()
      .query(
        `UPDATE identity.users SET username = 'techedgeng', username_skeleton = 'techedgeng' WHERE id = $1`,
        [seller],
      );
    await settle();
    const view = await getPassport(db(), 'TechEdgeNG');
    expect(view.stats.tradesCompleted).toBe(1);
    expect(view.stats.fulfilmentRate).toBe(100);
    await t
      .owner()
      .query(`UPDATE identity.users SET discoverable_by_username = false WHERE id = $1`, [seller]);
    await expect(getPassport(db(), 'techedgeng')).rejects.toMatchObject({ status: 404 });
  });
});
