// M13 §2 D1 and D2, as rules the database repeats. A restriction pauses what a person can do and is never a
// silent ban:
//
//   - a rule may apply only a time-boxed one (the table's CHECK says so too);
//   - a reviewer may apply any, and names themselves;
//   - an indefinite one, a FULL_FREEZE, or one longer than the single-reviewer limit needs a second person
//     (OP-18: "above a limit, a second person"), who is not the one who asked.
//
// M13 documents no limit. The default is 24 hours, the one length the design draws a single reviewer applying
// (OP-18 "Pause new orders for 24 hours"), configurable as `risk.single_reviewer_max_hold_hours`.
export const RESTRICTION_TYPES = ['TRADE_HOLD', 'PAYOUT_HOLD', 'FULL_FREEZE'] as const;
export type RestrictionType = (typeof RESTRICTION_TYPES)[number];

export const RESTRICTION_SOURCES = ['RULE', 'REVIEWER'] as const;
export type RestrictionSource = (typeof RESTRICTION_SOURCES)[number];

/** `PENDING_APPROVAL` waits for a second person; `REJECTED` was refused by one; the rest took effect. */
export const RESTRICTION_STATUSES = ['PENDING_APPROVAL', 'ACTIVE', 'REJECTED'] as const;
export type RestrictionStatus = (typeof RESTRICTION_STATUSES)[number];

export const DEFAULT_SINGLE_REVIEWER_MAX_HOURS = 24;
export const MAX_RESTRICTION_HOURS = 24 * 90;
const HOUR_MS = 3_600_000;

export interface RestrictionRequest {
  type: RestrictionType;
  /** Null is indefinite. */
  hours: number | null;
  singleReviewerMaxHours: number;
}

export type RestrictionPlan =
  | { ok: true; needsApproval: boolean; reason: 'NONE' | 'INDEFINITE' | 'FULL_FREEZE' | 'LONGER_THAN_LIMIT' }
  | { ok: false; error: 'HOURS_INVALID' };

export function planReviewerRestriction(request: RestrictionRequest): RestrictionPlan {
  const { hours } = request;
  if (hours !== null && (!Number.isInteger(hours) || hours < 1 || hours > MAX_RESTRICTION_HOURS)) {
    return { ok: false, error: 'HOURS_INVALID' };
  }
  if (request.type === 'FULL_FREEZE') return { ok: true, needsApproval: true, reason: 'FULL_FREEZE' };
  if (hours === null) return { ok: true, needsApproval: true, reason: 'INDEFINITE' };
  if (hours > request.singleReviewerMaxHours) {
    return { ok: true, needsApproval: true, reason: 'LONGER_THAN_LIMIT' };
  }
  return { ok: true, needsApproval: false, reason: 'NONE' };
}

export const expiryFor = (hours: number | null, now: Date): Date | null =>
  hours === null ? null : new Date(now.getTime() + hours * HOUR_MS);

export interface RestrictionLike {
  status: RestrictionStatus;
  expiresAt: Date | null;
  liftedAt: Date | null;
}

/** In force right now: approved, not lifted, not past its end. */
export const isInForce = (row: RestrictionLike, now: Date): boolean =>
  row.status === 'ACTIVE' && row.liftedAt === null && (row.expiresAt === null || row.expiresAt > now);

/** Placing an order or accepting one: a freeze stops everything a trade hold stops. */
export const stopsTrading = (type: RestrictionType): boolean =>
  type === 'TRADE_HOLD' || type === 'FULL_FREEZE';
/** A payout: the ledger's own hold types are exactly these two. */
export const stopsPayouts = (type: RestrictionType): boolean =>
  type === 'PAYOUT_HOLD' || type === 'FULL_FREEZE';

/** The person who asked cannot be the person who approves (the database refuses it as well). */
export const canApprove = (requestedBy: string, approver: string): boolean => requestedBy !== approver;

export const RESTRICTION_LABELS: Record<RestrictionType, string> = {
  TRADE_HOLD: 'Trades paused',
  PAYOUT_HOLD: 'Payouts held',
  FULL_FREEZE: 'Account frozen',
};
