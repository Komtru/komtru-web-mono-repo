import { describe, expect, it } from 'vitest';
import {
  NEUTRAL_SCORE,
  completionRate,
  computeScore,
  ratingAverage,
  type Counters,
} from '../../../src/modules/reputation/domain/score.js';

const none: Counters = {
  completedTrades: 0,
  cancelledTrades: 0,
  disputesInvolved: 0,
  disputesAtFault: 0,
  ratingCount: 0,
  ratingSum: 0,
};
const with_ = (over: Partial<Counters>): Counters => ({ ...none, ...over });

describe('the reputation score (M12 §4)', () => {
  /* Zero would read as "bad", which is not the claim "unproven" makes. */
  it('starts a user with no history at the neutral midpoint', () => {
    expect(computeScore(none)).toBe(NEUTRAL_SCORE);
    expect(NEUTRAL_SCORE).toBe(50);
  });

  it('rewards a completion rate above 90% and a rating above 3', () => {
    // 50 + (1 - 0.9) * 100 + (5 - 3) * 10 = 80
    expect(computeScore(with_({ completedTrades: 10, ratingCount: 2, ratingSum: 10 }))).toBe(80);
  });

  it('punishes a completion rate below 90%', () => {
    // 8 of 10 = 0.8: 50 + (0.8 - 0.9) * 100 = 40
    expect(computeScore(with_({ completedTrades: 8, cancelledTrades: 2 }))).toBe(40);
  });

  it('takes 40 points per unit of dispute fault rate', () => {
    // 1 at fault in 10 completed: rate 0.1, -4; completion 1.0, +10
    expect(computeScore(with_({ completedTrades: 10, disputesAtFault: 1 }))).toBe(56);
  });

  it('is not moved by being disputed, only by being at fault (D3)', () => {
    const before = computeScore(with_({ completedTrades: 5 }));
    expect(computeScore(with_({ completedTrades: 5, disputesInvolved: 3 }))).toBe(before);
  });

  /* The v1 coefficients cap a perfect record at 80 (50 + 10 + 20); the clamp is a floor in practice. */
  it('is clamped to 0..100', () => {
    expect(computeScore(with_({ completedTrades: 100, ratingCount: 10, ratingSum: 50 }))).toBe(80);
    expect(computeScore(with_({ completedTrades: 1, cancelledTrades: 99, disputesAtFault: 5 }))).toBe(0);
  });

  it('rounds to two decimal places, as numeric(5,2) stores it', () => {
    // 2/3 completion: 50 + (0.666666.. - 0.9) * 100 = 26.67
    expect(computeScore(with_({ completedTrades: 2, cancelledTrades: 1 }))).toBe(26.67);
  });

  it('does not divide by zero when someone is at fault with no completed trade', () => {
    expect(Number.isFinite(computeScore(with_({ disputesAtFault: 1 })))).toBe(true);
  });
});

describe('the inputs the passport shows', () => {
  it('has no completion rate before any trade has ended', () => {
    expect(completionRate(none)).toBeNull();
    expect(completionRate(with_({ completedTrades: 3, cancelledTrades: 1 }))).toBe(0.75);
  });

  it('has no rating average before any rating', () => {
    expect(ratingAverage(none)).toBeNull();
    expect(ratingAverage(with_({ ratingCount: 4, ratingSum: 18 }))).toBe(4.5);
  });
});
