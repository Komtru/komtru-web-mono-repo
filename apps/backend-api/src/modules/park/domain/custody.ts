// T-092's pure rules: which hub a step happens at, which permission flag it needs, which PIN leg it
// validates, and what a seal state means. No database, no Redis, no clock.
//
// The one rule everything here exists to serve (design §7.3): **the hub is resolved from the parcel
// and the agent's own assignments, never from the request.** A client that could name the hub could
// claim custody at a terminal it has nothing to do with, and no amount of checking afterwards
// recovers from that.
import { canTransition, type ParcelStatus, type TransitionContext } from './parcel.js';

/** Four digits, drawn from `platform/crypto/random.ts`'s unbiased generator (design §7.2). */
export const PIN_DIGITS = 4;
/** Three strikes and the PIN locks, release freezes and a custody case opens (U5, TO-PA5). */
export const PIN_MAX_ATTEMPTS = 3;
/**
 * The HMAC domain for a handover PIN. Without it the digest of `0421` is the same value whether it
 * was an OTP or a PIN, so a leaked row from one table confirms a guess against the other.
 */
export const PIN_HMAC_DOMAIN = 'park.handover-pin';

/** Which end of the journey a custody step belongs to. Rides on `park.parcel.received`. */
export const CUSTODY_LEGS = ['SOURCE', 'DESTINATION'] as const;
export type CustodyLeg = (typeof CUSTODY_LEGS)[number];

/** The assignment flags that authorise custody work. `can_add_staff` is T-091's, not a custody flag. */
export const CUSTODY_FLAGS = ['canReceive', 'canInspect', 'canRelease'] as const;
export type CustodyFlag = (typeof CUSTODY_FLAGS)[number];

export type CustodyAction = 'RECEIVE' | 'INSPECT' | 'DISPATCH' | 'RELEASE' | 'EXCEPTION' | 'EVIDENCE';

/**
 * What each action needs. An empty list means "any custody flag at this hub": raising an exception
 * (PA10) is a safety valve, and a receive-only agent who finds a crushed box must not be unable to
 * say so. Design names no flag for it; this is the documented default.
 */
export const FLAGS_FOR_ACTION: Readonly<Record<CustodyAction, readonly CustodyFlag[]>> = Object.freeze({
  RECEIVE: ['canReceive'],
  INSPECT: ['canInspect'],
  // Handing a parcel to the onward carrier is the receiving agent's job at the source hub (§7.4.4).
  DISPATCH: ['canReceive'],
  RELEASE: ['canRelease'],
  EXCEPTION: [],
  // A custody photo is taken both at intake and at inspection, so either flag may ask for a ticket.
  EVIDENCE: ['canReceive', 'canInspect'],
});

/** The shape of a parcel these rules read. Anything else on the row is none of their business. */
export interface ParcelFacts {
  status: ParcelStatus;
  /** Null when the seller did not pick an origin hub: the destination hub is then both ends. */
  originHubId: string | null;
  destinationHubId: string;
  statusBeforeException?: ParcelStatus | null;
}

/**
 * The hub a parcel enters Park custody at.
 *
 * Null `origin_hub_id` is the seller declining an origin hub (§7.4.2), which leaves one hub holding
 * the parcel from intake to release — the same journey as `origin = destination`, and handled by the
 * same `sameHub` branch of the state machine rather than by a sixth parcel status.
 */
export const sourceHubId = (parcel: ParcelFacts): string => parcel.originHubId ?? parcel.destinationHubId;

/** §7.2's "origin may equal destination, which skips IN_TRANSIT", including the null-origin case. */
export const isSameHub = (parcel: ParcelFacts): boolean =>
  parcel.originHubId === null || parcel.originHubId === parcel.destinationHubId;

/** The transition context the state machine needs for this parcel, built once and never guessed. */
export const transitionContext = (parcel: ParcelFacts): TransitionContext => ({
  sameHub: isSameHub(parcel),
  statusBeforeException: parcel.statusBeforeException ?? null,
});

/** `canTransition` with this parcel's own context. The ONLY gate on a parcel move. */
export const canMove = (parcel: ParcelFacts, to: ParcelStatus): boolean =>
  canTransition(parcel.status, to, transitionContext(parcel));

/**
 * Where the parcel physically is right now, and therefore which hub's agents may act on it.
 *
 * `IN_TRANSIT` resolves to the destination hub: nobody holds the parcel, and the hub accountable for
 * it next is the one expecting it. `EXCEPTION` resolves through the state it will resume to, so a
 * frozen parcel stays under the same hub's agents.
 */
export function custodyHubId(parcel: ParcelFacts): string {
  const status = parcel.status === 'EXCEPTION' ? (parcel.statusBeforeException ?? null) : parcel.status;
  switch (status) {
    case 'AWAITING_SOURCE_DROPOFF':
    case 'AT_SOURCE_HUB':
      return sourceHubId(parcel);
    default:
      return parcel.destinationHubId;
  }
}

export interface IntakeStep {
  leg: CustodyLeg;
  /** The hub whose agents may log this intake. */
  hubId: string;
  to: ParcelStatus;
  /** The PIN this intake must validate first; null when the leg carries none. */
  pinLeg: 'DROPOFF' | null;
  kind: 'DROPOFF_RECEIVED' | 'ARRIVAL_LOGGED';
}

/**
 * The intake a parcel is waiting for (U2), or undefined when it is waiting for none.
 *
 * Source: the seller's drop-off, which validates the seller's `DROPOFF` PIN (§7.4.3). Destination:
 * the arrival of a parcel already dispatched, which validates nothing — the buyer's `PICKUP` PIN
 * belongs to the release, not to the arrival.
 */
export function intakeStep(parcel: ParcelFacts): IntakeStep | undefined {
  if (parcel.status === 'AWAITING_SOURCE_DROPOFF') {
    return {
      leg: 'SOURCE',
      hubId: sourceHubId(parcel),
      to: 'AT_SOURCE_HUB',
      pinLeg: 'DROPOFF',
      kind: 'DROPOFF_RECEIVED',
    };
  }
  if (parcel.status === 'IN_TRANSIT') {
    return {
      leg: 'DESTINATION',
      hubId: parcel.destinationHubId,
      to: 'AT_DESTINATION_HUB',
      pinLeg: null,
      kind: 'ARRIVAL_LOGGED',
    };
  }
  return undefined;
}

/**
 * True when this receipt happens at the hub the buyer collects from.
 *
 * A two-hub parcel reaches it on the `DESTINATION` leg. A one-hub parcel (origin = destination, or
 * no origin hub at all) never has a `DESTINATION` leg — its single `SOURCE` receipt IS the arrival
 * the buyer is waiting for. Without this flag a consumer of `park.parcel.received` would have to
 * re-derive the route to know whether to tell the buyer their parcel is ready, and T-094's "collect
 * it, and the agent takes the cash fee" notice would never fire for a one-hub parcel.
 */
export const isFinalHub = (parcel: ParcelFacts, leg: CustodyLeg): boolean =>
  leg === 'DESTINATION' || isSameHub(parcel);

/**
 * Whether a hub's operating state gates this step.
 *
 * Only the SOURCE intake. `CLOSED`, `FULL` and `UNABLE_TO_RECEIVE` mean "do not send me anything
 * new", and §7.8 keeps such a hub out of the ship step's choices in the first place — but a parcel
 * already `IN_TRANSIT` to it has a courier standing at the counter, and refusing that arrival strands
 * the parcel in a lorry rather than protecting anything. Releasing and inspecting what the hub
 * already holds are gated by `status` alone, for the same reason.
 */
export const requiresOpenHub = (action: CustodyAction, leg?: CustodyLeg): boolean =>
  action === 'RECEIVE' && leg === 'SOURCE';

/** A seal an agent cannot sign off: §7.4.7's damaged or tampered box. */
export const sealRaisesException = (seal: 'INTACT' | 'DAMAGED' | 'TAMPERED'): boolean => seal !== 'INTACT';

/** The states a release may be reached from, as the machine sees them (`sameHub` included). */
export const canRelease = (parcel: ParcelFacts): boolean => canMove(parcel, 'RELEASED');

/**
 * The states a parcel can be inspected in: the two in which a hub actually has it in its hands.
 *
 * An inspection is a judgement rather than a step, so it moves nothing and `canTransition` has no
 * arrow to ask about — which is exactly why the rule is written here, beside the transitions, and
 * not as a condition in a service.
 */
export const INSPECTABLE: readonly ParcelStatus[] = ['AT_SOURCE_HUB', 'AT_DESTINATION_HUB'];

export const canInspect = (parcel: ParcelFacts): boolean => INSPECTABLE.includes(parcel.status);
