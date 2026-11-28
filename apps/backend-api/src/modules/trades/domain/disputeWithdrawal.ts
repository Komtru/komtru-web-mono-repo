// F-032: what withdrawing a dispute does to the trade. Pure: no database, no clock, no I/O.
//
// The owner's rule (2026-11-20): the trade returns to the status it was disputed from, and the clock
// that was running there carries on with the time it had left when the dispute was opened. Not a
// fresh window (a buyer could buy unlimited time by opening and withdrawing disputes), and not an
// immediate release (withdrawing is not accepting the item). A clock that had already run out when
// the dispute opened resumes as due now, so the ordinary sweep acts on it exactly as it would have.
import type { TradeStatus } from './stateMachine.js';

/** The statuses a dispute can be opened from, and so the ones a withdrawal returns to. */
export type ResumableStatus = 'SHIPPED' | 'UNCONFIRMED_DELIVERY' | 'INSPECTION';

/** The `trade_deadlines` kind each of those statuses runs, which is what resumes with it. */
export const RESUMED_CLOCK = {
  SHIPPED: 'DELIVERY',
  UNCONFIRMED_DELIVERY: 'UNCONFIRMED_DELIVERY_GRACE',
  INSPECTION: 'INSPECTION',
} as const satisfies Record<ResumableStatus, string>;

export type ResumedClockKind = (typeof RESUMED_CLOCK)[ResumableStatus];

export interface WithdrawalPlan {
  to: ResumableStatus;
  /** Null only for SHIPPED, when its delivery deadline had already elapsed before the dispute. */
  clock: { kind: ResumedClockKind; remainingMs: number; dueAt: Date } | null;
}

const isResumable = (status: TradeStatus): status is ResumableStatus => Object.hasOwn(RESUMED_CLOCK, status);

/** The time the clock had left at the moment the dispute was opened. Never negative. */
export const remainingAtDispute = (dueAt: Date, disputedAt: Date): number =>
  Math.max(0, dueAt.getTime() - disputedAt.getTime());

/**
 * Where the trade goes and when its clock is now due.
 *
 * @param disputedFrom the `from_status` of the trade's DISPUTE state change.
 * @param disputedAt   when that state change happened.
 * @param clockDueAt   the due time of the status's clock as it stood when the dispute was opened, or
 *                     null if none was running.
 */
export function planDisputeWithdrawal(input: {
  disputedFrom: TradeStatus;
  disputedAt: Date;
  now: Date;
  clockDueAt: Date | null;
}): WithdrawalPlan {
  const { disputedFrom: to } = input;
  if (!isResumable(to)) {
    throw new Error(`trades: a withdrawn dispute cannot return a trade to ${to}`);
  }
  if (input.clockDueAt === null) {
    // Every path into INSPECTION sets its deadline. A trade without one is a data fault, and the safe
    // answer is to refuse: resuming with no clock would hold the money for ever, and inventing one
    // would release it on a date nobody agreed.
    if (to === 'INSPECTION')
      throw new Error('trades: the disputed trade has no inspection deadline to resume');
    // The same holds for an unconfirmed delivery: every path into it opens the grace deadline, and
    // without one nothing but the buyer would ever move the trade on. Only SHIPPED may legitimately
    // have none, when its delivery deadline had already elapsed before the dispute.
    if (to === 'UNCONFIRMED_DELIVERY')
      throw new Error('trades: the disputed trade has no grace deadline to resume');
    return { to, clock: null };
  }
  const remainingMs = remainingAtDispute(input.clockDueAt, input.disputedAt);
  // Counted from the withdrawal, or from the dispute if the app's clock reads earlier than the
  // database's stamp on it. That also means a resumed deadline is never earlier than the one it
  // replaces, which `trade_deadlines_never_shortened` insists on.
  const from = Math.max(input.now.getTime(), input.disputedAt.getTime());
  return {
    to,
    clock: { kind: RESUMED_CLOCK[to], remainingMs, dueAt: new Date(from + remainingMs) },
  };
}
