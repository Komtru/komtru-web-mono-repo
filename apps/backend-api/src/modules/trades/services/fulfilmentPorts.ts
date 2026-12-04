// What fulfilment needs from modules that do not exist yet, as ports, in the style of ports.ts.
// Kept apart from TradeDeps so T-061's fixtures did not change; the production module builds one of
// these from TradeDeps plus the two seams below.
import type { Db } from '../../../db/index.js';
import { ApiError } from '../../../platform/errors.js';
import type { Tx } from '../../../platform/events/publish.js';
import type { EnabledCompany } from '../domain/fulfilment.js';
import type { TradeDeps } from './ports.js';

export interface FulfilmentDeps {
  db: Db;
  cities: TradeDeps['cities'];
  proofFiles: TradeDeps['proofFiles'];
  standards: TradeDeps['standards'];
  /** Every `ENABLED` logistics company, Park's default row included (the builder pins and splits it). */
  logistics: { enabledCompanies: (tx: Tx) => Promise<EnabledCompany[]> };
  /** Design §7.8 and §7.4.2: everything the ship step and the two parties need from Park. */
  park: ParkPort;
  now: () => Date;
}

/** The seller's choice, as the ship step receives it. The cities come from the accepted terms. */
export interface ParkParcelRequest {
  tradeId: string;
  destinationHubId: string;
  originHubId: string | null;
  deliveryCityId: string;
  shipsFromCityId: string;
  waybill?: string | null;
  transitCarrier?: string | null;
  driverPhone?: string | null;
  vehiclePlate?: string | null;
}

export interface ParkHubSummary {
  id: string;
  code: string;
  name: string;
  branch: string;
  cityId: string;
  addressLine: string;
  landmark: string | null;
  operatingHours: string | null;
}

export interface ParkParcelCreated {
  parcelId: string;
  status: string;
  /** The seller's own four digits, returned once, for the screen that sends them to the hub. */
  dropoffPin: string;
  dropoffHub: ParkHubSummary;
  collectionHub: ParkHubSummary;
  replayed: boolean;
}

export interface ParkHandover {
  parcelId: string;
  status: string;
  dropoffHub: ParkHubSummary;
  collectionHub: ParkHubSummary;
  sameHub: boolean;
  waybill: string | null;
  /** `DROPOFF` for the seller, `PICKUP` for the buyer. The caller never asks for the other one. */
  leg: 'DROPOFF' | 'PICKUP';
  pin: string | null;
  pinLocked: boolean;
  pinVerified: boolean;
  attemptsRemaining: number;
}

/**
 * Park, as the trades module is allowed to know it.
 *
 * Three questions and no imports: `trades` cannot import `park` (park imports trades, and a cycle
 * would be the end of both barrels), so the park module supplies these through `createModules`,
 * exactly as disputes supplies `hasOpenDispute`.
 */
export interface ParkPort {
  /** Which of these cities Park serves today. May be answered from a cache: it draws a screen. */
  serviceableCityIds: (tx: Tx, cityIds: readonly string[]) => Promise<ReadonlySet<string>>;
  /**
   * Creates the parcel and both PINs in the caller's transaction, re-checking coverage and the hubs'
   * cities with no cache. Refuses with `PARK_NOT_AVAILABLE_IN_CITY` or a 422 naming the hub field.
   */
  createParcel: (tx: Tx, input: ParkParcelRequest) => Promise<ParkParcelCreated>;
  /** One party's own leg of the handover (AB1, AB2). Undefined when the trade has no parcel. */
  handover: (
    tx: Tx,
    input: { tradeId: string; leg: 'DROPOFF' | 'PICKUP' },
  ) => Promise<ParkHandover | undefined>;
  /**
   * Whether this trade already has a Park parcel, and whether it is still in play — no PIN, no hubs,
   * nothing a screen would show. Two callers: the ship step, which must apply X1 before it creates
   * anything but must still answer a retry with the parcel that exists; and the self-arranged branch,
   * which refuses to arrange a second shipment of an item already inside Park.
   */
  parcelForTrade: (
    tx: Tx,
    tradeId: string,
  ) => Promise<{ parcelId: string; status: string; live: boolean } | undefined>;
}

/**
 * SEAM(T-085, T-087). The logistics schema does not exist, so there are no companies to offer. T-087
 * replaces this with a read of `logistics_companies WHERE status = 'ENABLED'` through its barrel; the
 * ship step then lists them with no further change here.
 */
export const noLogisticsCompanies: FulfilmentDeps['logistics'] = {
  enabledCompanies: () => Promise.resolve([]),
};

/**
 * A process wired without the park module: no city is serviceable, so the ship step reports Park as
 * unavailable with the reason, and the two write paths refuse rather than pretending.
 *
 * T-093 closed this seam — `createModules` passes the park module's own port — but the fallback
 * stays, because `buildFulfilmentDeps` is used by fixtures and by any process built without park,
 * and "no coverage" is the truthful answer there rather than a crash on a missing dependency.
 */
export const noParkCoverage: FulfilmentDeps['park'] = {
  serviceableCityIds: () => Promise.resolve(new Set<string>()),
  createParcel: () => {
    throw new ApiError(
      409,
      'PARK_NOT_AVAILABLE_IN_CITY',
      'Park is not available for this trade',
      'Park Hub Transit is not switched on here. Ship another way.',
    );
  },
  handover: () => Promise.resolve(undefined),
  parcelForTrade: () => Promise.resolve(undefined),
};
