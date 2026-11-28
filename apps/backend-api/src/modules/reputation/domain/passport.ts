// What a Trust Passport shows, as pure functions of the counters (M12 D4: the score, the rating average
// and the public comments are visible; the derivation log is not).
import { completionRate, ratingAverage, type Counters } from './score.js';

export interface PassportStats {
  tradesCompleted: number;
  /** Percent to one decimal place; null before any trade has ended, never 0 and never 100 by default. */
  fulfilmentRate: number | null;
  /** Disputes this person is in that have no decision and have not been withdrawn. */
  unresolvedDisputes: number;
  /** One decimal place; null before the first rating. */
  ratingAverage: number | null;
  ratingCount: number;
}

const round1 = (n: number): number => Math.round((n + Number.EPSILON) * 10) / 10;

export const passportStats = (c: Counters, unresolvedDisputes: number): PassportStats => {
  const rate = completionRate(c);
  const average = ratingAverage(c);
  return {
    tradesCompleted: c.completedTrades,
    fulfilmentRate: rate === null ? null : round1(rate * 100),
    unresolvedDisputes,
    ratingAverage: average === null ? null : round1(average),
    ratingCount: c.ratingCount,
  };
};

/** "Bola O." - enough to be a person, not enough to find one. */
export const raterLabel = (names: {
  firstName: string | null;
  lastName: string | null;
  displayName: string | null;
}): string => {
  const first = names.firstName?.trim() || names.displayName?.trim().split(/\s+/)[0];
  if (!first) return 'A Komtru member';
  const initial = names.lastName?.trim().charAt(0);
  return initial ? `${first} ${initial.toUpperCase()}.` : first;
};
