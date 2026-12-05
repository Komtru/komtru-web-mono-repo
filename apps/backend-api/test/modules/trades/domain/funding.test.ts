// The funding-deadline rules (owner, 2026-12-05), pure: when the clock falls, and what the sweep is
// allowed to do with a trade whose clock has run out. The service only gathers the facts and carries
// out the answer; every judgement is here, where it can be tested without a database.
import { describe, expect, it } from 'vitest';
import { decideUnfundedTrade, fundingDeadlineFor } from '../../../../src/modules/trades/domain/funding.js';
import { TRADE_STATUSES, canTransition } from '../../../../src/modules/trades/domain/stateMachine.js';

const AGREED = new Date('2026-12-05T09:00:00.000Z');

describe('fundingDeadlineFor', () => {
  it('is the agreed moment plus the window, to the millisecond', () => {
    expect(fundingDeadlineFor(AGREED, 24)).toEqual(new Date('2026-12-06T09:00:00.000Z'));
  });

  it('follows the configured window rather than a hard-coded 24', () => {
    expect(fundingDeadlineFor(AGREED, 6)).toEqual(new Date('2026-12-05T15:00:00.000Z'));
  });
});

describe('decideUnfundedTrade', () => {
  it('expires a trade still waiting for payment with nothing holding it', () => {
    expect(decideUnfundedTrade({ status: 'PENDING_PAYMENT', hasActiveHold: false })).toBe('EXPIRE');
  });

  it('waits while a hold is active: a hold freezes automatic transitions', () => {
    expect(decideUnfundedTrade({ status: 'PENDING_PAYMENT', hasActiveHold: false })).toBe('EXPIRE');
    expect(decideUnfundedTrade({ status: 'PENDING_PAYMENT', hasActiveHold: true })).toBe('WAIT');
  });

  // The one rule the whole feature turns on: money landed, so the clock is no longer anybody's.
  it('never expires a trade that has been funded, or anything after it', () => {
    for (const status of ['FUNDED', 'SHIPPED', 'INSPECTION', 'COMPLETED', 'SETTLED'] as const) {
      expect(decideUnfundedTrade({ status, hasActiveHold: false }), status).toBe('CLOSED');
    }
  });

  it('leaves every status the EXPIRE edge does not start from alone', () => {
    for (const status of TRADE_STATUSES) {
      if (status === 'PENDING_PAYMENT') continue;
      expect(decideUnfundedTrade({ status, hasActiveHold: false }), status).toBe('CLOSED');
    }
  });

  // The decision is the state machine's, not a second opinion written beside it.
  it('only ever says EXPIRE where the machine draws the edge', () => {
    for (const status of TRADE_STATUSES) {
      if (decideUnfundedTrade({ status, hasActiveHold: false }) !== 'EXPIRE') continue;
      expect(canTransition('EXPIRE', status), status).toContain('EXPIRED');
    }
  });
});
