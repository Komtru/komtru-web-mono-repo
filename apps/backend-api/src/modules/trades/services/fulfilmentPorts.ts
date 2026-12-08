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
  /** Design §7.1 and m2 §5c/§6: everything the ship step needs from the logistics module. */
  logistics: LogisticsPort;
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
  /** Display only (C23): the buyer pays the agent this in cash at pickup; Komtru never charges it (design §7.7). */
  cashHandlingFee: {
    currency: string;
    minMinor: string;
    maxMinor: string;
    rangeLabel: string;
    paidTo: 'AGENT_IN_CASH';
    throughKomtru: false;
    notice: string;
  };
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

/** What the seller's choice of a courier company produces, as the ship step receives it back. */
export interface CompanyPackageCreated {
  packageId: string;
  status: string;
  companyId: string;
  companyName: string;
  /** True when the trade already had this company's request: the retry returns it untouched. */
  replayed: boolean;
}

/**
 * The logistics module, as the trades module is allowed to know it.
 *
 * Two questions and no imports: `trades` cannot import `logistics` (logistics imports the trades
 * barrel to move the trade when a package ships), so the logistics module supplies these through
 * `createModules`, exactly as park supplies `ParkPort`.
 */
export interface LogisticsPort {
  /** Every `ENABLED` company, Park's default row included (the builder pins and splits it). */
  enabledCompanies: (tx: Tx) => Promise<EnabledCompany[]>;
  /**
   * Creates the `REQUESTED` package in the caller's transaction, re-checking the company with no
   * cache: it exists, it is enabled, and it is not Park (which has its own branch). Refuses with a
   * 409 when the trade already has a live request with someone else.
   */
  requestPackage: (
    tx: Tx,
    input: { tradeId: string; companyId: string; requestedByUserId: string },
  ) => Promise<CompanyPackageCreated>;
  /**
   * Whether this trade already has a package that is not `REJECTED` — the same question
   * `parcelForTrade` answers for Park, and for the same two callers: the ship step, which must
   * apply X1 before it creates anything but still answer a retry; and the other two branches,
   * which refuse to arrange a second shipment of an item a courier already has.
   */
  livePackageForTrade: (
    tx: Tx,
    tradeId: string,
  ) => Promise<{ packageId: string; companyId: string; status: string } | undefined>;
}

/**
 * A process wired without the logistics module: there are no companies to offer, so the ship step
 * shows Park and self-arranged only, and the company branch refuses rather than pretending.
 *
 * T-087 closed this seam — `createModules` passes the logistics module's own port — but the
 * fallback stays, because `buildFulfilmentDeps` is used by fixtures and by any process built
 * without logistics, and "no companies" is the truthful answer there rather than a crash.
 */
export const noLogisticsCompanies: FulfilmentDeps['logistics'] = {
  enabledCompanies: () => Promise.resolve([]),
  requestPackage: () => {
    throw new ApiError(
      409,
      'CONFLICT',
      'Shipping through a company is not available',
      'No logistics company is switched on here. Ship another way.',
      undefined,
      { reason: 'NO_LOGISTICS_COMPANIES' },
    );
  },
  livePackageForTrade: () => Promise.resolve(undefined),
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
