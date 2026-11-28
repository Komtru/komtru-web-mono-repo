// F-032: what withdrawing a dispute does to the trade (owner, 2026-11-20). The trade returns to the
// status it was disputed from, and the clock that was running there carries on with the time it had
// left when the dispute was opened: not a fresh window, and not an immediate release.
import { describe, expect, it } from 'vitest';
import {
  RESUMED_CLOCK,
  planDisputeWithdrawal,
  remainingAtDispute,
} from '../../../../src/modules/trades/domain/disputeWithdrawal.js';

const HOUR = 3_600_000;
const disputedAt = new Date('2026-11-20T10:00:00.000Z');
const now = new Date('2026-11-22T16:30:00.000Z');

describe('remainingAtDispute', () => {
  it('is the time between the dispute opening and the deadline', () => {
    expect(remainingAtDispute(new Date(disputedAt.getTime() + 41 * HOUR), disputedAt)).toBe(41 * HOUR);
  });

  it('is never negative: a deadline already passed when the dispute opened leaves nothing', () => {
    expect(remainingAtDispute(new Date(disputedAt.getTime() - HOUR), disputedAt)).toBe(0);
    expect(remainingAtDispute(disputedAt, disputedAt)).toBe(0);
  });
});

describe('planDisputeWithdrawal', () => {
  it('resumes inspection with the time it had left, counted from the withdrawal', () => {
    const plan = planDisputeWithdrawal({
      disputedFrom: 'INSPECTION',
      disputedAt,
      now,
      clockDueAt: new Date(disputedAt.getTime() + 41 * HOUR),
    });
    expect(plan).toEqual({
      to: 'INSPECTION',
      clock: { kind: 'INSPECTION', remainingMs: 41 * HOUR, dueAt: new Date(now.getTime() + 41 * HOUR) },
    });
  });

  it('resumes an inspection that had run out as due now, so the sweep releases it normally', () => {
    const plan = planDisputeWithdrawal({
      disputedFrom: 'INSPECTION',
      disputedAt,
      now,
      clockDueAt: new Date(disputedAt.getTime() - 5 * HOUR),
    });
    expect(plan.clock).toEqual({ kind: 'INSPECTION', remainingMs: 0, dueAt: now });
  });

  it('does not care how long the dispute stayed open', () => {
    const later = new Date(now.getTime() + 30 * 24 * HOUR);
    const plan = planDisputeWithdrawal({
      disputedFrom: 'INSPECTION',
      disputedAt,
      now: later,
      clockDueAt: new Date(disputedAt.getTime() + 2 * HOUR),
    });
    expect(plan.clock?.dueAt).toEqual(new Date(later.getTime() + 2 * HOUR));
  });

  // The dispute's moment is stamped by the database's clock and the withdrawal's by the app's. A
  // withdrawal that reads a moment earlier must not end the window before it would have ended anyway.
  it('counts from the dispute, not before it, when the clocks disagree', () => {
    const dueAt = new Date(disputedAt.getTime() + 4 * HOUR);
    const plan = planDisputeWithdrawal({
      disputedFrom: 'INSPECTION',
      disputedAt,
      now: new Date(disputedAt.getTime() - 50),
      clockDueAt: dueAt,
    });
    expect(plan.clock?.dueAt).toEqual(dueAt);
  });

  it.each([
    ['SHIPPED', 'DELIVERY'],
    ['UNCONFIRMED_DELIVERY', 'UNCONFIRMED_DELIVERY_GRACE'],
  ] as const)('returns a trade disputed from %s there, resuming its %s clock', (from, kind) => {
    const plan = planDisputeWithdrawal({
      disputedFrom: from,
      disputedAt,
      now,
      clockDueAt: new Date(disputedAt.getTime() + 6 * HOUR),
    });
    expect(plan).toEqual({
      to: from,
      clock: { kind, remainingMs: 6 * HOUR, dueAt: new Date(now.getTime() + 6 * HOUR) },
    });
  });

  // A shipped trade whose delivery deadline already elapsed before the dispute legitimately has no
  // clock: on SHIPPED an elapsed deadline only elapses (no refund edge after dispatch).
  it('resumes no clock for a shipment that had none running', () => {
    expect(planDisputeWithdrawal({ disputedFrom: 'SHIPPED', disputedAt, now, clockDueAt: null })).toEqual({
      to: 'SHIPPED',
      clock: null,
    });
  });

  it('refuses to resume inspection with no deadline, rather than hold or release the money', () => {
    expect(() =>
      planDisputeWithdrawal({ disputedFrom: 'INSPECTION', disputedAt, now, clockDueAt: null }),
    ).toThrow(/no inspection deadline/);
  });

  // Every path into UNCONFIRMED_DELIVERY opens the grace deadline, and only the grace elapsing (or the
  // buyer) moves the trade on. Returning there with no clock would hold the escrow for ever behind a
  // closed case, so it is refused like inspection: the case stays open and the fault is loud.
  it('refuses to return an unconfirmed delivery with no grace deadline, rather than strand the money', () => {
    expect(() =>
      planDisputeWithdrawal({ disputedFrom: 'UNCONFIRMED_DELIVERY', disputedAt, now, clockDueAt: null }),
    ).toThrow(/no grace deadline/);
  });

  it('refuses a status a dispute cannot have been opened from', () => {
    expect(() =>
      planDisputeWithdrawal({ disputedFrom: 'COMPLETED', disputedAt, now, clockDueAt: null }),
    ).toThrow(/cannot return/);
  });

  it('names one clock per status a dispute can be opened from', () => {
    expect(Object.keys(RESUMED_CLOCK).sort()).toEqual(['INSPECTION', 'SHIPPED', 'UNCONFIRMED_DELIVERY']);
  });
});
