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
/** `completedAt` + 14 days: the one window every case below shares. */
const closes = new Date(+completedAt + 14 * day);

describe('who may rate whom, and when (M12 D2)', () => {
  it('lets the buyer rate the seller and the seller rate the buyer', () => {
    expect(
      checkRatable({ trade, raterUserId: buyer, now: new Date(+completedAt + day), windowDays: 14 }),
    ).toEqual({
      ok: true,
      rateeUserId: seller,
      windowClosesAt: closes,
    });
    expect(
      checkRatable({ trade, raterUserId: seller, now: new Date(+completedAt + day), windowDays: 14 }),
    ).toEqual({
      ok: true,
      rateeUserId: buyer,
      windowClosesAt: closes,
    });
  });

  it('refuses anyone who was not a party, without saying why', () => {
    expect(checkRatable({ trade, raterUserId: stranger, now: completedAt, windowDays: 14 })).toEqual({
      ok: false,
      reason: 'NOT_A_PARTY',
      // A stranger is told nothing, the window included.
      windowClosesAt: null,
    });
  });

  it('refuses a trade that has not finished', () => {
    for (const status of ['INSPECTION', 'DISPUTED', 'CANCELLED_REFUNDED', 'FUNDED']) {
      expect(
        checkRatable({ trade: { ...trade, status }, raterUserId: buyer, now: completedAt, windowDays: 14 }),
      ).toEqual({ ok: false, reason: 'NOT_COMPLETED', windowClosesAt: null });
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
      // A shut window is still a window: the screens say when it shut.
    ).toEqual({ ok: false, reason: 'WINDOW_CLOSED', windowClosesAt: closes });
  });

  it('refuses a trade with no completion time rather than treating the window as open', () => {
    expect(
      checkRatable({
        trade: { ...trade, completedAt: null },
        raterUserId: buyer,
        now: completedAt,
        windowDays: 14,
      }),
    ).toEqual({ ok: false, reason: 'NOT_COMPLETED', windowClosesAt: null });
  });

  /* The two facts have to come off one verdict. Derived apart — the refusal from the status, the window
     from `completedAt` — a trade that finished and then left a ratable status reported a live deadline
     for a rating it can never accept, and the screen drew a countdown under "not finished yet". */
  it('reports no window on a trade that finished and then stopped being ratable', () => {
    expect(
      checkRatable({
        trade: { ...trade, status: 'DISPUTED' },
        raterUserId: buyer,
        now: completedAt,
        windowDays: 14,
      }),
    ).toEqual({ ok: false, reason: 'NOT_COMPLETED', windowClosesAt: null });
  });
});

// F-038: the entry point on a completed trade is drawn from this and from nothing the client works out.
describe('whether a completed trade still offers the rating (F-038)', () => {
  const inside = new Date(+completedAt + day);
  const after = new Date(+completedAt + 15 * day);

  it('offers it to a party inside the window who has not rated', () => {
    expect(
      ratingOffer({ trade, raterUserId: buyer, now: inside, windowDays: 14, alreadyRated: false }),
    ).toEqual({ canRate: true, rateeUserId: seller, windowClosesAt: closes });
  });

  it('withdraws it once the person has rated', () => {
    expect(
      ratingOffer({ trade, raterUserId: buyer, now: inside, windowDays: 14, alreadyRated: true }),
    ).toEqual({ canRate: false, refusal: 'ALREADY_RATED', windowClosesAt: closes });
  });

  it('withdraws it once the window closes', () => {
    expect(
      ratingOffer({ trade, raterUserId: buyer, now: after, windowDays: 14, alreadyRated: false }),
    ).toEqual({ canRate: false, refusal: 'WINDOW_CLOSED', windowClosesAt: closes });
  });

  it('says "you already rated" rather than "the window shut" when both are true', () => {
    expect(
      ratingOffer({ trade, raterUserId: buyer, now: after, windowDays: 14, alreadyRated: true }),
    ).toEqual({ canRate: false, refusal: 'ALREADY_RATED', windowClosesAt: closes });
  });

  it('tells a stranger nothing beyond "not a party", whatever else is true', () => {
    expect(
      ratingOffer({ trade, raterUserId: stranger, now: after, windowDays: 14, alreadyRated: true }),
    ).toEqual({ canRate: false, refusal: 'NOT_A_PARTY', windowClosesAt: null });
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
    ).toEqual({ canRate: false, refusal: 'NOT_COMPLETED', windowClosesAt: null });
  });
});
