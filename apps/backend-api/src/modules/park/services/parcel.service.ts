// The parcel itself (T-093): created by the ship step, read by the two parties, swept by the ageing
// job. F-061 moves a parcel through custody; this file is where one comes from and where it is seen
// from outside a hub.
//
// Money appears nowhere. The cash handling fee is informational and T-094's to expose (C23); nothing
// here reads a fee, and `park_parcels` has no column for one.
import { and, eq, gt, inArray, lt, sql } from 'drizzle-orm';
import { ApiError } from '../../../platform/errors.js';
import type { Tx } from '../../../platform/events/publish.js';
import type { Db } from '../../../db/index.js';
import { isSameHub } from '../domain/custody.js';
import type { ParcelStatus } from '../domain/parcel.js';
import type { PinLeg } from '../domain/pin.js';
import { parkHubs, type ParkHub } from '../infrastructure/postgres/schema/hubs.js';
import { parkParcels, type ParkParcel } from '../infrastructure/postgres/schema/parcels.js';
import { cashHandlingFeeView, type CashHandlingFeeView } from '../../config/index.js';
import { hubForParcel } from './coverage.service.js';
import { issuePin, livePinFacts, revealPin, type PinDeps } from './pin.service.js';
import { openCustodyCase } from './trail.js';

/** Which side of the journey a hub is on, for the two refusals below. */
type HubSide = 'destinationHubId' | 'originHubId';

const unknownHub = (side: HubSide): ApiError =>
  new ApiError(
    422,
    'VALIDATION_FAILED',
    'That Park hub could not be used',
    'Choose a hub from the list for the city.',
    [{ path: side, message: 'not a hub that can take this parcel' }],
  );

const wrongCity = (side: HubSide): ApiError =>
  new ApiError(
    422,
    'VALIDATION_FAILED',
    'That Park hub is in the wrong city',
    side === 'destinationHubId'
      ? 'The collection hub has to be in the delivery city on this trade.'
      : 'The drop-off hub has to be in the city you are shipping from.',
    [{ path: side, message: 'not in the required city' }],
  );

/** §7.8's refusal, which the ship step also draws before the seller ever gets here. */
export const notAvailableInCity = (detail: string): ApiError =>
  new ApiError(409, 'PARK_NOT_AVAILABLE_IN_CITY', 'Park is not available for this trade', detail);

export interface CreateParcelInput {
  tradeId: string;
  destinationHubId: string;
  /** Null when the seller carries the parcel to the collection hub themselves: one hub, both ends. */
  originHubId: string | null;
  /** From the accepted terms. The caller owns the trade, so it owns these. */
  deliveryCityId: string;
  shipsFromCityId: string;
  waybill?: string | null;
  transitCarrier?: string | null;
  driverPhone?: string | null;
  vehiclePlate?: string | null;
}

export interface ParkHubView {
  id: string;
  code: string;
  name: string;
  branch: string;
  cityId: string;
  addressLine: string;
  landmark: string | null;
  operatingHours: string | null;
}

export const hubView = (hub: ParkHub): ParkHubView => ({
  id: hub.id,
  code: hub.code,
  name: hub.name,
  branch: hub.branch,
  cityId: hub.cityId,
  addressLine: hub.addressLine,
  landmark: hub.landmark,
  operatingHours: hub.operatingHours,
});

export interface CreateParcelResult {
  parcelId: string;
  status: ParkParcel['status'];
  /** The seller's own PIN, returned once, for the screen that asks them to carry the parcel over. */
  dropoffPin: string;
  /** Where the seller takes it: the origin hub, or the collection hub when there is only one. */
  dropoffHub: ParkHubView;
  /** Where the buyer collects it. The same hub as above on a one-hub parcel. */
  collectionHub: ParkHubView;
  /** True when the trade was already routed through Park and this call changed nothing. */
  replayed: boolean;
}

/**
 * One hub, checked against the city it has to be in and against coverage, with no cache.
 *
 * Order matters: unknown before wrong-city before not-covered. A hub id the seller cannot have seen
 * is a validation problem; a real hub in the wrong city is a different mistake; and a real hub in the
 * right city that cannot serve it today is the §7.8 refusal the ship step has its own copy for.
 */
async function requireHub(tx: Tx, hubId: string, cityId: string, side: HubSide): Promise<ParkHub> {
  const found = await hubForParcel(tx, hubId);
  if (!found) throw unknownHub(side);
  if (found.hub.cityId !== cityId) throw wrongCity(side);
  if (!found.covered) {
    throw notAvailableInCity(
      `${found.hub.name} cannot take parcels right now. Choose another hub, or ship another way.`,
    );
  }
  return found.hub;
}

/**
 * Creates the Park parcel for a trade and issues both PINs, in the caller's transaction.
 *
 * The caller (the trades ship step) has already checked that the caller is the seller and that
 * dispatch is open; what is checked HERE is everything about Park, re-read rather than trusted from
 * the screen the seller was looking at: the hubs exist, each is in the city it has to be in, and each
 * still covers that city. A hub that closed while the seller was typing refuses here, which is the
 * whole reason the check is repeated inside the transaction.
 *
 * `park_parcels_trade_unique` is what makes "one parcel per trade" true under two concurrent ship
 * calls, not the read below — that only gives the good answer to an honest retry.
 */
export async function createParcel(
  tx: Tx,
  deps: PinDeps,
  input: CreateParcelInput,
): Promise<CreateParcelResult> {
  const [existing] = await tx
    .select()
    .from(parkParcels)
    .where(eq(parkParcels.tradeId, input.tradeId))
    .for('update');

  if (existing) {
    // A retry of the same choice answers the same way, PIN included: the seller may have lost the
    // response on the way to the hub. A DIFFERENT choice is refused — the parcel is already routed,
    // and re-pointing it would strand whatever is already in custody.
    if (existing.destinationHubId !== input.destinationHubId || existing.originHubId !== input.originHubId) {
      throw new ApiError(
        409,
        'CONFLICT',
        'This trade is already going through Park',
        'It already has a parcel with its own hubs and PINs. Open the trade to see them.',
      );
    }
    const pin = await revealPin(tx, deps, { parcelId: existing.id, leg: 'DROPOFF' });
    if (pin === undefined) {
      throw new ApiError(
        409,
        'CONFLICT',
        'This parcel has no drop-off PIN',
        'Contact Komtru: the parcel exists but its drop-off PIN is gone.',
      );
    }
    const hubs = await hubsOf(tx, existing);
    return {
      parcelId: existing.id,
      status: existing.status,
      dropoffPin: pin,
      dropoffHub: hubs.dropoff,
      collectionHub: hubs.collection,
      replayed: true,
    };
  }

  const destination = await requireHub(tx, input.destinationHubId, input.deliveryCityId, 'destinationHubId');
  const origin =
    input.originHubId === null || input.originHubId === input.destinationHubId
      ? null
      : await requireHub(tx, input.originHubId, input.shipsFromCityId, 'originHubId');

  const [parcel] = await tx
    .insert(parkParcels)
    .values({
      tradeId: input.tradeId,
      destinationHubId: destination.id,
      originHubId: origin?.id ?? null,
      status: 'AWAITING_SOURCE_DROPOFF',
      ...(input.waybill ? { waybill: input.waybill } : {}),
      ...(input.transitCarrier ? { transitCarrier: input.transitCarrier } : {}),
      ...(input.driverPhone ? { driverPhone: input.driverPhone } : {}),
      ...(input.vehiclePlate ? { vehiclePlate: input.vehiclePlate } : {}),
    })
    .returning();
  if (!parcel) throw new Error('park: a parcel insert returned no row');

  // Both legs now, not one each at its own step: the buyer is told their PIN when the parcel is
  // created so it is in the trade before anything moves, and a PIN issued later would have to find
  // them at the counter.
  const dropoff = await issuePin(tx, deps, { parcelId: parcel.id, leg: 'DROPOFF' });
  await issuePin(tx, deps, { parcelId: parcel.id, leg: 'PICKUP' });

  return {
    parcelId: parcel.id,
    status: parcel.status,
    dropoffPin: dropoff.pin,
    dropoffHub: hubView(origin ?? destination),
    collectionHub: hubView(destination),
    replayed: false,
  };
}

/** The two hubs of a parcel, which are the same row when there is only one. */
async function hubsOf(
  tx: Pick<Tx, 'select'>,
  parcel: ParkParcel,
): Promise<{ dropoff: ParkHubView; collection: ParkHubView }> {
  const ids = [...new Set([parcel.originHubId ?? parcel.destinationHubId, parcel.destinationHubId])];
  const rows = await tx.select().from(parkHubs).where(inArray(parkHubs.id, ids));
  const byId = new Map(rows.map((hub) => [hub.id, hubView(hub)]));
  const collection = byId.get(parcel.destinationHubId);
  const dropoff = byId.get(parcel.originHubId ?? parcel.destinationHubId);
  if (!collection || !dropoff) throw new Error('park: a parcel points at a hub that is not there');
  return { dropoff, collection };
}

export interface HandoverView {
  parcelId: string;
  tradeId: string;
  status: ParkParcel['status'];
  /** One hub on a one-hub parcel; the seller's and the buyer's ends otherwise. */
  dropoffHub: ParkHubView;
  collectionHub: ParkHubView;
  sameHub: boolean;
  waybill: string | null;
  /** The caller's own four digits, and nothing about the other leg. */
  leg: PinLeg;
  pin: string | null;
  pinLocked: boolean;
  attemptsRemaining: number;
  pinVerified: boolean;
  /** Display only (C23, T-094): cash to the agent at pickup, never through Komtru. */
  cashHandlingFee: CashHandlingFeeView;
}

/**
 * The parcel as one party sees it (AB1 for the seller, AB2 for the buyer).
 *
 * **The leg is the caller's, decided by the caller's role, and only one leg is ever read.** The
 * seller cannot ask for `PICKUP` because the request carries no leg at all — the trades service that
 * calls this resolves the role first (`revealPin` itself cannot tell who is asking, by design), and
 * a party who has somehow been given the wrong leg still only learns their own.
 */
export async function handoverForLeg(
  tx: Pick<Tx, 'select'>,
  deps: PinDeps,
  input: { tradeId: string; leg: PinLeg },
): Promise<HandoverView | undefined> {
  const [parcel] = await tx.select().from(parkParcels).where(eq(parkParcels.tradeId, input.tradeId)).limit(1);
  if (!parcel) return undefined;

  const hubs = await hubsOf(tx, parcel);
  const facts = await livePinFacts(tx, { parcelId: parcel.id, leg: input.leg });
  // A PIN is shown only while it is still good for something. A locked one has nothing to do until
  // TrustOps clears the case, and a VERIFIED one is spent — the handover it opened has happened, and
  // the screen that hides it is not the thing that should be deciding that. The four digits stay
  // readable in `pin_enc` for an investigation; they just stop being handed to a party's screen.
  const spent = facts === undefined || facts.lockedAt !== null || facts.verifiedAt !== null;
  const pin = spent ? null : ((await revealPin(tx, deps, { parcelId: parcel.id, leg: input.leg })) ?? null);

  return {
    parcelId: parcel.id,
    tradeId: parcel.tradeId,
    status: parcel.status,
    dropoffHub: hubs.dropoff,
    collectionHub: hubs.collection,
    sameHub: isSameHub(parcel),
    waybill: parcel.waybill,
    leg: input.leg,
    pin,
    pinLocked: facts?.lockedAt !== undefined && facts.lockedAt !== null,
    attemptsRemaining: facts ? Math.max(0, facts.maxAttempts - facts.attemptsCount) : 0,
    pinVerified: facts?.verifiedAt !== undefined && facts.verifiedAt !== null,
    cashHandlingFee: cashHandlingFeeView(),
  };
}

/**
 * The parcel a trade already has, if any — the ship step's "is there anything here yet?".
 *
 * Deliberately not `handoverForLeg`: that decrypts a PIN, and the two callers (the X1 guard before
 * anything is created, and the self-arranged branch refusing to ship the same item twice) have no
 * business reading one.
 */
export async function parcelForTrade(
  tx: Pick<Tx, 'select'>,
  tradeId: string,
): Promise<{ parcelId: string; status: ParcelStatus; live: boolean } | undefined> {
  const [parcel] = await tx
    .select({ id: parkParcels.id, status: parkParcels.status })
    .from(parkParcels)
    .where(eq(parkParcels.tradeId, tradeId))
    .limit(1);
  if (!parcel) return undefined;
  // RELEASED is the only end of the line. EXCEPTION is live: the item is sitting at a hub under a
  // custody case, which is the strongest reason of all not to let a second shipment be arranged.
  return { parcelId: parcel.id, status: parcel.status, live: parcel.status !== 'RELEASED' };
}

// ---------------------------------------------------------------------------
// Ageing (T-093's job)
// ---------------------------------------------------------------------------

/**
 * The states in which a hub, or a lorry between two hubs, is holding somebody's item.
 *
 * `AWAITING_SOURCE_DROPOFF` is deliberately NOT one of them: the seller still has the item, Park is
 * holding nothing, and a seller who takes a week to reach the counter is not a custody incident for
 * TrustOps to work. (The trade's own dispatch clock is what chases that.)
 */
const IN_CUSTODY_STATUSES = ['AT_SOURCE_HUB', 'IN_TRANSIT', 'AT_DESTINATION_HUB'] as const;

/**
 * Every state a hub becoming unavailable affects: custody, plus a parcel still on its way to the
 * counter — that seller must not be sent to a hub that has closed, so their parcel needs redirecting
 * exactly like one already inside the network.
 */
const LIVE_STATUSES = ['AWAITING_SOURCE_DROPOFF', ...IN_CUSTODY_STATUSES] as const;

/**
 * The bucket an aged parcel falls in, for P0-04's ageing columns.
 *
 * Buckets rather than raw hours because the command centre counts them, and because the decision
 * TrustOps takes is the same anywhere inside a bucket.
 */
export const ageingBucket = (hoursHeld: number): '24h' | '48h' | '72h' | '7d' | 'over7d' =>
  hoursHeld < 24
    ? '24h'
    : hoursHeld < 48
      ? '48h'
      : hoursHeld < 72
        ? '72h'
        : hoursHeld < 168
          ? '7d'
          : 'over7d';

export interface AgeingResult {
  /** Parcels found past the threshold. */
  found: number;
  /**
   * Cases this run OPENED. A parcel already flagged in its bucket joins the case it has, so it
   * counts in `found` and not here: the second run of the hour reports `flagged: 0`, which is the
   * honest answer and the one worth alerting on.
   */
  flagged: number;
}

/**
 * Opens a `CUSTODY` case for every parcel that has sat in Park custody longer than
 * `park.custody_ageing_hours`.
 *
 * Idempotent twice over: `registerCase` is keyed on (type, subject), so a parcel already flagged
 * joins its own open case rather than opening a second, and the custody row the sweep writes is the
 * audit of when it was noticed. The job can run every hour forever and a parcel is work for TrustOps
 * once.
 *
 * `updated_at` is the clock, not `created_at`: every custody step touches it, so "held for two days"
 * means two days at its current step, which is the thing somebody has to act on. A parcel moving
 * through a long journey in one-day hops is not aged.
 */
export async function sweepAgeingParcels(
  db: Db,
  input: { ageingHours: number; now: Date },
): Promise<AgeingResult> {
  const cutoff = new Date(input.now.getTime() - input.ageingHours * 3_600_000);
  const stale = await db
    .select()
    .from(parkParcels)
    .where(and(inArray(parkParcels.status, [...IN_CUSTODY_STATUSES]), lt(parkParcels.updatedAt, cutoff)))
    .orderBy(parkParcels.updatedAt)
    .limit(200);

  let flagged = 0;
  for (const parcel of stale) {
    const hoursHeld = Math.floor((input.now.getTime() - parcel.updatedAt.getTime()) / 3_600_000);
    const bucket = ageingBucket(hoursHeld);
    // No custody event: ageing is something nobody did. Every `custody_event_kind` names an act by an
    // agent, and writing `EXCEPTION_RAISED` for the passage of time would put a hold on the
    // accountability panel (P0-05) that no one raised and the parcel is not under. The case IS the
    // record, and `registerCase` keys it so a parcel is work once per bucket rather than once an hour.
    const { opened } = await db.transaction(async (tx) =>
      openCustodyCase(tx, {
        parcelId: parcel.id,
        incidentId: `ageing-${bucket}`,
        title: 'Parcel ageing in Park custody',
        facts: {
          reason: 'AGEING',
          bucket,
          hoursHeld,
          status: parcel.status,
          tradeId: parcel.tradeId,
        },
      }),
    );
    if (opened) flagged += 1;
  }
  return { found: stale.length, flagged };
}

// ---------------------------------------------------------------------------
// A hub that stops serving, with parcels on the way to it (T-093)
// ---------------------------------------------------------------------------

/** How many of a suspended hub's parcels are read at a time. */
const REDIRECTION_BATCH = 200;

/**
 * Opens a redirection case for every live parcel headed to a hub that has just been suspended or
 * closed.
 *
 * One case per parcel and not one for the hub: each parcel has its own trade, its own buyer and its
 * own answer (redirect, return, refund), and a single hub-level case would have to be worked
 * parcel-by-parcel anyway.
 */
export async function openRedirectionCases(
  tx: Tx,
  input: { hubId: string; reason: string },
): Promise<number> {
  let affected = 0;
  let after = '00000000-0000-0000-0000-000000000000';
  // Read in batches on a keyset, never "every live parcel at this hub" in one array: a busy terminal
  // is suspended with hundreds of parcels against it, and this runs inside an event handler's
  // transaction. The statuses do not change underneath the loop (nothing else is holding this hub's
  // parcels open), so a plain `id >` walk sees each parcel exactly once.
  for (;;) {
    const batch = await tx
      .select({ id: parkParcels.id, status: parkParcels.status, tradeId: parkParcels.tradeId })
      .from(parkParcels)
      .where(
        and(
          inArray(parkParcels.status, [...LIVE_STATUSES]),
          sql`(${parkParcels.destinationHubId} = ${input.hubId} OR ${parkParcels.originHubId} = ${input.hubId})`,
          gt(parkParcels.id, after),
        ),
      )
      .orderBy(parkParcels.id)
      .limit(REDIRECTION_BATCH);
    if (batch.length === 0) return affected;

    for (const parcel of batch) {
      // As with ageing: nobody did this to the parcel, so it gets a case and not a custody event.
      await openCustodyCase(tx, {
        parcelId: parcel.id,
        incidentId: 'hub-unavailable',
        title: 'Parcel needs redirecting: its hub is unavailable',
        facts: {
          reason: 'HUB_UNAVAILABLE',
          hubId: input.hubId,
          note: input.reason,
          status: parcel.status,
          tradeId: parcel.tradeId,
        },
      });
    }
    affected += batch.length;
    after = batch[batch.length - 1]?.id ?? after;
    if (batch.length < REDIRECTION_BATCH) return affected;
  }
}
