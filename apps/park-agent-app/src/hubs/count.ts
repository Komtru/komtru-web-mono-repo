// The hub count (SP-M43, SP-M44, SP-M45): what the hub physically holds against what Komtru expects.
//
// Pure, so the count's rules are tested without a screen. The expected list is a SNAPSHOT taken when the count
// starts, so a parcel that is released while the agent walks the shelves does not move under them. Nothing here
// asserts a time: the app never claims when a thing happened (the server stamps custody), and a count is the
// agent's own tally until they send it.
import type { ParkParcel } from '@komtru/api-client';
import { normaliseReference } from './dashboard';

/** A parcel in the hub's hands: received and not yet handed on. Frozen ones are held too, and counted unopened. */
export const HELD_STATUSES = ['AT_SOURCE_HUB', 'AT_DESTINATION_HUB', 'EXCEPTION'] as const;
export const isHeld = (parcel: Pick<ParkParcel, 'status'>): boolean =>
  (HELD_STATUSES as readonly string[]).includes(parcel.status);

export const EXPLANATIONS = {
  COURIER_TOOK_IT: "A courier collected it; the scan wasn't done",
  CANT_FIND: "I can't find it",
  OTHER: 'Something else',
} as const;
export type Explanation = keyof typeof EXPLANATIONS;

export interface ExpectedParcel {
  id: string;
  tradeCode: string | null;
  waybill: string | null;
  frozen: boolean;
}

export interface CountState {
  hubId: string;
  expected: ExpectedParcel[];
  /** Ids of expected parcels the agent has scanned. */
  found: string[];
  /** References scanned that the hub does not expect, as the agent scanned them (upper case). */
  extras: string[];
  explanations: Record<string, Explanation>;
  /** True once the agent has saved the count on this phone. */
  sent: boolean;
  /** Queued incident receipts by parcel id, kept so they survive a reload. Absent on a count saved before this. */
  actionIds?: Record<string, string>;
}

export function startCount(hubId: string, held: readonly ParkParcel[]): CountState {
  return {
    hubId,
    expected: held.filter(isHeld).map((parcel) => ({
      id: parcel.id,
      tradeCode: parcel.tradeCode,
      waybill: parcel.waybill,
      frozen: parcel.status === 'EXCEPTION',
    })),
    found: [],
    extras: [],
    explanations: {},
    sent: false,
  };
}

const matches = (parcel: ExpectedParcel, wanted: string): boolean =>
  (parcel.tradeCode !== null && normaliseReference(parcel.tradeCode) === wanted) ||
  (parcel.waybill !== null && normaliseReference(parcel.waybill) === wanted);

/** One scan or typed code. Counted once; an unknown one is an extra, once; a stray character is nothing. */
export function scan(state: CountState, reference: string): CountState {
  const wanted = normaliseReference(reference);
  if (wanted.length < 3) return state;
  const hit = state.expected.find((parcel) => matches(parcel, wanted));
  if (hit !== undefined) {
    return state.found.includes(hit.id) ? state : { ...state, found: [...state.found, hit.id] };
  }
  return state.extras.includes(wanted) ? state : { ...state, extras: [...state.extras, wanted] };
}

export interface CountSummary {
  expected: number;
  matched: number;
  missing: ExpectedParcel[];
  extra: number;
  /** Frozen parcels found: counted, never opened. */
  frozen: number;
  allMatched: boolean;
}

export function summarise(state: CountState): CountSummary {
  const found = new Set(state.found);
  const missing = state.expected.filter((parcel) => !found.has(parcel.id));
  return {
    expected: state.expected.length,
    matched: state.found.length,
    missing,
    extra: state.extras.length,
    frozen: state.expected.filter((parcel) => parcel.frozen).length,
    allMatched: missing.length === 0 && state.extras.length === 0,
  };
}

export function explain(state: CountState, parcelId: string, explanation: Explanation): CountState {
  if (!state.expected.some((parcel) => parcel.id === parcelId)) return state;
  return { ...state, explanations: { ...state.explanations, [parcelId]: explanation } };
}

// --- on this phone ------------------------------------------------------------------------------------

const KEY = (hubId: string): string => `komtru.park.count.${hubId}`;
const LAST = (hubId: string): string => `komtru.park.count.last.${hubId}`;

export function loadCount(hubId: string): CountState | null {
  try {
    const raw = globalThis.localStorage?.getItem(KEY(hubId));
    return raw === null || raw === undefined ? null : (JSON.parse(raw) as CountState);
  } catch {
    return null;
  }
}

export function saveCount(state: CountState): void {
  try {
    globalThis.localStorage?.setItem(KEY(state.hubId), JSON.stringify(state));
  } catch {
    // A private window with no storage still counts: the tally lasts for the visit.
  }
}

export function clearCount(hubId: string): void {
  try {
    globalThis.localStorage?.removeItem(KEY(hubId));
  } catch {
    // See above.
  }
}

/** What the last sent count said, for "Last counted" on the start screen. The date is the phone's, shown only here. */
export interface LastCount {
  on: string;
  allMatched: boolean;
  differences: number;
}
export function loadLast(hubId: string): LastCount | null {
  try {
    const raw = globalThis.localStorage?.getItem(LAST(hubId));
    return raw === null || raw === undefined ? null : (JSON.parse(raw) as LastCount);
  } catch {
    return null;
  }
}
export function saveLast(hubId: string, last: LastCount): void {
  try {
    globalThis.localStorage?.setItem(LAST(hubId), JSON.stringify(last));
  } catch {
    // See above.
  }
}
