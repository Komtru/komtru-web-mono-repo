// M12 §4, the whole formula, in one place (D1: the score is computed from the counters and is never
// writable). Application code and not a trigger, so tuning the coefficients is a deploy and not a
// migration, and every input is one of the counters the profile row stores.
//
//   score = clamp(0, 100, 50 + (completion_rate - 0.90) * 100 + (avg_rating - 3.0) * 10
//                          - dispute_fault_rate * 40)
//
// The v1 coefficients are the spec's own placeholders. A perfect record is 80 under them, so the upper
// clamp never fires; that is the spec's arithmetic, not a bug here (owner question in the F-016 report).
export interface Counters {
  completedTrades: number;
  cancelledTrades: number;
  disputesInvolved: number;
  disputesAtFault: number;
  ratingCount: number;
  ratingSum: number;
}

export const NEUTRAL_SCORE = 50;
const COMPLETION_TARGET = 0.9;
const NEUTRAL_RATING = 3;

/** Completed over completed-plus-cancelled; null while no trade has ended either way. */
export const completionRate = (c: Counters): number | null => {
  const ended = c.completedTrades + c.cancelledTrades;
  return ended === 0 ? null : c.completedTrades / ended;
};

/** Null until the first rating, which is shown as "no ratings yet" and never as 0 or 3. */
export const ratingAverage = (c: Counters): number | null =>
  c.ratingCount === 0 ? null : c.ratingSum / c.ratingCount;

const round2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

export const computeScore = (c: Counters): number => {
  const rate = completionRate(c);
  const completionTerm = rate === null ? 0 : (rate - COMPLETION_TARGET) * 100;
  const ratingTerm = ((ratingAverage(c) ?? NEUTRAL_RATING) - NEUTRAL_RATING) * 10;
  // Guarded: someone at fault before completing a trade is a fault rate of one, not infinity.
  const faultRate = c.disputesAtFault === 0 ? 0 : c.disputesAtFault / Math.max(c.completedTrades, 1);
  const score = NEUTRAL_SCORE + completionTerm + ratingTerm - faultRate * 40;
  return round2(Math.min(100, Math.max(0, score)));
};
