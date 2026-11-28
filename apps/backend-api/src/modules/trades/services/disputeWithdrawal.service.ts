// F-032: a withdrawn dispute hands the trade back (owner, 2026-11-20). Called by the disputes
// module, in the transaction that closes the case, so the case and the trade can never disagree
// about whether the trade is under dispute (M3 D1, the same promise `moveTradeToDisputed` keeps
// on the way in).
//
// Everything is read from what already exists, so no new column carries the answer:
// - where the trade came from, and when, is the DISPUTE row the guard trigger wrote to
//   trade_state_changes (append-only, so nobody can have rewritten it);
// - the clock's due time at that moment is `inspection_deadline_at` for an inspection, and the
//   trade_deadlines row that was live then for the delivery deadline and the unconfirmed grace.
//
// The clock is resumed by reviving that same row rather than opening a new one. BEI1's "one
// inspection extension" is a unique index on the deadline row, so a fresh row would let a buyer
// extend twice by opening and withdrawing a dispute: a money rule changed by accident.
//
// Lock order is the one every trades writer uses, trade then deadline, so this cannot deadlock with
// the deadline sweeps. A sweep that holds the trade makes this wait; once it commits, this reads
// the row in whatever state the sweep left it, and the guarded UPDATE in applyTransition decides.
import { and, desc, eq, or, sql } from 'drizzle-orm';
import { ApiError } from '../../../platform/errors.js';
import type { Tx } from '../../../platform/events/publish.js';
import { planDisputeWithdrawal, RESUMED_CLOCK, type WithdrawalPlan } from '../domain/disputeWithdrawal.js';
import { invalidTransitionError } from '../domain/errors.js';
import type { TradeStatus } from '../domain/stateMachine.js';
import { tradeStateChanges } from '../infrastructure/postgres/schema/audit.js';
import { tradeDeadlines } from '../infrastructure/postgres/schema/fulfilment.js';
import { trades } from '../infrastructure/postgres/schema/trades.js';
import { applyTransition } from '../infrastructure/postgres/transitions.js';
import { openDeadline } from './deadline.service.js';
import { recordActivity } from './trade.service.js';

export interface ReturnFromDisputeInput {
  tradeId: string;
  /** The person withdrawing, who is the person who opened the case. */
  actorUserId: string;
  disputeId: string;
  now: Date;
}

const RESUMED_REASON = 'Resumed after the dispute was withdrawn';
/** What the delivery, grace and inspection sweeps write when they close a row on a DISPUTED trade. */
const CLOSED_WHILE_DISPUTED = 'Trade is DISPUTED';

export async function returnTradeFromWithdrawnDispute(
  tx: Tx,
  input: ReturnFromDisputeInput,
): Promise<WithdrawalPlan> {
  const [trade] = await tx.select().from(trades).where(eq(trades.id, input.tradeId)).for('update');
  if (!trade) throw new ApiError(404, 'NOT_FOUND', 'Trade not found');
  // A second withdrawal, or a trade a decision already moved on: there is nothing to hand back.
  if (trade.status !== 'DISPUTED')
    throw invalidTransitionError('WITHDRAW_DISPUTE', trade.status, trade.status);

  const [opened] = await tx
    .select({
      id: tradeStateChanges.id,
      fromStatus: tradeStateChanges.fromStatus,
      occurredAt: tradeStateChanges.occurredAt,
    })
    .from(tradeStateChanges)
    .where(and(eq(tradeStateChanges.tradeId, trade.id), eq(tradeStateChanges.action, 'DISPUTE')))
    .orderBy(desc(tradeStateChanges.id))
    .limit(1);
  if (!opened?.fromStatus)
    throw new Error(`trades: ${trade.tradeCode} is DISPUTED with no DISPUTE state change`);
  const disputedFrom: TradeStatus = opened.fromStatus;
  const disputedAt = opened.occurredAt;

  const kind = (
    RESUMED_CLOCK as Partial<Record<TradeStatus, (typeof RESUMED_CLOCK)[keyof typeof RESUMED_CLOCK]>>
  )[disputedFrom];
  // The row that was live when the dispute opened: still pending, or closed by a sweep since then
  // because the trade was not where the clock runs. A row met or elapsed before the dispute is
  // history, and resumes nothing.
  //
  // Compared in SQL against the state change row itself, not against `disputedAt`: Postgres keeps
  // microseconds and a JS Date keeps milliseconds, so a deadline created in the same millisecond as
  // the dispute would otherwise look newer than it and be missed. A sweep stamps `resolved_at` from
  // the app's clock, in milliseconds, hence the truncation on that side.
  //
  // That timestamp alone is not enough: a sweep reads its clock once, before its batch, so it can
  // reach this trade after the dispute committed and still stamp a moment before it. The reason the
  // sweeps write when they find the trade DISPUTED (`Trade is ${status}`, in all three of them) says
  // the row was closed by this dispute whatever the clocks read, so either is accepted.
  const disputeMoment = sql`(SELECT occurred_at FROM trade.trade_state_changes WHERE id = ${opened.id})`;
  const [live] = kind
    ? await tx
        .select()
        .from(tradeDeadlines)
        .where(
          and(
            eq(tradeDeadlines.tradeId, trade.id),
            eq(tradeDeadlines.kind, kind),
            sql`${tradeDeadlines.createdAt} <= ${disputeMoment}`,
            or(
              eq(tradeDeadlines.status, 'PENDING'),
              and(
                eq(tradeDeadlines.status, 'CANCELLED'),
                or(
                  sql`${tradeDeadlines.resolvedAt} >= date_trunc('milliseconds', ${disputeMoment})`,
                  eq(tradeDeadlines.reason, CLOSED_WHILE_DISPUTED),
                ),
              ),
            ),
          ),
        )
        .orderBy(desc(tradeDeadlines.createdAt))
        .limit(1)
        .for('update')
    : [];

  const clockDueAt =
    (disputedFrom === 'INSPECTION' ? trade.inspectionDeadlineAt : null) ?? live?.dueAt ?? null;
  const plan = planDisputeWithdrawal({ disputedFrom, disputedAt, now: input.now, clockDueAt });

  const actorType = trade.sellerUserId === input.actorUserId ? 'SELLER' : 'BUYER';
  await applyTransition(tx, {
    tradeId: trade.id,
    action: 'WITHDRAW_DISPUTE',
    to: plan.to,
    actor: { type: actorType, id: input.actorUserId },
    reason: 'DISPUTE_WITHDRAWN',
    context: {
      disputeId: input.disputeId,
      remainingMs: plan.clock?.remainingMs ?? null,
      dueAt: plan.clock?.dueAt.toISOString() ?? null,
    },
    ...(plan.to === 'INSPECTION' && plan.clock ? { set: { inspectionDeadlineAt: plan.clock.dueAt } } : {}),
  });

  if (plan.clock) {
    if (live) {
      await tx
        .update(tradeDeadlines)
        .set({
          status: 'PENDING',
          dueAt: plan.clock.dueAt,
          resolvedAt: null,
          reason: RESUMED_REASON,
          // A new due date gets its own warning, as an accepted extension's does (T-068).
          reminderSentAt: null,
        })
        .where(eq(tradeDeadlines.id, live.id));
      await recordActivity(tx, {
        tradeId: trade.id,
        type: 'DEADLINE_SET',
        actorType: 'SYSTEM',
        summary: `${plan.clock.kind} deadline set for ${plan.clock.dueAt.toISOString()}`,
        metadata: { kind: plan.clock.kind, dueAt: plan.clock.dueAt.toISOString(), deadlineId: live.id },
      });
    } else {
      // Only an inspection reaches here: a trade whose deadline lives on the trade and never had a row.
      await openDeadline(tx, {
        tradeId: trade.id,
        kind: plan.clock.kind,
        dueAt: plan.clock.dueAt,
        reason: RESUMED_REASON,
      });
    }
  }

  await recordActivity(tx, {
    tradeId: trade.id,
    type: 'NOTE',
    actorType,
    actorId: input.actorUserId,
    summary: plan.clock
      ? `The dispute was withdrawn; the trade returns to ${plan.to} with the time it had left`
      : `The dispute was withdrawn; the trade returns to ${plan.to}`,
    metadata: {
      event: 'DISPUTE_WITHDRAWN',
      disputeId: input.disputeId,
      from: 'DISPUTED',
      to: plan.to,
      disputedAt: disputedAt.toISOString(),
      remainingMs: plan.clock?.remainingMs ?? null,
      dueAt: plan.clock?.dueAt.toISOString() ?? null,
    },
  });

  return plan;
}
