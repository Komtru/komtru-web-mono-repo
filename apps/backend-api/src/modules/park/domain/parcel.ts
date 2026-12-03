// The parcel state machine (design §7.2, T-090). Pure.
//
//   AWAITING_SOURCE_DROPOFF -> AT_SOURCE_HUB -> IN_TRANSIT -> AT_DESTINATION_HUB -> RELEASED
//
// Two rules the table alone cannot say:
//  - origin = destination skips IN_TRANSIT: a parcel that never leaves its hub goes
//    AT_SOURCE_HUB -> RELEASED (the one hub is both ends), so the caller passes `sameHub`.
//  - EXCEPTION is entered from any live state and resumes the STORED prior state, never a state the
//    caller names (`resumeFrom`).
export const PARCEL_STATUSES = [
  'AWAITING_SOURCE_DROPOFF',
  'AT_SOURCE_HUB',
  'IN_TRANSIT',
  'AT_DESTINATION_HUB',
  'RELEASED',
  'EXCEPTION',
] as const;
export type ParcelStatus = (typeof PARCEL_STATUSES)[number];

/** States an exception can be raised from. RELEASED is final and an exception on one is meaningless. */
export const EXCEPTION_ELIGIBLE: readonly ParcelStatus[] = [
  'AWAITING_SOURCE_DROPOFF',
  'AT_SOURCE_HUB',
  'IN_TRANSIT',
  'AT_DESTINATION_HUB',
];

const FORWARD: Record<Exclude<ParcelStatus, 'EXCEPTION'>, readonly ParcelStatus[]> = {
  AWAITING_SOURCE_DROPOFF: ['AT_SOURCE_HUB'],
  AT_SOURCE_HUB: ['IN_TRANSIT'],
  IN_TRANSIT: ['AT_DESTINATION_HUB'],
  AT_DESTINATION_HUB: ['RELEASED'],
  RELEASED: [],
};

export interface TransitionContext {
  /** Origin hub equals destination hub, so the parcel never travels. */
  sameHub?: boolean;
  /** For leaving EXCEPTION: the state stored when it was raised. */
  statusBeforeException?: ParcelStatus | null;
}

export function canTransition(from: ParcelStatus, to: ParcelStatus, ctx: TransitionContext = {}): boolean {
  if (from === to) return false;
  if (to === 'EXCEPTION') return EXCEPTION_ELIGIBLE.includes(from);
  if (from === 'EXCEPTION') {
    const prior = ctx.statusBeforeException;
    return prior !== undefined && prior !== null && prior !== 'EXCEPTION' && to === prior;
  }
  if (ctx.sameHub) {
    // One hub is both ends: it is released straight from where it was received, and never travels.
    if (from === 'AT_SOURCE_HUB') return to === 'RELEASED';
    if (to === 'IN_TRANSIT' || to === 'AT_DESTINATION_HUB') return false;
  }
  return FORWARD[from].includes(to);
}
