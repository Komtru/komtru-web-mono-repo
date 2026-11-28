/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument -- raw `pg` rows are untyped in assertions */
// F-032 against the real database: withdrawing a dispute returns the trade to the status it was
// disputed from, and the clock running there resumes with the time it had left when the dispute
// opened (owner, 2026-11-20). Then the ordinary sweeps act on it as if the dispute had never happened.
// Skipped unless KOMTRU_INFRA_TESTS=1.
import { describe, expect, it } from 'vitest';
import { applyTransition } from '../../../../src/modules/trades/infrastructure/postgres/transitions.js';
import { returnTradeFromWithdrawnDispute } from '../../../../src/modules/trades/services/disputeWithdrawal.service.js';
import {
  sweepGraceDeadlines,
  sweepInspectionDeadlines,
} from '../../../../src/modules/trades/services/inspectionDeadline.service.js';
import { sweepInspectionReminders } from '../../../../src/modules/trades/services/inspectionReminder.service.js';
import { infraEnabled } from '../../../support/db-urls.js';
import { useTestDatabase } from '../../../support/db.js';
import { insertRow } from '../support.js';
import { newWorld, outboxOf, statusOf, tradeAt } from './fulfilment-support.js';
import { deadlineRow, H, inspectionDeps, stateChanges, trade, tradeRow } from './inspection-support.js';

const DISPUTE_ID = '0190b0a0-0000-7000-8000-0000000000d1';
// The trigger stamps transitions with the database's clock, and the fixtures set deadlines from the
// test's. A second either way is noise, not a bug.
const SLACK_MS = 5_000;

describe.runIf(infraEnabled)('withdrawing a dispute (F-032)', () => {
  const t = useTestDatabase();
  const world = newWorld();
  const deps = () => inspectionDeps(t, world);

  const dispute = (tradeId: string, buyer: string) =>
    t.db().transaction((tx) =>
      applyTransition(tx, {
        tradeId,
        action: 'DISPUTE',
        to: 'DISPUTED',
        actor: { type: 'BUYER', id: buyer },
        context: { source: 'disputes' },
      }),
    );

  const withdraw = (tradeId: string, userId: string) =>
    t.db().transaction((tx) =>
      returnTradeFromWithdrawnDispute(tx, {
        tradeId,
        actorUserId: userId,
        disputeId: DISPUTE_ID,
        now: world.clock.now,
      }),
    );

  const near = (actual: Date | string, expected: number) =>
    expect(Math.abs(new Date(actual).getTime() - expected)).toBeLessThan(SLACK_MS);

  describe('a dispute opened during inspection', () => {
    it('resumes inspection with the time it had left, not a fresh window', async () => {
      world.clock.now = new Date();
      const f = await trade(t, 'INSPECTION', 41);
      const startedAt = (await tradeRow(t, f.tradeId)).inspection_started_at;
      await dispute(f.tradeId, f.buyer);

      // Ten days in dispute. The buyer gets back the 41 hours, counted from the withdrawal.
      world.clock.now = new Date(Date.now() + 10 * 24 * H);
      const result = await withdraw(f.tradeId, f.buyer);
      const expected = world.clock.now.getTime() + 41 * H;

      expect(result.to).toBe('INSPECTION');
      near(result.clock!.dueAt, expected);
      expect(await statusOf(t.owner(), f.tradeId)).toBe('INSPECTION');
      const row = await tradeRow(t, f.tradeId);
      near(row.inspection_deadline_at, expected);
      // History is kept: inspection started when it first did, not when it resumed.
      expect(row.inspection_started_at).toEqual(startedAt);

      // One deadline row, revived, so the once-only extension and the reminder follow the real clock.
      const deadline = await deadlineRow(t, f.deadlineId);
      expect(deadline.status).toBe('PENDING');
      near(deadline.due_at, expected);
      expect(deadline.resolved_at).toBeNull();
      expect(deadline.reminder_sent_at).toBeNull();
      const { rows: pending } = await t
        .owner()
        .query(`SELECT id FROM trade.trade_deadlines WHERE trade_id = $1 AND status = 'PENDING'`, [
          f.tradeId,
        ]);
      expect(pending).toHaveLength(1);

      const [change] = await stateChanges(t, f.tradeId, 'WITHDRAW_DISPUTE');
      expect(change).toMatchObject({ from_status: 'DISPUTED', to_status: 'INSPECTION', actor_type: 'BUYER' });
      expect(await outboxOf(t.owner(), f.tradeId, 'trades.trade.state_changed')).toContainEqual(
        expect.objectContaining({ action: 'WITHDRAW_DISPUTE', from: 'DISPUTED', to: 'INSPECTION' }),
      );
      const { rows: notes } = await t
        .owner()
        .query(`SELECT type, metadata FROM trade.trade_activity WHERE trade_id = $1 ORDER BY id`, [
          f.tradeId,
        ]);
      expect(notes).toContainEqual(
        expect.objectContaining({
          type: 'NOTE',
          metadata: expect.objectContaining({
            event: 'DISPUTE_WITHDRAWN',
            disputeId: DISPUTE_ID,
            to: 'INSPECTION',
          }),
        }),
      );
    });

    it('lets the resumed window run out and auto-release normally', async () => {
      world.clock.now = new Date();
      const f = await trade(t, 'INSPECTION', 3);
      await dispute(f.tradeId, f.buyer);
      world.clock.now = new Date(Date.now() + 2 * 24 * H);
      await withdraw(f.tradeId, f.buyer);

      // Not yet: two of the three hours left.
      world.clock.now = new Date(world.clock.now.getTime() + 2 * H);
      expect(await sweepInspectionDeadlines(deps())).toMatchObject({ examined: 0 });
      expect(await statusOf(t.owner(), f.tradeId)).toBe('INSPECTION');

      world.clock.now = new Date(world.clock.now.getTime() + 2 * H);
      expect(await sweepInspectionDeadlines(deps())).toEqual({ examined: 1, COMPLETED: 1 });
      expect(await statusOf(t.owner(), f.tradeId)).toBe('COMPLETED');
    });

    it('warns the buyer again before the resumed window closes, as an extension does', async () => {
      world.clock.now = new Date();
      const f = await trade(t, 'INSPECTION', 10);
      // Inside the lead, so the reminder for the original due date goes out before the dispute.
      expect(await sweepInspectionReminders(deps())).toMatchObject({ REMINDED: 1 });
      await dispute(f.tradeId, f.buyer);
      world.clock.now = new Date(Date.now() + 4 * 24 * H);
      await withdraw(f.tradeId, f.buyer);

      expect(await sweepInspectionReminders(deps())).toMatchObject({ REMINDED: 1 });
      expect(await sweepInspectionReminders(deps())).not.toMatchObject({ REMINDED: 1 });
    });

    it('revives a deadline the sweep already cancelled while the trade was disputed', async () => {
      world.clock.now = new Date();
      const f = await trade(t, 'INSPECTION', 1);
      await dispute(f.tradeId, f.buyer);

      // The window passes mid-dispute: the sweep closes the row, since the trade is not in INSPECTION.
      world.clock.now = new Date(Date.now() + 2 * H);
      expect(await sweepInspectionDeadlines(deps())).toEqual({ examined: 1, CANCELLED: 1 });
      expect((await deadlineRow(t, f.deadlineId)).status).toBe('CANCELLED');

      await withdraw(f.tradeId, f.buyer);
      const deadline = await deadlineRow(t, f.deadlineId);
      expect(deadline.status).toBe('PENDING');
      near(deadline.due_at, world.clock.now.getTime() + 1 * H);
    });

    it('resumes as due now when the window had already run out at the dispute, and the sweep releases it', async () => {
      world.clock.now = new Date();
      const f = await trade(t, 'INSPECTION', -2);
      await dispute(f.tradeId, f.buyer);
      world.clock.now = new Date(Date.now() + H);

      const result = await withdraw(f.tradeId, f.buyer);
      expect(result.clock?.remainingMs).toBe(0);
      near(result.clock!.dueAt, world.clock.now.getTime());
      expect(await sweepInspectionDeadlines(deps())).toEqual({ examined: 1, COMPLETED: 1 });
      expect(await statusOf(t.owner(), f.tradeId)).toBe('COMPLETED');
    });
  });

  describe('a dispute opened before inspection', () => {
    it('returns an unconfirmed delivery there and resumes its grace with the time it had left', async () => {
      world.clock.now = new Date();
      const f = await trade(t, 'UNCONFIRMED_DELIVERY', 6);
      await dispute(f.tradeId, f.buyer);
      world.clock.now = new Date(Date.now() + 3 * 24 * H);

      const result = await withdraw(f.tradeId, f.buyer);
      expect(result.to).toBe('UNCONFIRMED_DELIVERY');
      expect(await statusOf(t.owner(), f.tradeId)).toBe('UNCONFIRMED_DELIVERY');
      const deadline = await deadlineRow(t, f.deadlineId);
      expect(deadline).toMatchObject({ kind: 'UNCONFIRMED_DELIVERY_GRACE', status: 'PENDING' });
      near(deadline.due_at, world.clock.now.getTime() + 6 * H);
      // No inspection deadline is invented for a trade that never reached inspection.
      expect((await tradeRow(t, f.tradeId)).inspection_deadline_at).toBeNull();

      // And the grace converts to inspection when that time runs out, as it would have.
      world.clock.now = new Date(world.clock.now.getTime() + 7 * H);
      expect(await sweepGraceDeadlines(deps())).toEqual({ examined: 1, CONVERTED: 1 });
      expect(await statusOf(t.owner(), f.tradeId)).toBe('INSPECTION');
    });

    // The race: a sweep reads its clock once, before its batch, so it can reach this trade after the
    // dispute committed and still stamp `resolved_at` with a moment before it. The row was live at the
    // dispute all the same, and losing it would leave the trade with no clock and the escrow held.
    it('revives a grace the sweep cancelled after the dispute with a clock read before it', async () => {
      world.clock.now = new Date();
      const f = await trade(t, 'UNCONFIRMED_DELIVERY', -1);
      const sweepStartedAt = new Date(Date.now() - 1_000);
      await dispute(f.tradeId, f.buyer);

      world.clock.now = sweepStartedAt;
      expect(await sweepGraceDeadlines(deps())).toEqual({ examined: 1, CANCELLED: 1 });
      const cancelled = await deadlineRow(t, f.deadlineId);
      expect(cancelled.status).toBe('CANCELLED');

      world.clock.now = new Date(Date.now() + H);
      const result = await withdraw(f.tradeId, f.buyer);
      expect(result.to).toBe('UNCONFIRMED_DELIVERY');
      expect(result.clock?.remainingMs).toBe(0);
      const deadline = await deadlineRow(t, f.deadlineId);
      expect(deadline.status).toBe('PENDING');
      near(deadline.due_at, world.clock.now.getTime());
    });

    it('returns a shipped trade there, resuming its delivery deadline', async () => {
      world.clock.now = new Date();
      const f = await tradeAt(t, 'SHIPPED');
      const dueAt = new Date(Date.now() + 30 * H).toISOString();
      const deadlineId = await insertRow(t.owner(), 'trade.trade_deadlines', {
        trade_id: f.tradeId,
        kind: 'DELIVERY',
        due_at: dueAt,
        original_due_at: dueAt,
      });
      await dispute(f.tradeId, f.buyer);
      world.clock.now = new Date(Date.now() + 5 * 24 * H);

      const result = await withdraw(f.tradeId, f.buyer);
      expect(result.to).toBe('SHIPPED');
      expect(await statusOf(t.owner(), f.tradeId)).toBe('SHIPPED');
      const deadline = await deadlineRow(t, deadlineId);
      expect(deadline.status).toBe('PENDING');
      near(deadline.due_at, world.clock.now.getTime() + 30 * H);
    });

    it('returns a shipped trade with no delivery deadline and invents none', async () => {
      world.clock.now = new Date();
      const f = await tradeAt(t, 'SHIPPED');
      await dispute(f.tradeId, f.buyer);
      const result = await withdraw(f.tradeId, f.buyer);
      expect(result).toEqual({ to: 'SHIPPED', clock: null });
      const { rows } = await t
        .owner()
        .query(`SELECT id FROM trade.trade_deadlines WHERE trade_id = $1`, [f.tradeId]);
      expect(rows).toHaveLength(0);
    });
  });

  describe('refusals', () => {
    it('refuses a trade that is no longer disputed with a 409, so a second withdrawal cannot move it', async () => {
      world.clock.now = new Date();
      const f = await trade(t, 'INSPECTION', 10);
      await dispute(f.tradeId, f.buyer);
      await withdraw(f.tradeId, f.buyer);
      await expect(withdraw(f.tradeId, f.buyer)).rejects.toMatchObject({ status: 409 });
      expect(await stateChanges(t, f.tradeId, 'WITHDRAW_DISPUTE')).toHaveLength(1);
    });

    it('records the seller as the actor when the seller opened and withdrew it', async () => {
      world.clock.now = new Date();
      const f = await trade(t, 'INSPECTION', 10);
      await dispute(f.tradeId, f.buyer);
      await withdraw(f.tradeId, f.seller);
      const [change] = await stateChanges(t, f.tradeId, 'WITHDRAW_DISPUTE');
      expect(change).toMatchObject({ actor_type: 'SELLER', actor_id: f.seller });
    });
  });
});
