import { describe, expect, it } from 'vitest';
import {
  ratingOffer,
  ratingWindowCloses,
  checkRatable,
} from '../../../src/modules/reputation/domain/rating.js';

const buyer = '00000000-0000-4000-8000-000000000001';
const seller = '00000000-0000-4000-8000-000000000002';
const stranger = '00000000-0000-4000-8000-000000000003';
const completedAt = new Date('2026-11-01T10:00:00Z');
const trade = { status: 'SETTLED', buyerUserId: buyer, sellerUserId: seller, completedAt };
const day = 24 * 3600 * 1000;

describe('who may rate whom, and when (M12 D2)', () => {
  it('lets the buyer rate the seller and the seller rate the buyer', () => {
    expect(
      checkRatable({ trade, raterUserId: buyer, now: new Date(+completedAt + day), windowDays: 14 }),
    ).toEqual({
      ok: true,
      rateeUserId: seller,
    });
    expect(
      checkRatable({ trade, raterUserId: seller, now: new Date(+completedAt + day), windowDays: 14 }),
    ).toEqual({
      ok: true,
      rateeUserId: buyer,
    });
  });

  it('refuses anyone who was not a party, without saying why', () => {
    expect(checkRatable({ trade, raterUserId: stranger, now: completedAt, windowDays: 14 })).toEqual({
      ok: false,
      reason: 'NOT_A_PARTY',
    });
  });

  it('refuses a trade that has not finished', () => {
    for (const status of ['INSPECTION', 'DISPUTED', 'CANCELLED_REFUNDED', 'FUNDED']) {
      expect(
        checkRatable({ trade: { ...trade, status }, raterUserId: buyer, now: completedAt, windowDays: 14 }),
      ).toEqual({ ok: false, reason: 'NOT_COMPLETED' });
    }
  });

  it('accepts COMPLETED as well as SETTLED', () => {
    expect(
      checkRatable({
        trade: { ...trade, status: 'COMPLETED' },
        raterUserId: buyer,
        now: completedAt,
        windowDays: 14,
      }).ok,
    ).toBe(true);
  });

  it('closes the window after the configured number of days', () => {
    expect(ratingWindowCloses(completedAt, 14).toISOString()).toBe('2026-11-15T10:00:00.000Z');
    expect(
      checkRatable({ trade, raterUserId: buyer, now: new Date(+completedAt + 14 * day), windowDays: 14 }).ok,
    ).toBe(true);
    expect(
      checkRatable({ trade, raterUserId: buyer, now: new Date(+completedAt + 14 * day + 1), windowDays: 14 }),
    ).toEqual({ ok: false, reason: 'WINDOW_CLOSED' });
  });

  it('refuses a trade with no completion time rather than treating the window as open', () => {
    expect(
      checkRatable({
        trade: { ...trade, completedAt: null },
        raterUserId: buyer,
        now: completedAt,
        windowDays: 14,
      }),
    ).toEqual({ ok: false, reason: 'NOT_COMPLETED' });
  });
});

// F-038: the entry point on a completed trade is drawn from this and from nothing the client works out.
describe('whether a completed trade still offers the rating (F-038)', () => {
  const inside = new Date(+completedAt + day);
  const after = new Date(+completedAt + 15 * day);

  it('offers it to a party inside the window who has not rated', () => {
    expect(
      ratingOffer({ trade, raterUserId: buyer, now: inside, windowDays: 14, alreadyRated: false }),
    ).toEqual({ canRate: true, rateeUserId: seller });
  });

  it('withdraws it once the person has rated', () => {
    expect(
      ratingOffer({ trade, raterUserId: buyer, now: inside, windowDays: 14, alreadyRated: true }),
    ).toEqual({ canRate: false, refusal: 'ALREADY_RATED' });
  });

  it('withdraws it once the window closes', () => {
    expect(
      ratingOffer({ trade, raterUserId: buyer, now: after, windowDays: 14, alreadyRated: false }),
    ).toEqual({ canRate: false, refusal: 'WINDOW_CLOSED' });
  });

  it('says "you already rated" rather than "the window shut" when both are true', () => {
    expect(
      ratingOffer({ trade, raterUserId: buyer, now: after, windowDays: 14, alreadyRated: true }),
    ).toEqual({ canRate: false, refusal: 'ALREADY_RATED' });
  });

  it('tells a stranger nothing beyond "not a party", whatever else is true', () => {
    expect(
      ratingOffer({ trade, raterUserId: stranger, now: after, windowDays: 14, alreadyRated: true }),
    ).toEqual({ canRate: false, refusal: 'NOT_A_PARTY' });
  });

  it('withdraws it on a trade that has not finished', () => {
    expect(
      ratingOffer({
        trade: { ...trade, status: 'INSPECTION', completedAt: null },
        raterUserId: buyer,
        now: inside,
        windowDays: 14,
        alreadyRated: false,
      }),
    ).toEqual({ canRate: false, refusal: 'NOT_COMPLETED' });
  });
});
