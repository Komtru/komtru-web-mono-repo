import { describe, expect, it } from 'vitest';
import { REPUTATION_EVENTS, reputationScoreChanged } from '../../../src/modules/reputation/domain/events.js';
import { applyToCounters } from '../../../src/modules/reputation/services/counters.js';

describe('the reputation events', () => {
  it('are named module.aggregate.event under reputation, once each, at version 1', () => {
    const types = REPUTATION_EVENTS.map((e) => e.eventType);
    for (const type of types) expect(type).toMatch(/^reputation\.[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$/);
    expect(new Set(types).size).toBe(types.length);
    for (const event of REPUTATION_EVENTS) expect(event.version).toBe(1);
  });

  /* F-015's ranking and the merchant's limits read this; a renamed field is a breaking change. */
  it('carries the score change as M12 §5 names it', () => {
    expect(reputationScoreChanged.eventType).toBe('reputation.score.changed');
    const payload = {
      userId: '11111111-1111-4111-8111-111111111111',
      oldScore: 50,
      newScore: 60,
      reason: 'trades.trade.state_changed',
    };
    expect(reputationScoreChanged.payload.parse(payload)).toEqual(payload);
  });
});

describe('applying a delta to the counters', () => {
  const base = {
    completedTrades: 2,
    cancelledTrades: 0,
    disputesInvolved: 1,
    disputesAtFault: 1,
    ratingCount: 0,
    ratingSum: 0,
  };

  it('adds', () => {
    expect(applyToCounters(base, { completedTrades: 1 }).completedTrades).toBe(3);
  });

  /* An appeal that moves fault away from someone reverses a count; it must not underflow. */
  it('reverses a count and never takes one below zero', () => {
    expect(applyToCounters(base, { disputesAtFault: -1 }).disputesAtFault).toBe(0);
    expect(applyToCounters(base, { disputesAtFault: -2 }).disputesAtFault).toBe(0);
  });
});
