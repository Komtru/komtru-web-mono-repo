// The funding deadline (owner, 2026-12-05, closing open gap O1): a trade whose terms are agreed has
// 24 hours to be funded, the buyer is shown the clock, and an unfunded trade past it expires with
// both parties told. Pure: no database, no clock, no I/O. `services/fundingDeadline.service.ts` only
// gathers the facts and carries out the answer.
//
// The length is not written here. It is `trades.payment_deadline_hours` in the settings catalogue,
// seeded at 24, read per sweep and snapshotted onto the trade at acceptance — so a trade keeps the
// window it was agreed under even if the setting changes afterwards.
import { canTransition, type TradeStatus } from './stateMachine.js';

/** Acceptance starts the clock; the length is `trades.payment_deadline_hours`. */
export const fundingDeadlineFor = (agreedAt: Date, windowHours: number): Date =>
  new Date(agreedAt.getTime() + windowHours * 3_600_000);

export type FundingDecision =
  /** Still unfunded, nothing holding it: `PENDING_PAYMENT -> EXPIRED`. */
  | 'EXPIRE'
  /** A hold is active. Holds freeze automatic transitions (design §6.2); the next sweep looks again. */
  | 'WAIT'
  /** Funded, cancelled, already expired: the trade moved on and this clock is nobody's business. */
  | 'CLOSED';

/**
 * What to do with a funding deadline whose time has come.
 *
 * The second check is the point of the whole function: a trade that has been FUNDED must never
 * expire, and the reason it cannot is the state machine itself — there is no `EXPIRE` edge out of
 * FUNDED — rather than a condition written here that could drift away from it. Payment landing
 * while the sweep runs is a genuine race, and the loser of the row lock re-reads the status under
 * it and arrives here with the committed answer.
 */
export function decideUnfundedTrade(input: { status: TradeStatus; hasActiveHold: boolean }): FundingDecision {
  // The invitation window (M1 §8) also ends in EXPIRE, from PENDING_COUNTERPARTY, and belongs to
  // identity's own expiry. This sweep owns one clock and only ever touches the status that carries it.
  if (input.status !== 'PENDING_PAYMENT') return 'CLOSED';
  if (!canTransition('EXPIRE', input.status).includes('EXPIRED')) return 'CLOSED';
  if (input.hasActiveHold) return 'WAIT';
  return 'EXPIRE';
}
