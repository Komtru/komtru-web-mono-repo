// The package pipeline end to end (T-087), against a real database and real trades.
//
// None of this is asserted against a stub. The acceptance criteria are about what happens to a
// *trade* when a courier moves a package — it ships, it stops waiting, it gets a delivery signal
// the real consumer weighs — and a stub of the trades module would only agree with itself. On
// F-061 three of five escaped defects were invisible from inside the module that owned them.
//
// Skipped unless KOMTRU_INFRA_TESTS=1.
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createDb, type Db } from '../../../src/db/index.js';
import {
  PACKAGE_STATUSES,
  PARK_COMPANY_ID,
  PARK_COMPANY_NAME,
  type PackageStatus,
} from '../../../src/modules/logistics/index.js';
import {
  acceptPackage,
  advancePackage,
  deliverPackage,
  listPackages,
  readPackageDetail,
  requestPackage,
  type PortalActor,
} from '../../../src/modules/logistics/services/package.service.js';
import { rejectPackage } from '../../../src/modules/logistics/services/package.service.js';
import { createLogisticsFulfilmentPort } from '../../../src/modules/logistics/services/fulfilmentPort.js';
import { infraEnabled } from '../../support/db-urls.js';
import { useTestDatabase } from '../../support/db.js';
import { seedUser } from '../identity/support.js';
import { outboxOf, statusOf, tradeAt } from '../trades/services/fulfilment-support.js';
import { insertCompany } from './support.js';

/** Where `advance` may be asked to go, and where it may not. */
const ADVANCE_TARGETS = ['PICKED_UP', 'PACKAGED', 'SHIPPED'] as const;

describe.runIf(infraEnabled)('the package pipeline (T-087)', () => {
  const t = useTestDatabase();
  const db = (): Db => createDb(t.app());
  const tx = <T>(run: (tx: Parameters<Parameters<Db['transaction']>[0]>[0]) => Promise<T>): Promise<T> =>
    db().transaction(run);

  /** Migration 0057 seeds Park, but the per-test truncate takes it with everything else. */
  const seedPark = () =>
    t.owner().query(
      `INSERT INTO logistics.logistics_companies (id, name, status, is_default)
         VALUES ($1, $2, 'ENABLED', true) ON CONFLICT (id) DO NOTHING`,
      [PARK_COMPANY_ID, PARK_COMPANY_NAME],
    );

  /** A funded trade, an enabled company, and a POC of that company. */
  async function scene(companyName = 'Swift Couriers') {
    const trade = await tradeAt(t, 'FUNDED');
    const companyId = await insertCompany(t, companyName);
    const poc = (await seedUser(t.app())).userId;
    const actor: PortalActor = { companyId, userId: poc };
    return { ...trade, companyId, poc, actor };
  }

  const request = (s: { tradeId: string; companyId: string; seller: string }) =>
    tx((trx) =>
      requestPackage(trx, {
        tradeId: s.tradeId,
        companyId: s.companyId,
        requestedByUserId: s.seller,
      }),
    );

  const substateOf = async (tradeId: string): Promise<string | null> =>
    (
      await t
        .owner()
        .query<{ s: string | null }>(
          `SELECT fulfilment_substate::text AS s FROM trade.trades WHERE id = $1`,
          [tradeId],
        )
    ).rows[0]!.s;

  const statusRow = async (packageId: string): Promise<string> =>
    (
      await t
        .owner()
        .query<{ s: string }>(`SELECT status::text AS s FROM logistics.logistics_packages WHERE id = $1`, [
          packageId,
        ])
    ).rows[0]!.s;

  /** Drives a package to `target`, so each out-of-order test starts from a real row. */
  async function packageAt(target: PackageStatus) {
    const s = await scene();
    const created = await request(s);
    const id = created.packageId;
    if (target === 'REQUESTED') return { ...s, packageId: id };
    if (target === 'REJECTED') {
      await tx((trx) => rejectPackage(trx, s.actor, { packageId: id, reason: 'Outside our coverage' }));
      return { ...s, packageId: id };
    }
    await tx((trx) => acceptPackage(trx, s.actor, id));
    for (const stage of ADVANCE_TARGETS) {
      if (
        target === 'ACCEPTED' ||
        (target === 'PICKED_UP' && stage !== 'PICKED_UP') ||
        (target === 'PACKAGED' && stage === 'SHIPPED')
      ) {
        break;
      }
      await tx((trx) =>
        advancePackage(trx, s.actor, {
          packageId: id,
          to: stage,
          ...(stage === 'SHIPPED' ? { trackingNumber: 'SWD-900100' } : {}),
        }),
      );
      if (stage === target) break;
    }
    if (target === 'DELIVERED') await tx((trx) => deliverPackage(trx, s.actor, id, new Date()));
    return { ...s, packageId: id };
  }

  // ── The seller's request ───────────────────────────────────────────────────────────────────────

  describe('POST /trades/:id/ship/company creates the request', () => {
    it('creates a REQUESTED package and parks the trade at AWAITING_SHIPMENT', async () => {
      const s = await scene();
      const created = await request(s);

      expect(created).toMatchObject({ status: 'REQUESTED', companyName: 'Swift Couriers', replayed: false });
      expect(await statusRow(created.packageId)).toBe('REQUESTED');
      // The trade does NOT ship: nothing has moved yet.
      expect(await statusOf(t.owner(), s.tradeId)).toBe('FUNDED');
      expect(await substateOf(s.tradeId)).toBe('AWAITING_SHIPMENT');
    });

    it('opens the history with the REQUESTED row, which is what the portal shows first', async () => {
      const s = await scene();
      const created = await request(s);
      const detail = await readPackageDetail(db(), {
        companyId: s.companyId,
        packageId: created.packageId,
      });
      expect(detail.history).toHaveLength(1);
      expect(detail.history[0]).toMatchObject({ fromStatus: null, toStatus: 'REQUESTED' });
    });

    it('returns the same package on a retry instead of creating a second one', async () => {
      const s = await scene();
      const first = await request(s);
      const second = await request(s);
      expect(second).toMatchObject({ packageId: first.packageId, replayed: true });
      const { rows } = await t
        .owner()
        .query(`SELECT id FROM logistics.logistics_packages WHERE trade_id = $1`, [s.tradeId]);
      expect(rows).toHaveLength(1);
    });

    it('refuses a second company while one request is live, with a 409', async () => {
      const s = await scene();
      await request(s);
      const other = await insertCompany(t, 'Kwik Delivery');
      await expect(request({ ...s, companyId: other })).rejects.toMatchObject({
        status: 409,
        extensions: { reason: 'PACKAGE_ALREADY_REQUESTED' },
      });
    });

    it('refuses a disabled company and an unknown one', async () => {
      const s = await scene();
      await t
        .owner()
        .query(`UPDATE logistics.logistics_companies SET status = 'DISABLED' WHERE id = $1`, [s.companyId]);
      await expect(request(s)).rejects.toMatchObject({
        status: 409,
        extensions: { reason: 'COMPANY_DISABLED' },
      });
      await expect(request({ ...s, companyId: randomUUID() })).rejects.toMatchObject({ status: 404 });
    });

    it('refuses Park: it is the default company and has its own branch', async () => {
      const s = await scene();
      await seedPark();
      await expect(request({ ...s, companyId: PARK_COMPANY_ID })).rejects.toMatchObject({
        status: 409,
        extensions: { reason: 'PARK_IS_NOT_A_COMPANY' },
      });
    });

    it('lists only ENABLED companies to the ship step, Park first', async () => {
      const s = await scene();
      await seedPark();
      await insertCompany(t, 'Aardvark Couriers');
      const disabled = await insertCompany(t, 'Zed Logistics');
      await t
        .owner()
        .query(`UPDATE logistics.logistics_companies SET status = 'DISABLED' WHERE id = $1`, [disabled]);

      const companies = await tx((trx) => createLogisticsFulfilmentPort().enabledCompanies(trx));
      expect(companies[0]?.isDefault).toBe(true);
      expect(companies.map((company) => company.name)).toEqual([
        'Komtru Park',
        'Aardvark Couriers',
        'Swift Couriers',
      ]);
      expect(companies.map((company) => company.id)).toContain(s.companyId);
    });
  });

  // ── The pipeline ───────────────────────────────────────────────────────────────────────────────

  describe('the happy path', () => {
    it('walks REQUESTED to DELIVERED, one stage at a time', async () => {
      const s = await scene();
      const { packageId } = await request(s);

      const accepted = await tx((trx) => acceptPackage(trx, s.actor, packageId));
      expect(accepted.status).toBe('ACCEPTED');
      // m2 §5b: the accepting POC becomes the one handling it.
      expect(accepted.assignedOperatorId).toBe(s.poc);
      expect(accepted.acceptedAt).not.toBeNull();

      for (const to of ['PICKED_UP', 'PACKAGED'] as const) {
        const moved = await tx((trx) => advancePackage(trx, s.actor, { packageId, to }));
        expect(moved.status).toBe(to);
      }

      const shipped = await tx((trx) =>
        advancePackage(trx, s.actor, { packageId, to: 'SHIPPED', trackingNumber: ' SWD-900100 ' }),
      );
      expect(shipped.status).toBe('SHIPPED');
      expect(shipped.trackingNumber).toBe('SWD-900100');

      const delivered = await tx((trx) => deliverPackage(trx, s.actor, packageId, new Date()));
      expect(delivered.status).toBe('DELIVERED');
      expect(delivered.history.map((event) => event.toStatus)).toEqual([
        'REQUESTED',
        'ACCEPTED',
        'PICKED_UP',
        'PACKAGED',
        'SHIPPED',
        'DELIVERED',
      ]);
    });

    it('moves the trade to SHIPPED at the SHIPPED stage, and clears the waiting substate', async () => {
      const s = await packageAt('PACKAGED');
      expect(await statusOf(t.owner(), s.tradeId)).toBe('FUNDED');
      expect(await substateOf(s.tradeId)).toBe('AWAITING_SHIPMENT');

      await tx((trx) =>
        advancePackage(trx, s.actor, { packageId: s.packageId, to: 'SHIPPED', trackingNumber: 'SWD-1' }),
      );

      expect(await statusOf(t.owner(), s.tradeId)).toBe('SHIPPED');
      expect(await substateOf(s.tradeId)).toBeNull();
    });

    it('publishes logistics.package.delivered in the §7.5 shape with source PARTNER_PORTAL', async () => {
      const s = await packageAt('SHIPPED');
      await tx((trx) => deliverPackage(trx, s.actor, s.packageId, new Date()));

      const { rows } = await t
        .owner()
        .query<{ payload: Record<string, unknown> }>(
          `SELECT payload FROM platform.outbox WHERE event_type = 'logistics.package.delivered' AND aggregate_id = $1`,
          [s.packageId],
        );
      expect(rows).toHaveLength(1);
      expect(rows[0]!.payload).toMatchObject({
        tradeId: s.tradeId,
        source: 'PARTNER_PORTAL',
        actorUserId: s.poc,
        reference: { kind: 'LOGISTICS_PACKAGE', id: s.packageId },
      });
      expect(typeof rows[0]!.payload.occurredAt).toBe('string');
    });

    it('publishes a status_changed event for every move, for the portal room', async () => {
      const s = await packageAt('DELIVERED');
      const { rows } = await t
        .owner()
        .query<{ payload: { from: string; to: string } }>(
          `SELECT payload FROM platform.outbox WHERE event_type = 'logistics.package.status_changed' AND aggregate_id = $1 ORDER BY seq`,
          [s.packageId],
        );
      expect(rows.map((row) => row.payload.to)).toEqual([
        'ACCEPTED',
        'PICKED_UP',
        'PACKAGED',
        'SHIPPED',
        'DELIVERED',
      ]);
      expect(rows[0]!.payload.from).toBe('REQUESTED');
    });
  });

  // ── Every out-of-order jump, from every stage ──────────────────────────────────────────────────

  describe('out-of-order jumps are 409, from every stage', () => {
    const LEGAL: Record<PackageStatus, PackageStatus[]> = {
      REQUESTED: ['ACCEPTED', 'REJECTED'],
      ACCEPTED: ['PICKED_UP'],
      PICKED_UP: ['PACKAGED'],
      PACKAGED: ['SHIPPED'],
      SHIPPED: ['DELIVERED'],
      DELIVERED: [],
      REJECTED: [],
    };

    it.each(PACKAGE_STATUSES)('refuses every jump that is not the next stage out of %s', async (from) => {
      const s = await packageAt(from);
      expect(await statusRow(s.packageId)).toBe(from);

      for (const to of ADVANCE_TARGETS) {
        if (to === from || LEGAL[from].includes(to)) continue;
        await expect(
          tx((trx) =>
            advancePackage(trx, s.actor, {
              packageId: s.packageId,
              to,
              // Supplied so the refusal is plainly the pipeline's and not the tracking rule's.
              trackingNumber: 'SWD-900100',
            }),
          ),
        ).rejects.toMatchObject({ status: 409, code: 'INVALID_TRANSITION' });
      }

      // Asking for the status the package already holds is a replay, not a jump — that is the
      // idempotence rule, proved in its own block below. Only the OTHER actions are refusals.
      if (from !== 'ACCEPTED' && !LEGAL[from].includes('ACCEPTED')) {
        await expect(tx((trx) => acceptPackage(trx, s.actor, s.packageId))).rejects.toMatchObject({
          status: 409,
          code: 'INVALID_TRANSITION',
        });
      }
      if (from !== 'REJECTED' && !LEGAL[from].includes('REJECTED')) {
        await expect(
          tx((trx) => rejectPackage(trx, s.actor, { packageId: s.packageId, reason: 'No' })),
        ).rejects.toMatchObject({ status: 409, code: 'INVALID_TRANSITION' });
      }
      if (from !== 'DELIVERED' && !LEGAL[from].includes('DELIVERED')) {
        await expect(
          tx((trx) => deliverPackage(trx, s.actor, s.packageId, new Date())),
        ).rejects.toMatchObject({ status: 409, code: 'INVALID_TRANSITION' });
      }

      // Nothing above moved it.
      expect(await statusRow(s.packageId)).toBe(from);
    });

    it('refuses the classic skip: REQUESTED straight to SHIPPED', async () => {
      const s = await packageAt('REQUESTED');
      await expect(
        tx((trx) =>
          advancePackage(trx, s.actor, {
            packageId: s.packageId,
            to: 'SHIPPED',
            trackingNumber: 'SWD-900100',
          }),
        ),
      ).rejects.toMatchObject({ status: 409, code: 'INVALID_TRANSITION' });
      expect(await statusOf(t.owner(), s.tradeId)).toBe('FUNDED');
    });
  });

  // ── Idempotence ────────────────────────────────────────────────────────────────────────────────

  describe('every action is safe to repeat (T-162)', () => {
    it('answers a repeat with the package as it stands, and writes nothing twice', async () => {
      const s = await packageAt('ACCEPTED');
      const again = await tx((trx) => acceptPackage(trx, s.actor, s.packageId));
      expect(again.status).toBe('ACCEPTED');
      expect(again.history).toHaveLength(2);

      await tx((trx) => advancePackage(trx, s.actor, { packageId: s.packageId, to: 'PICKED_UP' }));
      const repeated = await tx((trx) =>
        advancePackage(trx, s.actor, { packageId: s.packageId, to: 'PICKED_UP' }),
      );
      expect(repeated.status).toBe('PICKED_UP');
      expect(repeated.history.filter((event) => event.toStatus === 'PICKED_UP')).toHaveLength(1);
    });

    it('does not ship the trade twice, nor publish a second delivery signal', async () => {
      const s = await packageAt('SHIPPED');
      await tx((trx) =>
        advancePackage(trx, s.actor, { packageId: s.packageId, to: 'SHIPPED', trackingNumber: 'SWD-1' }),
      );
      // One BEGIN_CUSTODY and no more: a second SHIPPED must not ship the trade again.
      const shipped = (await outboxOf(t.owner(), s.tradeId, 'trades.trade.state_changed')).filter(
        (payload) => payload.to === 'SHIPPED',
      );
      expect(shipped).toHaveLength(1);

      await tx((trx) => deliverPackage(trx, s.actor, s.packageId, new Date()));
      await tx((trx) => deliverPackage(trx, s.actor, s.packageId, new Date()));
      const { rows } = await t
        .owner()
        .query(
          `SELECT 1 FROM platform.outbox WHERE event_type = 'logistics.package.delivered' AND aggregate_id = $1`,
          [s.packageId],
        );
      expect(rows).toHaveLength(1);
    });
  });

  // ── Rejection ──────────────────────────────────────────────────────────────────────────────────

  describe('rejection bounces the seller back to the ship step', () => {
    it('is terminal, keeps the reason, clears the substate and logs the trade activity', async () => {
      const s = await packageAt('REQUESTED');
      const rejected = await tx((trx) =>
        rejectPackage(trx, s.actor, { packageId: s.packageId, reason: 'Outside our coverage' }),
      );

      expect(rejected).toMatchObject({ status: 'REJECTED', rejectionReason: 'Outside our coverage' });
      expect(rejected.rejectedAt).not.toBeNull();
      expect(await statusOf(t.owner(), s.tradeId)).toBe('FUNDED');
      expect(await substateOf(s.tradeId)).toBeNull();

      const { rows } = await t
        .owner()
        .query<{ summary: string; metadata: Record<string, unknown> }>(
          `SELECT summary, metadata FROM trade.trade_activity WHERE trade_id = $1 AND metadata->>'event' = 'COMPANY_REJECTED'`,
          [s.tradeId],
        );
      expect(rows).toHaveLength(1);
      expect(rows[0]!.summary).toContain('Outside our coverage');
      expect(rows[0]!.metadata).toMatchObject({ packageId: s.packageId, reason: 'Outside our coverage' });
    });

    it('notifies the seller, and only the seller, with the company and the reason', async () => {
      const s = await packageAt('REQUESTED');
      await tx((trx) => rejectPackage(trx, s.actor, { packageId: s.packageId, reason: 'Van off the road' }));
      const { rows } = await t
        .owner()
        .query<{ payload: Record<string, unknown> }>(
          `SELECT payload FROM platform.outbox WHERE event_type = 'logistics.package.rejected' AND aggregate_id = $1`,
          [s.packageId],
        );
      expect(rows).toHaveLength(1);
      expect(rows[0]!.payload).toMatchObject({
        sellerUserId: s.seller,
        companyName: 'Swift Couriers',
        reason: 'Van off the road',
      });
      expect(rows[0]!.payload).not.toHaveProperty('buyerUserId');
    });

    it('lets the seller choose a different company afterwards: a new row, not the old one', async () => {
      const s = await packageAt('REQUESTED');
      await tx((trx) => rejectPackage(trx, s.actor, { packageId: s.packageId, reason: 'Too far' }));

      const other = await insertCompany(t, 'Kwik Delivery');
      const retry = await request({ ...s, companyId: other });
      expect(retry.packageId).not.toBe(s.packageId);
      expect(retry).toMatchObject({ status: 'REQUESTED', companyName: 'Kwik Delivery' });
      expect(await substateOf(s.tradeId)).toBe('AWAITING_SHIPMENT');
    });
  });

  // ── The tracking number ────────────────────────────────────────────────────────────────────────

  describe('a tracking number is required at SHIPPED', () => {
    it('refuses SHIPPED without one, with a 422 naming the field, and does not ship the trade', async () => {
      const s = await packageAt('PACKAGED');
      for (const trackingNumber of [undefined, '   ']) {
        await expect(
          tx((trx) =>
            advancePackage(trx, s.actor, {
              packageId: s.packageId,
              to: 'SHIPPED',
              ...(trackingNumber === undefined ? {} : { trackingNumber }),
            }),
          ),
        ).rejects.toMatchObject({ status: 422, code: 'VALIDATION_FAILED' });
      }
      expect(await statusRow(s.packageId)).toBe('PACKAGED');
      expect(await statusOf(t.owner(), s.tradeId)).toBe('FUNDED');
    });

    it('does not require one at the earlier stages', async () => {
      const s = await packageAt('ACCEPTED');
      const moved = await tx((trx) =>
        advancePackage(trx, s.actor, { packageId: s.packageId, to: 'PICKED_UP' }),
      );
      expect(moved.status).toBe('PICKED_UP');
      expect(moved.trackingNumber).toBeNull();
    });
  });

  // ── Company isolation, on every route that takes an id ─────────────────────────────────────────

  describe('a company can only ever see and move its own packages (m2 §15)', () => {
    it('answers 404 — not 403 — on every single action, so the id is not an existence oracle', async () => {
      const mine = await packageAt('REQUESTED');
      const stranger: PortalActor = { companyId: await insertCompany(t, 'Nosy Logistics'), userId: mine.poc };

      const refused: unknown = expect.objectContaining({ status: 404 });
      await expect(
        readPackageDetail(db(), { companyId: stranger.companyId, packageId: mine.packageId }),
      ).rejects.toEqual(refused);
      await expect(tx((trx) => acceptPackage(trx, stranger, mine.packageId))).rejects.toEqual(refused);
      await expect(
        tx((trx) => rejectPackage(trx, stranger, { packageId: mine.packageId, reason: 'Mine now' })),
      ).rejects.toEqual(refused);
      await expect(
        tx((trx) => advancePackage(trx, stranger, { packageId: mine.packageId, to: 'PICKED_UP' })),
      ).rejects.toEqual(refused);
      await expect(tx((trx) => deliverPackage(trx, stranger, mine.packageId, new Date()))).rejects.toEqual(
        refused,
      );

      // An id that exists nowhere gets the identical answer.
      await expect(tx((trx) => acceptPackage(trx, stranger, randomUUID()))).rejects.toEqual(refused);
      // And nothing moved.
      expect(await statusRow(mine.packageId)).toBe('REQUESTED');
    });

    it('keeps a stranger out of the list entirely', async () => {
      const mine = await packageAt('REQUESTED');
      const stranger = await insertCompany(t, 'Nosy Logistics');

      const theirs = await listPackages(db(), { companyId: stranger, page: 1, limit: 50 });
      expect(theirs.items).toHaveLength(0);
      expect(theirs.total).toBe(0);

      const ours = await listPackages(db(), { companyId: mine.companyId, page: 1, limit: 50 });
      expect(ours.items.map((item) => item.id)).toEqual([mine.packageId]);
    });

    it('shows TrustOps every company at once, which is the point of the staff view (m2 §5a)', async () => {
      const first = await packageAt('REQUESTED');
      const second = await scene('Kwik Delivery');
      await request(second);

      const all = await listPackages(db(), { page: 1, limit: 50 });
      expect(all.items.map((item) => item.companyName).sort()).toEqual(['Kwik Delivery', 'Swift Couriers']);
      // ...and the staff detail read reaches a package no single company owns both of.
      await expect(readPackageDetail(db(), { packageId: first.packageId })).resolves.toMatchObject({
        companyName: 'Swift Couriers',
      });
    });
  });

  // ── The list ───────────────────────────────────────────────────────────────────────────────────

  describe('the list', () => {
    it('filters by status and pins the waiting ones above the finished ones', async () => {
      const waiting = await packageAt('REQUESTED');
      const done = await scene('Swift Couriers');
      // Same company, so both land in one portal list.
      const second = await tx((trx) =>
        requestPackage(trx, {
          tradeId: done.tradeId,
          companyId: waiting.companyId,
          requestedByUserId: done.seller,
        }),
      );
      const actor: PortalActor = { companyId: waiting.companyId, userId: waiting.poc };
      await tx((trx) => rejectPackage(trx, actor, { packageId: second.packageId, reason: 'No' }));

      const all = await listPackages(db(), { companyId: waiting.companyId, page: 1, limit: 50 });
      expect(all.items.map((item) => item.status)).toEqual(['REQUESTED', 'REJECTED']);

      const open = await listPackages(db(), {
        companyId: waiting.companyId,
        statuses: ['REQUESTED'],
        page: 1,
        limit: 50,
      });
      expect(open.items.map((item) => item.id)).toEqual([waiting.packageId]);
      expect(open.total).toBe(1);
    });
  });
});
