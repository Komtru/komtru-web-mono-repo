/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access -- raw `pg` rows are untyped in assertions */
// The funding deadline against the real database (owner, 2026-12-05, gap O1): terms agreed starts a
// 24-hour clock, and an unfunded trade past it becomes EXPIRED with both parties told.
//
// The sweep is the job body, so idempotency, holds and — the one that matters — the race between
// expiry and a payment landing are tested on it directly, with two real transactions rather than a
// stubbed clock. Skipped unless KOMTRU_INFRA_TESTS=1.
import { describe, expect, it } from 'vitest';
import {
  processFundingDeadline,
  sweepFundingDeadlines,
  type FundingDeadlineDeps,
} from '../../../../src/modules/trades/services/fundingDeadline.service.js';
import { fundTrade } from '../../../../src/modules/trades/services/funding.service.js';
import { infraEnabled } from '../../../support/db-urls.js';
import { useTestDatabase } from '../../../support/db.js';
import { insertRow } from '../support.js';
import { newWorld, outboxOf, statusOf, tradeAt } from './fulfilment-support.js';
import { placeHold, releaseHold, tradeRow, stateChanges, H } from './inspection-support.js';

describe.runIf(infraEnabled)('the funding deadline (owner, 2026-12-05)', () => {
  const t = useTestDatabase();
  const world = newWorld();
  const revoked: { fileIds: readonly string[]; buyer: string }[] = [];

  const deps = (): FundingDeadlineDeps => ({
    db: t.db(),
    now: () => world.clock.now,
    revokeProofAccess: (fileIds, buyer) => Promise.resolve(void revoked.push({ fileIds, buyer })),
  });

  const reset = () => {
    world.clock.now = new Date();
    revoked.length = 0;
  };

  /** A trade agreed but unfunded, its funding window closing `dueInHours` from now. */
  const awaitingPayment = async (dueInHours: number) => {
    const f = await tradeAt(t, 'PENDING_PAYMENT');
    const dueAt = new Date(world.clock.now.getTime() + dueInHours * H);
    await t
      .owner()
      .query(`UPDATE trade.trades SET funding_deadline_at = $2 WHERE id = $1`, [f.tradeId, dueAt]);
    return { ...f, dueAt };
  };

  describe('the sweep', () => {
    it('expires a trade nobody funded, and says why on the timeline', async () => {
      reset();
      const f = await awaitingPayment(-1);
      expect(await sweepFundingDeadlines(deps())).toEqual({ examined: 1, EXPIRED: 1 });

      expect(await statusOf(t.owner(), f.tradeId)).toBe('EXPIRED');
      const [change] = await stateChanges(t, f.tradeId, 'EXPIRE');
      expect(change).toMatchObject({
        from_status: 'PENDING_PAYMENT',
        to_status: 'EXPIRED',
        actor_type: 'SYSTEM',
      });
      expect((await tradeRow(t, f.tradeId)).expired_at).not.toBeNull();
      const { rows } = await t
        .owner()
        .query<{ type: string; summary: string }>(
          `SELECT type, summary FROM trade.trade_activity WHERE trade_id = $1 ORDER BY id DESC LIMIT 1`,
          [f.tradeId],
        );
      expect(rows[0]?.type).toBe('DEADLINE_ELAPSED');
    });

    // Both parties being told is the owner's decision, and it rides the state change: the existing
    // `notify.on-trade-expired` plan has audience BOTH, so the event is what has to be published.
    it('publishes the state change both parties are told from', async () => {
      reset();
      const f = await awaitingPayment(-1);
      await sweepFundingDeadlines(deps());
      expect(await outboxOf(t.owner(), f.tradeId, 'trades.trade.state_changed')).toContainEqual(
        expect.objectContaining({ to: 'EXPIRED', action: 'EXPIRE', actorType: 'SYSTEM' }),
      );
    });

    it('leaves a window that has not closed alone', async () => {
      reset();
      const f = await awaitingPayment(2);
      expect(await sweepFundingDeadlines(deps())).toEqual({ examined: 0 });
      expect(await statusOf(t.owner(), f.tradeId)).toBe('PENDING_PAYMENT');
    });

    it('is safe to run twice: the second sweep finds nothing and writes nothing', async () => {
      reset();
      const f = await awaitingPayment(-1);
      await sweepFundingDeadlines(deps());
      const after = await tradeRow(t, f.tradeId);
      expect(await sweepFundingDeadlines(deps())).toEqual({ examined: 0 });
      expect((await tradeRow(t, f.tradeId)).status_revision).toBe(after.status_revision);
      expect(await stateChanges(t, f.tradeId, 'EXPIRE')).toHaveLength(1);
    });

    it('does nothing while a hold is active, and expires once it is released', async () => {
      reset();
      const f = await awaitingPayment(-1);
      const hold = await placeHold(t, f.tradeId);
      expect(await sweepFundingDeadlines(deps())).toEqual({ examined: 1, WAIT: 1 });
      expect(await statusOf(t.owner(), f.tradeId)).toBe('PENDING_PAYMENT');

      await releaseHold(t, hold);
      expect(await sweepFundingDeadlines(deps())).toEqual({ examined: 1, EXPIRED: 1 });
      expect(await statusOf(t.owner(), f.tradeId)).toBe('EXPIRED');
    });

    // A trade that did not happen is no reason for the buyer to keep the seller's proof.
    it("closes the buyer's view of the seller's proof", async () => {
      reset();
      const f = await awaitingPayment(-1);
      await insertRow(t.owner(), 'trade.trade_proof_media', {
        trade_id: f.tradeId,
        file_id: '0199a2b3-c4d5-7e6f-8a9b-0c1d2e3f4b01',
        attached_by_user_id: f.seller,
      });
      await sweepFundingDeadlines(deps());
      expect(revoked).toEqual([{ fileIds: ['0199a2b3-c4d5-7e6f-8a9b-0c1d2e3f4b01'], buyer: f.buyer }]);
    });
  });

  // -------------------------------------------------------------------------
  // Expiry versus a payment landing. The webhook can arrive while the sweep is running, so this is
  // tested with two concurrent transactions on real connections, not a unit test with a fake clock.
  // -------------------------------------------------------------------------
  describe('the race with a payment landing', () => {
    const fundInput = (tradeId: string) => ({
      tradeId,
      paymentAttemptId: '0199a2b3-c4d5-7e6f-8a9b-0c1d2e3f4c01',
      journalEntryId: '0199a2b3-c4d5-7e6f-8a9b-0c1d2e3f4c02',
      reference: 'KT-FUNDING-RACE-1',
      currency: 'NGN',
      amountMinor: '45675000',
    });

    it('never expires a trade that has been funded', async () => {
      reset();
      const f = await awaitingPayment(-1);
      expect(await t.db().transaction((tx) => fundTrade(tx, fundInput(f.tradeId)))).toBe('FUNDED');

      expect(await sweepFundingDeadlines(deps())).toEqual({ examined: 0 });
      expect(await statusOf(t.owner(), f.tradeId)).toBe('FUNDED');
      // And asked directly, past the sweep's own filter, the trade is still refused.
      expect(await t.db().transaction((tx) => processFundingDeadline(tx, f.tradeId, world.clock.now))).toBe(
        'CLOSED',
      );
      expect(await statusOf(t.owner(), f.tradeId)).toBe('FUNDED');
    });

    it('steps aside for a payment already holding the trade, and never expires it', async () => {
      reset();
      const f = await awaitingPayment(-1);
      const db = t.db();

      // The funding transaction takes the trade's row lock and holds it while the sweep runs.
      let release = (): void => {};
      const held = new Promise<void>((resolve) => (release = resolve));
      const funding = db.transaction(async (tx) => {
        const outcome = await fundTrade(tx, fundInput(f.tradeId));
        await held;
        return outcome;
      });
      // Give the funding transaction time to take the lock before the sweep looks.
      await new Promise((resolve) => setTimeout(resolve, 150));

      expect(await sweepFundingDeadlines(deps())).toEqual({ examined: 1, LOCKED: 1 });
      release();
      expect(await funding).toBe('FUNDED');
      expect(await statusOf(t.owner(), f.tradeId)).toBe('FUNDED');
      expect(await stateChanges(t, f.tradeId, 'EXPIRE')).toHaveLength(0);
    });

    it('sends money that arrives after the expiry to review rather than escrowing it', async () => {
      reset();
      const f = await awaitingPayment(-1);
      expect(await sweepFundingDeadlines(deps())).toEqual({ examined: 1, EXPIRED: 1 });

      expect(await t.db().transaction((tx) => fundTrade(tx, fundInput(f.tradeId)))).toBe('IGNORED');
      expect(await statusOf(t.owner(), f.tradeId)).toBe('EXPIRED');
      expect(await outboxOf(t.owner(), f.tradeId, 'trades.funding.review_required')).toContainEqual(
        expect.objectContaining({ reason: 'TRADE_NOT_AWAITING_PAYMENT' }),
      );
    });
  });
});
