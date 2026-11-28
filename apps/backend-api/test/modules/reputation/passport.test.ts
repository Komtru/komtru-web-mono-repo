import { describe, expect, it } from 'vitest';
import { passportStats, raterLabel } from '../../../src/modules/reputation/domain/passport.js';

const counters = {
  completedTrades: 342,
  cancelledTrades: 5,
  disputesInvolved: 2,
  disputesAtFault: 0,
  ratingCount: 4,
  ratingSum: 18,
};

describe('the numbers a Trust Passport shows', () => {
  it('reads them off the counters and nothing else', () => {
    expect(passportStats(counters, 1)).toEqual({
      tradesCompleted: 342,
      fulfilmentRate: 98.6,
      unresolvedDisputes: 1,
      ratingAverage: 4.5,
      ratingCount: 4,
    });
  });

  /* A new account has no rate: "0%" would read as a failure, and 100% as a record nobody has earned. */
  it('shows no fulfilment rate and no rating average before there is a history', () => {
    const none = { ...counters, completedTrades: 0, cancelledTrades: 0, ratingCount: 0, ratingSum: 0 };
    expect(passportStats(none, 0)).toMatchObject({
      tradesCompleted: 0,
      fulfilmentRate: null,
      ratingAverage: null,
    });
  });

  it('rounds the rate and the average to one decimal place', () => {
    expect(passportStats({ ...counters, completedTrades: 2, cancelledTrades: 1 }, 0).fulfilmentRate).toBe(
      66.7,
    );
    expect(passportStats({ ...counters, ratingCount: 3, ratingSum: 13 }, 0).ratingAverage).toBe(4.3);
  });
});

describe('how a reviewer is named to a stranger', () => {
  it('is a first name and the initial of the last, as the reference draws "Bola O."', () => {
    expect(raterLabel({ firstName: 'Bola', lastName: 'Okafor', displayName: null })).toBe('Bola O.');
  });

  it('falls back to the first word of the display name, then to a neutral name', () => {
    expect(raterLabel({ firstName: null, lastName: null, displayName: 'Chidi Eze' })).toBe('Chidi');
    expect(raterLabel({ firstName: null, lastName: null, displayName: null })).toBe('A Komtru member');
  });
});
