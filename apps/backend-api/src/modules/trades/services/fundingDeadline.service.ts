// `trades.funding-deadlines` (owner, 2026-12-05, closing gap O1): a trade whose terms were agreed
// and whose 24-hour funding window has closed with no payment becomes EXPIRED, and both parties are
// told. Every judgement is in domain/funding.ts; this gathers the facts and carries out the answer.
//
// The concurrency shape is T-065's, deliberately: the trade is locked `FOR UPDATE SKIP LOCKED` —
// another worker, or a payment landing right now, means "not me" — the status and holds are re-read
// under that lock, and the move is a guarded `UPDATE ... WHERE status IN (...)` in the same
// transaction. So a rerun, a second worker, a crash between steps or a webhook arriving at the same
// instant produces the transition exactly once or not at all, and **a funded trade never expires**:
// the funding transaction holds the row lock, the sweep skips it, and the next sweep finds a trade
// the state machine draws no EXPIRE edge out of.
//
// Money is not touched here. Nothing is escrowed before FUNDED and no `trade_hold` is written, so
// the hold.service.ts lock contract is not in play — but the trade row is taken `FOR UPDATE` all the
// same, because that is the lock a payment would be contending for.
import { and, eq, isNotNull, lte } from 'drizzle-orm';
import type { Tx } from '../../../platform/events/publish.js';
import { decideUnfundedTrade } from '../domain/funding.js';
import { trades } from '../infrastructure/postgres/schema/trades.js';
import { applyTransition } from '../infrastructure/postgres/transitions.js';
import { hasActiveHold } from './inspection.service.js';
import type { TradeDeps } from './ports.js';
import { recordActivity, revokeProofFromBuyer } from './trade.service.js';

/** What the sweep needs: the database, a clock, and the revoke the end of an unfunded trade owes. */
export type FundingDeadlineDeps = Pick<TradeDeps, 'db' | 'now' | 'revokeProofAccess'>;

export type FundingOutcome =
  /** `PENDING_PAYMENT -> EXPIRED`. */
  | 'EXPIRED'
  /** A hold is active; the next sweep looks again. */
  | 'WAIT'
  /** Funded, cancelled or already expired by the time the lock was taken. */
  | 'CLOSED'
  /** No deadline, or it has not passed. */
  | 'NOT_DUE'
  /** Another transaction holds the trade — very often the payment this trade is waiting for. */
  | 'LOCKED';

/**
 * One trade whose funding window has closed, inside the caller's transaction. Safe to call any
 * number of times, and safe to call on a trade that has moved on since the sweep listed it.
 */
export async function processFundingDeadline(tx: Tx, tradeId: string, now: Date): Promise<FundingOutcome> {
  const [trade] = await tx
    .select()
    .from(trades)
    .where(eq(trades.id, tradeId))
    .for('update', { skipLocked: true });
  if (!trade) return 'LOCKED';
  // Re-read under the lock rather than trusted from the listing query: between the two the buyer
  // may have paid, withdrawn, or had the deadline moved.
  if (trade.fundingDeadlineAt === null || trade.fundingDeadlineAt.getTime() > now.getTime()) {
    return 'NOT_DUE';
  }

  const decision = decideUnfundedTrade({
    status: trade.status,
    hasActiveHold: await hasActiveHold(tx, trade.id),
  });
  if (decision !== 'EXPIRE') return decision;

  await applyTransition(tx, {
    tradeId: trade.id,
    action: 'EXPIRE',
    to: 'EXPIRED',
    actor: { type: 'SYSTEM' },
    reason: 'FUNDING_DEADLINE_ELAPSED',
    context: { fundingDeadlineAt: trade.fundingDeadlineAt.toISOString() },
  });
  await recordActivity(tx, {
    tradeId: trade.id,
    type: 'DEADLINE_ELAPSED',
    actorType: 'SYSTEM',
    summary: 'The funding window closed with no payment; the trade expired',
    metadata: { kind: 'FUNDING', dueAt: trade.fundingDeadlineAt.toISOString() },
  });
  return 'EXPIRED';
}

export type FundingSweepSummary = { examined: number } & Partial<Record<FundingOutcome, number>>;

/**
 * Every trade still waiting for payment whose window has closed, each in its own transaction so one
 * bad trade cannot hold up or roll back another. A failure is rethrown after the rest were tried, so
 * the scheduler's log shows it and the next sweep retries it.
 *
 * The proof revoke runs after the commits, as every other end-of-trade path does: it reaches the
 * files module over HTTP-ish ports, and it is idempotent, so a crash before it heals on the retry.
 */
export async function sweepFundingDeadlines(
  deps: FundingDeadlineDeps,
  options: { limit?: number } = {},
): Promise<FundingSweepSummary> {
  const now = deps.now();
  const due = await deps.db
    .select({ id: trades.id })
    .from(trades)
    .where(
      and(
        eq(trades.status, 'PENDING_PAYMENT'),
        isNotNull(trades.fundingDeadlineAt),
        lte(trades.fundingDeadlineAt, now),
      ),
    )
    .orderBy(trades.fundingDeadlineAt)
    .limit(options.limit ?? 200);

  const result: FundingSweepSummary = { examined: due.length };
  const expired: string[] = [];
  let failure: Error | undefined;
  for (const { id } of due) {
    try {
      const outcome = await deps.db.transaction((tx) => processFundingDeadline(tx, id, now));
      result[outcome] = (result[outcome] ?? 0) + 1;
      if (outcome === 'EXPIRED') expired.push(id);
    } catch (error) {
      failure ??= error instanceof Error ? error : new Error(String(error));
    }
  }
  for (const id of expired) {
    try {
      await revokeProofFromBuyer(deps, id);
    } catch (error) {
      failure ??= error instanceof Error ? error : new Error(String(error));
    }
  }
  if (failure) throw failure;
  return result;
}
