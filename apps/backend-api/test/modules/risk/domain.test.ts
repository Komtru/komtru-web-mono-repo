import { describe, expect, it } from 'vitest';
import {
  RESOLUTIONS,
  canTransition,
  isResolved,
  reviewCode,
} from '../../../src/modules/risk/domain/cases.js';
import { RISK_EVENTS, riskRestrictionApplied } from '../../../src/modules/risk/domain/events.js';
import {
  DEFAULT_SINGLE_REVIEWER_MAX_HOURS,
  MAX_RESTRICTION_HOURS,
  canApprove,
  expiryFor,
  isInForce,
  planReviewerRestriction,
  stopsPayouts,
  stopsTrading,
} from '../../../src/modules/risk/domain/restrictions.js';
import { SCORE_CAP, riskScore, signalTotal } from '../../../src/modules/risk/domain/score.js';
import {
  SIGNAL_CATALOGUE,
  SIGNAL_CATEGORIES,
  categoryOf,
  kindOf,
} from '../../../src/modules/risk/domain/signals.js';
import {
  entryExpiry,
  entryNeedsApproval,
  isMatchable,
  maskValue,
  normaliseValue,
} from '../../../src/modules/risk/domain/watchlist.js';

const NOW = new Date('2026-11-29T09:00:00.000Z');
const plan = (type: Parameters<typeof planReviewerRestriction>[0]['type'], hours: number | null) =>
  planReviewerRestriction({ type, hours, singleReviewerMaxHours: DEFAULT_SINGLE_REVIEWER_MAX_HOURS });

describe('the signal catalogue', () => {
  it('puts every signal in one of the three OP-17 filters, weighted at least 1 until the owner says otherwise', () => {
    for (const kind of Object.values(SIGNAL_CATALOGUE)) {
      expect(SIGNAL_CATEGORIES).toContain(kind.category);
      expect(kind.weight).toBeGreaterThanOrEqual(1);
    }
  });

  it('keeps a signal type it does not know, as behaviour, rather than dropping the fact', () => {
    expect(kindOf('PIN_MISMATCH_PATTERN')).toMatchObject({ category: 'BEHAVIOUR', weight: 1 });
    expect(categoryOf('SESSION_REUSE')).toBe('IDENTITY');
    expect(categoryOf('PAYMENT_DECLINED')).toBe('PAYMENTS');
  });
});

describe('the risk score (D4)', () => {
  it('is the weighted count of recent signals', () => {
    expect(riskScore([])).toBe(0);
    expect(
      riskScore([
        { signalType: 'SESSION_REUSE', count: 2 },
        { signalType: 'TRADE_CANCELLED', count: 9 },
      ]),
    ).toBe(11);
  });

  it('is capped, so the column can never overflow, and ignores a negative count', () => {
    expect(riskScore([{ signalType: 'TRADE_CANCELLED', count: 5000 }])).toBe(SCORE_CAP);
    expect(riskScore([{ signalType: 'TRADE_CANCELLED', count: -4 }])).toBe(0);
    expect(
      signalTotal([
        { signalType: 'A', count: 2 },
        { signalType: 'B', count: 3 },
      ]),
    ).toBe(5);
  });
});

describe('who may apply a restriction without a second person (D1, OP-18)', () => {
  it('lets one reviewer pause trades or payouts for up to the single-reviewer limit', () => {
    expect(plan('TRADE_HOLD', 24)).toEqual({ ok: true, needsApproval: false, reason: 'NONE' });
    expect(plan('PAYOUT_HOLD', 1)).toEqual({ ok: true, needsApproval: false, reason: 'NONE' });
  });

  it('wants a second person for a longer one, an indefinite one and any freeze', () => {
    expect(plan('TRADE_HOLD', 25)).toEqual({ ok: true, needsApproval: true, reason: 'LONGER_THAN_LIMIT' });
    expect(plan('PAYOUT_HOLD', null)).toEqual({ ok: true, needsApproval: true, reason: 'INDEFINITE' });
    expect(plan('FULL_FREEZE', 1)).toEqual({ ok: true, needsApproval: true, reason: 'FULL_FREEZE' });
  });

  it('follows a configured limit', () => {
    const wider = planReviewerRestriction({ type: 'TRADE_HOLD', hours: 72, singleReviewerMaxHours: 72 });
    expect(wider).toMatchObject({ needsApproval: false });
  });

  it('refuses a length that is not a whole number of hours inside the ceiling', () => {
    for (const hours of [0, -3, 1.5, MAX_RESTRICTION_HOURS + 1]) {
      expect(plan('TRADE_HOLD', hours)).toEqual({ ok: false, error: 'HOURS_INVALID' });
    }
  });

  it('never lets the person who asked approve their own request', () => {
    expect(canApprove('a', 'a')).toBe(false);
    expect(canApprove('a', 'b')).toBe(true);
  });
});

describe('a restriction in force', () => {
  const base = { status: 'ACTIVE' as const, expiresAt: null, liftedAt: null };

  it('is approved, not lifted and not past its end', () => {
    expect(isInForce(base, NOW)).toBe(true);
    expect(isInForce({ ...base, expiresAt: new Date(NOW.getTime() + 1) }, NOW)).toBe(true);
    expect(isInForce({ ...base, expiresAt: NOW }, NOW)).toBe(false);
    expect(isInForce({ ...base, liftedAt: NOW }, NOW)).toBe(false);
  });

  it('is not in force while it waits for, or was refused by, a second person', () => {
    expect(isInForce({ ...base, status: 'PENDING_APPROVAL' }, NOW)).toBe(false);
    expect(isInForce({ ...base, status: 'REJECTED' }, NOW)).toBe(false);
  });

  it('counts a freeze as both a trade hold and a payout hold', () => {
    expect(stopsTrading('TRADE_HOLD')).toBe(true);
    expect(stopsTrading('PAYOUT_HOLD')).toBe(false);
    expect(stopsPayouts('PAYOUT_HOLD')).toBe(true);
    expect(stopsPayouts('FULL_FREEZE')).toBe(true);
    expect(stopsTrading('FULL_FREEZE')).toBe(true);
  });

  it('ends hours after it began, or never', () => {
    expect(expiryFor(24, NOW)?.toISOString()).toBe('2026-11-30T09:00:00.000Z');
    expect(expiryFor(null, NOW)).toBeNull();
  });
});

describe('the review case', () => {
  it('moves one way: open, in review, then exactly one resolution', () => {
    expect(canTransition('OPEN', 'IN_REVIEW')).toBe(true);
    for (const outcome of RESOLUTIONS) {
      expect(canTransition('IN_REVIEW', outcome)).toBe(true);
      expect(canTransition('OPEN', outcome)).toBe(false);
      for (const next of ['OPEN', 'IN_REVIEW', ...RESOLUTIONS] as const) {
        expect(canTransition(outcome, next)).toBe(false);
      }
    }
    expect(canTransition('IN_REVIEW', 'OPEN')).toBe(false);
  });

  it('knows a resolved case and prints its number', () => {
    expect(isResolved('CLEARED')).toBe(true);
    expect(isResolved('IN_REVIEW')).toBe(false);
    expect(reviewCode(2210)).toBe('RSK-002210');
  });
});

describe('watchlist entries (OP-45)', () => {
  it('wants a second approver for a block and for nothing else', () => {
    expect(entryNeedsApproval('BLOCK')).toBe(true);
    expect(entryNeedsApproval('REVIEW')).toBe(false);
  });

  it('always has an end date, inside a year', () => {
    expect(entryExpiry(90, NOW)?.toISOString()).toBe('2027-02-27T09:00:00.000Z');
    expect(entryExpiry(0, NOW)).toBeNull();
    expect(entryExpiry(366, NOW)).toBeNull();
    expect(entryExpiry(2.5, NOW)).toBeNull();
  });

  it('holds only the value its kind can hold, normalised', () => {
    expect(normaliseValue('DEVICE', ' ABCDEF0123456789ABCDEF ')).toBe('abcdef0123456789abcdef');
    expect(normaliseValue('DEVICE', 'not hex')).toBeNull();
    expect(normaliseValue('ACCOUNT', '11111111-1111-4111-8111-111111111111')).toBe(
      '11111111-1111-4111-8111-111111111111',
    );
    expect(normaliseValue('ACCOUNT', 'someone')).toBeNull();
    expect(normaliseValue('PHONE', '0802 123 9921')).toBe('08021239921');
    expect(normaliseValue('PHONE', 'call me')).toBeNull();
  });

  it('shows enough to recognise an entry and never the whole value', () => {
    expect(maskValue('DEVICE', 'abcdef0123457f3a')).toBe('device •••• 7f3a');
    expect(maskValue('PHONE', '08021239921')).toBe('number •••• 9921');
  });

  it('matches devices and accounts today, since no event carries a phone number or a hub', () => {
    expect(isMatchable('DEVICE')).toBe(true);
    expect(isMatchable('ACCOUNT')).toBe(true);
    expect(isMatchable('PHONE')).toBe(false);
    expect(isMatchable('HUB')).toBe(false);
  });
});

describe('the risk events', () => {
  it('are named risk.aggregate.event, once each, at version 1', () => {
    const types = RISK_EVENTS.map((event) => event.eventType);
    for (const type of types) expect(type).toMatch(/^risk\.[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$/);
    expect(new Set(types).size).toBe(types.length);
    for (const event of RISK_EVENTS) expect(event.version).toBe(1);
  });

  it('carry no score (D4)', () => {
    const payload = {
      userId: '11111111-1111-4111-8111-111111111111',
      restrictionId: '22222222-2222-4222-8222-222222222222',
      type: 'TRADE_HOLD',
      sourceType: 'RULE',
      expiresAt: '2026-11-30T09:00:00.000Z',
    };
    expect(riskRestrictionApplied.payload.parse({ ...payload, score: 91 })).toEqual(payload);
  });
});
