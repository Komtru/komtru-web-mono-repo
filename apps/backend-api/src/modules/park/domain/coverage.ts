// Park's coverage rules (design §7.8, T-093). Pure: no database, no Redis, no clock.
//
// The one question: **can Park actually carry a parcel for this city today?** The ship step asks it
// of two cities (where the seller is and where the buyer is), the parcel creation asks it again
// inside its own transaction, and TrustOps asks it of the whole network. All three ask it here.
import { isServing, type HubStatus, type OperatingState } from './hub.js';

/** What coverage needs to know about a hub. Anything else on the row is none of its business. */
export interface CoverageHub {
  status: HubStatus;
  operatingState: OperatingState;
  /** An ACTIVE assignment at this hub holding `can_receive`. */
  hasReceivingAgent: boolean;
  /** An ACTIVE assignment at this hub holding `can_release`. */
  hasReleasingAgent: boolean;
}

/**
 * §7.8: a hub covers its city when it is `ACTIVE` and `OPEN` and has at least one `ACTIVE` agent who
 * can receive and at least one who can release.
 *
 * Both flags, and deliberately not "an agent with either": a hub that can take a parcel in but has
 * nobody who may hand it over is not coverage, it is a parcel the buyer cannot collect. The two
 * flags may sit on different people — design never says one agent must hold both, and a terminal
 * where the receiving clerk and the releasing supervisor are different people is the normal case.
 */
export const isCovered = (hub: CoverageHub): boolean =>
  isServing(hub) && hub.hasReceivingAgent && hub.hasReleasingAgent;

/**
 * How long a cached coverage answer is trusted.
 *
 * Short, because the answer is a promise to a seller about to hand over a physical item: a hub that
 * closed five minutes ago must stop being offered quickly, and the parcel creation re-checks inside
 * its transaction anyway, so a stale yes costs a refusal at the last step rather than a lost parcel.
 */
export const COVERAGE_TTL_SECONDS = 300;

export const COVERAGE_KEY_PREFIX = 'park:coverage:city';

export const coverageKey = (prefix: string, cityId: string): string => `${prefix}:${cityId}`;

/** Redis holds strings; a cached "no" has to be as real as a cached "yes" or every miss is a query. */
export const COVERED = '1';
export const NOT_COVERED = '0';

export const decodeCoverage = (value: string | null): boolean | undefined =>
  value === COVERED ? true : value === NOT_COVERED ? false : undefined;

export const encodeCoverage = (covered: boolean): string => (covered ? COVERED : NOT_COVERED);
