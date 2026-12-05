// The package pipeline (T-087, m2 §5b and §6): the seller's request, and the five things a
// company's POC can do to it.
//
// Three rules hold the whole file together.
//
//  1. **The company is never the client's to name.** Every portal call takes `companyId` from the
//     principal (http/controllers.ts) and every read and write below is filtered on it, so a
//     package belonging to another company is a 404 — the same answer a package that does not exist
//     gets, because telling the two apart would turn the endpoint into an existence oracle.
//  2. **A transition is a conditional UPDATE**, `WHERE id = $1 AND status = $from`, never a SELECT
//     followed by an UPDATE. Two POCs tapping "Picked up" together do not both win: the second
//     blocks on the row lock, matches nothing, and is answered by the state machine.
//  3. **A repeat is not an error.** Asking for the status the package already holds returns the
//     package as it stands. Asking for any *other* status it cannot reach is a 409 decided by
//     `canTransitionPackage` (domain/package.ts) — never by an `if` here.
import type {
  PackageContact,
  PackageContactStep,
  PackageDisclosureLevel,
  PackageItem,
  PackagePlace,
} from '@komtru/shared-types';
import { and, asc, count, desc, eq, gte, inArray, lte, sql, type SQL } from 'drizzle-orm';
import type { Db } from '../../../db/index.js';
import { isUniqueViolation } from '../../../db/errors.js';
import { ApiError } from '../../../platform/errors.js';
import { publish, type Tx } from '../../../platform/events/publish.js';
import { cities, states } from '../../geo/index.js';
import { tradeTermsVersions, trades } from '../../trades/index.js';
import {
  addressCityId,
  contactFor,
  contactNotAvailable,
  contactStepAllowed,
  disclosureFor,
  itemFor,
  placeFor,
} from '../domain/disclosure.js';
import { LOGISTICS_AUDIT, writeLogisticsAudit, type LogisticsActor } from './audit.js';
import type { Page } from './company.service.js';
import {
  canTransitionPackage,
  invalidPackageTransition,
  isLivePackage,
  requiresTrackingNumber,
  type AdvanceTarget,
  type PackageStatus,
} from '../domain/package.js';
import {
  logisticsPackageDelivered,
  logisticsPackageRejected,
  logisticsPackageRequested,
  logisticsPackageStatusChanged,
} from '../domain/events.js';
import {
  logisticsCompanies,
  logisticsPackages,
  logisticsPackageStatusEvents,
} from '../infrastructure/postgres/schema/index.js';
import {
  beginCustody,
  clearAwaitingShipment,
  lockTradeForPackage,
  markAwaitingShipment,
  recordPackageActivity,
} from './tradeLink.js';

// ---------------------------------------------------------------------------
// Views
// ---------------------------------------------------------------------------

export interface PackageView {
  id: string;
  tradeId: string;
  tradeCode: string;
  companyId: string;
  companyName: string;
  status: PackageStatus;
  trackingNumber: string | null;
  rejectionReason: string | null;
  assignedOperatorId: string | null;
  requestedAt: string;
  acceptedAt: string | null;
  rejectedAt: string | null;
  pickedUpAt: string | null;
  packagedAt: string | null;
  shippedAt: string | null;
  deliveredAt: string | null;
  updatedAt: string;
  /** Which of the two levels this stage discloses at (domain/disclosure.ts). */
  disclosure: PackageDisclosureLevel;
  pickup: PackagePlace;
  delivery: PackagePlace;
  item: PackageItem;
}

export interface PackageEventView {
  id: string;
  fromStatus: PackageStatus | null;
  toStatus: PackageStatus;
  actorUserId: string | null;
  note: string | null;
  createdAt: string;
}

export interface PackageDetailView extends PackageView {
  history: PackageEventView[];
}

const iso = (value: Date | null): string | null => (value ? value.toISOString() : null);

/**
 * The columns a package is shown by, joined to its company, its trade's code and the **accepted**
 * terms version — which is where the two address snapshots and the item spec live (design §7.8).
 *
 * The raw snapshots never leave this file: every path that produces a `PackageView` goes through
 * `toPackageView`, which projects them through `domain/disclosure.ts` at the level the stage
 * allows. The accepted version rather than the current one is deliberate: a package exists only
 * for a funded trade, and the agreed terms are the only addresses either party signed up to.
 */
const packageColumns = {
  id: logisticsPackages.id,
  tradeId: logisticsPackages.tradeId,
  companyId: logisticsPackages.companyId,
  companyName: logisticsCompanies.name,
  tradeCode: trades.tradeCode,
  status: logisticsPackages.status,
  trackingNumber: logisticsPackages.trackingNumber,
  rejectionReason: logisticsPackages.rejectionReason,
  assignedOperatorId: logisticsPackages.assignedOperatorId,
  requestedAt: logisticsPackages.requestedAt,
  acceptedAt: logisticsPackages.acceptedAt,
  rejectedAt: logisticsPackages.rejectedAt,
  pickedUpAt: logisticsPackages.pickedUpAt,
  packagedAt: logisticsPackages.packagedAt,
  shippedAt: logisticsPackages.shippedAt,
  deliveredAt: logisticsPackages.deliveredAt,
  updatedAt: logisticsPackages.updatedAt,
  shipsFromAddress: tradeTermsVersions.shipsFromAddress,
  deliveryAddress: tradeTermsVersions.deliveryAddress,
  itemSpec: tradeTermsVersions.itemSpec,
};

/** `tradeCode` is nullable because the join across the schema boundary is a left join. */
type PackageRow = Awaited<ReturnType<ReturnType<typeof selectPackages>['execute']>>[number];

/** A city id to the names a courier reads. Resolved in one query per read, never per row. */
export type CityNames = Map<string, { city: string; state: string }>;

const namesFor = (snapshot: unknown, resolved: CityNames): { city: string | null; state: string | null } => {
  const id = addressCityId(snapshot);
  const found = id === null ? undefined : resolved.get(id);
  return { city: found?.city ?? null, state: found?.state ?? null };
};

/**
 * Cities by id, with their state, for the snapshots in this page of packages.
 *
 * A deactivated city still resolves (geo never deletes one), and an id the catalog has never heard
 * of resolves to nulls rather than to a failure: a package is a real parcel somebody has to move,
 * and a missing catalog row is no reason to make it unreadable.
 */
async function resolveCities(tx: Pick<Tx, 'select'>, rows: PackageRow[]): Promise<CityNames> {
  const ids = [
    ...new Set(
      rows
        .flatMap((row) => [addressCityId(row.shipsFromAddress), addressCityId(row.deliveryAddress)])
        .filter((id): id is string => id !== null),
    ),
  ];
  if (ids.length === 0) return new Map();
  const found = await tx
    .select({ id: cities.id, city: cities.name, state: states.name })
    .from(cities)
    .innerJoin(states, eq(states.id, cities.stateId))
    .where(inArray(cities.id, ids));
  return new Map(found.map((row) => [row.id, { city: row.city, state: row.state }]));
}

const toPackageView = (row: PackageRow, resolved: CityNames): PackageView => {
  const level = disclosureFor(row.status);
  return {
    disclosure: level,
    pickup: placeFor(row.shipsFromAddress, level, namesFor(row.shipsFromAddress, resolved)),
    delivery: placeFor(row.deliveryAddress, level, namesFor(row.deliveryAddress, resolved)),
    item: itemFor(row.itemSpec, level),
    id: row.id,
    tradeId: row.tradeId,
    // A package whose trade vanished cannot happen (the trade is never hard-deleted), but the join
    // is a left join across a schema boundary, so the type admits null and the view says so.
    tradeCode: row.tradeCode ?? 'unknown',
    companyId: row.companyId,
    companyName: row.companyName,
    status: row.status,
    trackingNumber: row.trackingNumber,
    rejectionReason: row.rejectionReason,
    assignedOperatorId: row.assignedOperatorId,
    requestedAt: row.requestedAt.toISOString(),
    acceptedAt: iso(row.acceptedAt),
    rejectedAt: iso(row.rejectedAt),
    pickedUpAt: iso(row.pickedUpAt),
    packagedAt: iso(row.packagedAt),
    shippedAt: iso(row.shippedAt),
    deliveredAt: iso(row.deliveredAt),
    updatedAt: row.updatedAt.toISOString(),
  };
};

const selectPackages = (tx: Pick<Tx, 'select'>) =>
  tx
    .select(packageColumns)
    .from(logisticsPackages)
    .innerJoin(logisticsCompanies, eq(logisticsCompanies.id, logisticsPackages.companyId))
    .leftJoin(trades, eq(trades.id, logisticsPackages.tradeId))
    .leftJoin(tradeTermsVersions, eq(tradeTermsVersions.id, trades.acceptedTermsVersionId));

const packageNotFound = (): ApiError =>
  new ApiError(404, 'NOT_FOUND', 'Package not found', 'This package is not one of your company’s.');

/** One package of the caller's own company, or the 404 a stranger's package also gets. */
export async function readPackage(
  tx: Pick<Tx, 'select'>,
  input: { companyId?: string; packageId: string },
): Promise<PackageView> {
  const [row] = await selectPackages(tx).where(
    and(
      eq(logisticsPackages.id, input.packageId),
      input.companyId === undefined ? undefined : eq(logisticsPackages.companyId, input.companyId),
    ),
  );
  if (!row) throw packageNotFound();
  return toPackageView(row, await resolveCities(tx, [row]));
}

export async function readPackageHistory(
  tx: Pick<Tx, 'select'>,
  packageId: string,
): Promise<PackageEventView[]> {
  const rows = await tx
    .select({
      id: logisticsPackageStatusEvents.id,
      fromStatus: logisticsPackageStatusEvents.fromStatus,
      toStatus: logisticsPackageStatusEvents.toStatus,
      actorUserId: logisticsPackageStatusEvents.actorUserId,
      note: logisticsPackageStatusEvents.note,
      createdAt: logisticsPackageStatusEvents.createdAt,
    })
    .from(logisticsPackageStatusEvents)
    .where(eq(logisticsPackageStatusEvents.packageId, packageId))
    .orderBy(asc(logisticsPackageStatusEvents.createdAt), asc(logisticsPackageStatusEvents.id));
  return rows.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() }));
}

export async function readPackageDetail(
  tx: Pick<Tx, 'select'>,
  input: { companyId?: string; packageId: string },
): Promise<PackageDetailView> {
  const view = await readPackage(tx, input);
  return { ...view, history: await readPackageHistory(tx, view.id) };
}

export interface PackageFilter {
  /** Always set for a portal read; absent only for the staff cross-company list (m2 §5a). */
  companyId?: string;
  statuses?: readonly PackageStatus[];
  requestedFrom?: Date;
  requestedTo?: Date;
  page: number;
  limit: number;
}

const filterWhere = (filter: PackageFilter): SQL | undefined =>
  and(
    filter.companyId === undefined ? undefined : eq(logisticsPackages.companyId, filter.companyId),
    filter.statuses && filter.statuses.length > 0
      ? inArray(logisticsPackages.status, [...filter.statuses])
      : undefined,
    filter.requestedFrom === undefined ? undefined : gte(logisticsPackages.requestedAt, filter.requestedFrom),
    filter.requestedTo === undefined ? undefined : lte(logisticsPackages.requestedAt, filter.requestedTo),
  );

/**
 * A page of packages, newest request first. Live ones are pinned above the finished ones, so a
 * company opening the portal sees what is waiting for it rather than last month's deliveries.
 */
export async function listPackages(
  db: Pick<Db, 'select'>,
  filter: PackageFilter,
): Promise<Page<PackageView>> {
  const where = filterWhere(filter);
  const rows = await selectPackages(db)
    .where(where)
    .orderBy(
      sql`CASE ${logisticsPackages.status} WHEN 'REQUESTED' THEN 0 WHEN 'DELIVERED' THEN 2 WHEN 'REJECTED' THEN 2 ELSE 1 END`,
      desc(logisticsPackages.requestedAt),
      desc(logisticsPackages.id),
    )
    .limit(filter.limit)
    .offset((filter.page - 1) * filter.limit);
  const total = (await db.select({ n: count() }).from(logisticsPackages).where(where))[0]?.n ?? 0;
  const resolved = await resolveCities(db, rows);
  return {
    items: rows.map((row) => toPackageView(row, resolved)),
    page: filter.page,
    limit: filter.limit,
    total,
  };
}

// ---------------------------------------------------------------------------
// The seller's request (m2 §5c, called through the trades module's ship step)
// ---------------------------------------------------------------------------

export interface PackageRequested {
  packageId: string;
  status: PackageStatus;
  companyId: string;
  companyName: string;
  /** True when this trade already had this company's package: the retry returns it untouched. */
  replayed: boolean;
}

const companyUnavailable = (detail: string, reason: string): ApiError =>
  new ApiError(409, 'CONFLICT', 'That company cannot take this shipment', detail, undefined, { reason });

/**
 * The seller picked a company at the ship step: a `REQUESTED` package appears and the trade waits
 * at `AWAITING_SHIPMENT`.
 *
 * Everything about the company is re-checked here, inside the caller's transaction and with no
 * cache: the screen's own `ship-options` answer is advisory and may be minutes old. Park is refused
 * outright — it is the default company and has its own branch (`POST /trades/:id/ship/park`), with
 * hubs and handover PINs a package row knows nothing about.
 *
 * Replay-safe: a trade may hold at most one non-`REJECTED` package
 * (`logistics_packages_trade_live_uidx`, T-085), so a retry finds the row and returns it rather
 * than creating a second one, and a *different* company while one request is live is a 409 rather
 * than a unique-violation 500.
 */
export async function requestPackage(
  tx: Tx,
  input: { tradeId: string; companyId: string; requestedByUserId: string },
): Promise<PackageRequested> {
  const [company] = await tx
    .select({
      id: logisticsCompanies.id,
      name: logisticsCompanies.name,
      status: logisticsCompanies.status,
      isDefault: logisticsCompanies.isDefault,
    })
    .from(logisticsCompanies)
    .where(eq(logisticsCompanies.id, input.companyId));
  if (!company) {
    throw new ApiError(404, 'NOT_FOUND', 'Company not found', 'Pick a company from the list and try again.');
  }
  if (company.isDefault) {
    throw companyUnavailable(
      'Park Hub Transit is its own way of shipping. Choose Park on the ship step instead.',
      'PARK_IS_NOT_A_COMPANY',
    );
  }
  if (company.status !== 'ENABLED') {
    throw companyUnavailable(
      `${company.name} is not taking shipments right now. Choose another company, or arrange your own shipping.`,
      'COMPANY_DISABLED',
    );
  }

  const [existing] = await tx
    .select({
      id: logisticsPackages.id,
      companyId: logisticsPackages.companyId,
      status: logisticsPackages.status,
    })
    .from(logisticsPackages)
    .where(and(eq(logisticsPackages.tradeId, input.tradeId), sql`${logisticsPackages.status} <> 'REJECTED'`))
    .for('update');
  if (existing) {
    if (existing.companyId !== input.companyId) {
      throw companyUnavailable(
        'This trade already has a shipment request with another company. Wait for them to answer it, or ask them to decline.',
        'PACKAGE_ALREADY_REQUESTED',
      );
    }
    return {
      packageId: existing.id,
      status: existing.status,
      companyId: company.id,
      companyName: company.name,
      replayed: true,
    };
  }

  const [row] = await tx
    .insert(logisticsPackages)
    .values({
      tradeId: input.tradeId,
      companyId: company.id,
      requestedByUserId: input.requestedByUserId,
      status: 'REQUESTED',
    })
    .returning({ id: logisticsPackages.id })
    .catch((error: unknown) => {
      // The read above gives the good error; this is what two simultaneous requests hit.
      if (isUniqueViolation(error, 'logistics_packages_trade_live_uidx')) {
        throw companyUnavailable(
          'This trade already has a shipment request. Refresh to see where it stands.',
          'PACKAGE_ALREADY_REQUESTED',
        );
      }
      throw error;
    });
  if (!row) throw new Error('logistics: the package insert returned no row');

  await tx.insert(logisticsPackageStatusEvents).values({
    packageId: row.id,
    fromStatus: null,
    toStatus: 'REQUESTED',
    actorUserId: input.requestedByUserId,
    note: 'Requested by the seller at the ship step',
  });
  await markAwaitingShipment(tx, input.tradeId);
  await recordPackageActivity(tx, {
    tradeId: input.tradeId,
    summary: `Shipment requested from ${company.name}`,
    event: 'COMPANY_REQUESTED',
    actorUserId: input.requestedByUserId,
    metadata: { packageId: row.id, companyId: company.id },
  });
  await publish(tx, logisticsPackageRequested, {
    payload: {
      packageId: row.id,
      companyId: company.id,
      tradeId: input.tradeId,
      companyName: company.name,
      requestedByUserId: input.requestedByUserId,
    },
    aggregateType: 'logistics.package',
    aggregateId: row.id,
    actor: { type: 'CONSUMER', id: input.requestedByUserId },
  });

  return {
    packageId: row.id,
    status: 'REQUESTED',
    companyId: company.id,
    companyName: company.name,
    replayed: false,
  };
}

/** Does this trade already hold a live package, and with whom? The ship step asks before it offers. */
export async function livePackageForTrade(
  tx: Pick<Tx, 'select'>,
  tradeId: string,
): Promise<{ packageId: string; companyId: string; status: PackageStatus } | undefined> {
  const [row] = await tx
    .select({
      packageId: logisticsPackages.id,
      companyId: logisticsPackages.companyId,
      status: logisticsPackages.status,
    })
    .from(logisticsPackages)
    .where(and(eq(logisticsPackages.tradeId, tradeId), sql`${logisticsPackages.status} <> 'REJECTED'`))
    .limit(1);
  return row;
}

// ---------------------------------------------------------------------------
// The portal's five actions (m2 §5b)
// ---------------------------------------------------------------------------

export interface PortalActor {
  companyId: string;
  userId: string;
}

interface LockedPackage {
  id: string;
  tradeId: string;
  companyId: string;
  status: PackageStatus;
  assignedOperatorId: string | null;
}

/**
 * The package, locked, and only ever the caller's company's.
 *
 * The company filter is in the WHERE rather than in an `if` afterwards, so there is no shape of
 * this function that reads another company's row at all — a cross-company id and an invented one
 * get the identical 404.
 */
async function lockPackage(tx: Tx, actor: PortalActor, packageId: string): Promise<LockedPackage> {
  const [row] = await tx
    .select({
      id: logisticsPackages.id,
      tradeId: logisticsPackages.tradeId,
      companyId: logisticsPackages.companyId,
      status: logisticsPackages.status,
      assignedOperatorId: logisticsPackages.assignedOperatorId,
    })
    .from(logisticsPackages)
    .where(and(eq(logisticsPackages.id, packageId), eq(logisticsPackages.companyId, actor.companyId)))
    .for('update');
  if (!row) throw packageNotFound();
  return row;
}

const TIMESTAMP_COLUMN = {
  ACCEPTED: 'acceptedAt',
  REJECTED: 'rejectedAt',
  PICKED_UP: 'pickedUpAt',
  PACKAGED: 'packagedAt',
  SHIPPED: 'shippedAt',
  DELIVERED: 'deliveredAt',
} as const satisfies Partial<Record<PackageStatus, string>>;

/**
 * The one way a package's status moves: a conditional UPDATE guarded on the status it is leaving,
 * its stage timestamp, an append-only history row and the status-changed event, in one statement
 * and one transaction.
 *
 * Returns `null` when nothing matched, which means another request moved the row between the lock
 * and the write. That cannot happen while the row lock is held, so it is a bug report rather than a
 * user-facing 409 — but it is checked, because silently reporting success for a write that did not
 * happen is how a package ends up SHIPPED in a portal and REQUESTED in the database.
 */
async function movePackage(
  tx: Tx,
  input: {
    locked: LockedPackage;
    to: PackageStatus;
    actorUserId: string;
    note?: string;
    set?: Partial<typeof logisticsPackages.$inferInsert>;
  },
): Promise<void> {
  const { locked, to } = input;
  const column = TIMESTAMP_COLUMN[to as keyof typeof TIMESTAMP_COLUMN];
  const moved = await tx
    .update(logisticsPackages)
    .set({
      ...input.set,
      status: to,
      [column]: sql`now()`,
      updatedAt: sql`now()`,
    })
    .where(and(eq(logisticsPackages.id, locked.id), eq(logisticsPackages.status, locked.status)))
    .returning({ id: logisticsPackages.id });
  if (moved.length === 0) {
    throw new Error(`logistics: package ${locked.id} moved under its own row lock`);
  }

  await tx.insert(logisticsPackageStatusEvents).values({
    packageId: locked.id,
    fromStatus: locked.status,
    toStatus: to,
    actorUserId: input.actorUserId,
    note: input.note ?? null,
  });
  await publish(tx, logisticsPackageStatusChanged, {
    payload: {
      packageId: locked.id,
      companyId: locked.companyId,
      tradeId: locked.tradeId,
      from: locked.status,
      to,
      actorUserId: input.actorUserId,
    },
    aggregateType: 'logistics.package',
    aggregateId: locked.id,
    actor: { type: 'LOGISTICS', id: input.actorUserId },
  });
}

/** The 409 for every jump the pipeline does not allow, and `null` for a repeat of where we are. */
function guard(locked: LockedPackage, to: PackageStatus): 'REPLAY' | 'MOVE' {
  if (locked.status === to) return 'REPLAY';
  if (!canTransitionPackage(locked.status, to)) throw invalidPackageTransition(locked.status, to);
  return 'MOVE';
}

/** m2 §5b: accept a `REQUESTED` package, taking it on as the caller's own work. */
export async function acceptPackage(
  tx: Tx,
  actor: PortalActor,
  packageId: string,
): Promise<PackageDetailView> {
  const locked = await lockPackage(tx, actor, packageId);
  if (guard(locked, 'ACCEPTED') === 'MOVE') {
    const trade = await lockTradeForPackage(tx, locked.tradeId);
    await movePackage(tx, {
      locked,
      to: 'ACCEPTED',
      actorUserId: actor.userId,
      // "if not already set" (m2 §5b): a reassignment is the team's business, not an accept's.
      set: { assignedOperatorId: locked.assignedOperatorId ?? actor.userId },
    });
    if (trade) {
      await markAwaitingShipment(tx, locked.tradeId);
      await recordPackageActivity(tx, {
        tradeId: locked.tradeId,
        summary: 'The logistics company accepted the shipment request',
        event: 'COMPANY_ACCEPTED',
        actorUserId: actor.userId,
        metadata: { packageId: locked.id, companyId: locked.companyId },
      });
    }
  }
  return readPackageDetail(tx, { companyId: actor.companyId, packageId });
}

/**
 * m2 §5b and §6: decline the request, with a reason the seller will read.
 *
 * The rejection is terminal for this package and the seller goes back to the ship step with every
 * choice still open, including self-arranged shipping, which m2 §10 keeps permanently. Three things
 * commit together with the status: the trade's substate cleared, the line in `trade_activity`, and
 * the event notify turns into the seller's message.
 */
export async function rejectPackage(
  tx: Tx,
  actor: PortalActor,
  input: { packageId: string; reason: string },
): Promise<PackageDetailView> {
  const locked = await lockPackage(tx, actor, input.packageId);
  if (guard(locked, 'REJECTED') === 'MOVE') {
    const trade = await lockTradeForPackage(tx, locked.tradeId);
    const [company] = await tx
      .select({ name: logisticsCompanies.name })
      .from(logisticsCompanies)
      .where(eq(logisticsCompanies.id, locked.companyId));
    await movePackage(tx, {
      locked,
      to: 'REJECTED',
      actorUserId: actor.userId,
      note: input.reason,
      set: { rejectionReason: input.reason },
    });
    if (trade) {
      await clearAwaitingShipment(tx, locked.tradeId);
      await recordPackageActivity(tx, {
        tradeId: locked.tradeId,
        summary: `${company?.name ?? 'The logistics company'} declined the shipment request: ${input.reason}`,
        event: 'COMPANY_REJECTED',
        actorUserId: actor.userId,
        metadata: { packageId: locked.id, companyId: locked.companyId, reason: input.reason },
      });
      if (trade.sellerUserId) {
        await publish(tx, logisticsPackageRejected, {
          payload: {
            packageId: locked.id,
            companyId: locked.companyId,
            tradeId: locked.tradeId,
            companyName: company?.name ?? 'The logistics company',
            sellerUserId: trade.sellerUserId,
            tradeCode: trade.tradeCode,
            reason: input.reason,
          },
          aggregateType: 'logistics.package',
          aggregateId: locked.id,
          actor: { type: 'LOGISTICS', id: actor.userId },
        });
      }
    }
  }
  return readPackageDetail(tx, { companyId: actor.companyId, packageId: input.packageId });
}

const trackingRequired = (): ApiError =>
  new ApiError(
    422,
    'VALIDATION_FAILED',
    'Add the tracking number',
    'A package cannot be marked shipped without the tracking number the buyer will follow it by.',
    [{ path: 'trackingNumber', message: 'Enter the tracking number' }],
  );

/**
 * m2 §5b: `ACCEPTED -> PICKED_UP -> PACKAGED -> SHIPPED`, one stage at a time and never a skip.
 *
 * The target is named by the caller rather than inferred, so a client that has drifted out of date
 * is told so (409) instead of silently advancing a package the person was not looking at. At
 * `SHIPPED` the tracking number is mandatory and the trade begins custody in the same transaction.
 */
export async function advancePackage(
  tx: Tx,
  actor: PortalActor,
  input: { packageId: string; to: AdvanceTarget; trackingNumber?: string },
): Promise<PackageDetailView> {
  const locked = await lockPackage(tx, actor, input.packageId);
  if (guard(locked, input.to) === 'MOVE') {
    const tracking = input.trackingNumber?.trim();
    if (requiresTrackingNumber(input.to) && (tracking === undefined || tracking === '')) {
      throw trackingRequired();
    }
    const trade = await lockTradeForPackage(tx, locked.tradeId);
    await movePackage(tx, {
      locked,
      to: input.to,
      actorUserId: actor.userId,
      ...(tracking === undefined ? {} : { set: { trackingNumber: tracking } }),
    });
    if (input.to === 'SHIPPED' && trade) {
      await recordPackageActivity(tx, {
        tradeId: locked.tradeId,
        summary: `Shipped by the logistics company, tracking ${tracking ?? ''}`.trim(),
        event: 'SHIPPED',
        actorUserId: actor.userId,
        metadata: { packageId: locked.id, companyId: locked.companyId, trackingNumber: tracking },
      });
      await beginCustody(tx, {
        trade,
        packageId: locked.id,
        companyId: locked.companyId,
        actorUserId: actor.userId,
      });
    }
  }
  return readPackageDetail(tx, { companyId: actor.companyId, packageId: input.packageId });
}

/**
 * m2 §5b: the buyer has it.
 *
 * All this does to the trade is **publish** `logistics.package.delivered`, in design §7.5's shared
 * delivery-signal shape with `source: 'PARTNER_PORTAL'`. Whether that starts the inspection clock
 * is M7 §6's judgement, made by the trades module's one delivery-signal consumer, which the
 * module's own subscriber hands it (module.ts). Nothing here decides anything about the trade.
 */
export async function deliverPackage(
  tx: Tx,
  actor: PortalActor,
  packageId: string,
  now: Date,
): Promise<PackageDetailView> {
  const locked = await lockPackage(tx, actor, packageId);
  if (guard(locked, 'DELIVERED') === 'MOVE') {
    await movePackage(tx, { locked, to: 'DELIVERED', actorUserId: actor.userId });
    await publish(tx, logisticsPackageDelivered, {
      payload: {
        tradeId: locked.tradeId,
        source: 'PARTNER_PORTAL',
        occurredAt: now.toISOString(),
        actorUserId: actor.userId,
        reference: { kind: 'LOGISTICS_PACKAGE', id: locked.id },
        packageId: locked.id,
        companyId: locked.companyId,
      },
      aggregateType: 'logistics.package',
      aggregateId: locked.id,
      actor: { type: 'LOGISTICS', id: actor.userId },
    });
  }
  return readPackageDetail(tx, { companyId: actor.companyId, packageId });
}

// ---------------------------------------------------------------------------
// The two moments a phone number exists for (owner decision, 2026-12-05)
// ---------------------------------------------------------------------------

/**
 * The number for the step the courier is on, and **only** while they are on it.
 *
 * Its own endpoint rather than a field, because "revealed at the pickup and the delivery step, not
 * on the board" cannot be said by a payload that carries the number at rest: a list read, a cached
 * response or a screenshot of the detail would all carry it anyway. So a number is an action — one
 * step, one person, one request — which also makes it the one thing in this module that leaves an
 * audit row for a *read*.
 *
 * Everything else is the same rule the rest of the file runs on: the company comes from the
 * principal, the package is locked under the company filter (so another company's is the 404 a
 * nonexistent one gets), and the stage is decided by `domain/disclosure.ts` rather than by an `if`.
 */
export async function revealPackageContact(
  tx: Tx,
  actor: PortalActor,
  input: { packageId: string; step: PackageContactStep; audit: LogisticsActor },
): Promise<PackageContact> {
  const locked = await lockPackage(tx, actor, input.packageId);
  if (!contactStepAllowed(locked.status, input.step)) {
    throw contactNotAvailable(locked.status, input.step);
  }

  const [terms] = await tx
    .select({
      shipsFromAddress: tradeTermsVersions.shipsFromAddress,
      deliveryAddress: tradeTermsVersions.deliveryAddress,
    })
    .from(trades)
    .innerJoin(tradeTermsVersions, eq(tradeTermsVersions.id, trades.acceptedTermsVersionId))
    .where(eq(trades.id, locked.tradeId));

  // The pickup is the seller's ships-from address; the delivery is the buyer's. One end only: a
  // courier collecting a parcel has no business with the person at the other end of the journey.
  const snapshot = input.step === 'PICKUP' ? terms?.shipsFromAddress : terms?.deliveryAddress;
  const contact = contactFor(snapshot, input.step);

  // The number itself is never written to the log — only that it was shown, to whom, and when.
  await writeLogisticsAudit(tx, input.audit, LOGISTICS_AUDIT.CONTACT_REVEALED, {
    companyId: locked.companyId,
    metadata: {
      packageId: locked.id,
      tradeId: locked.tradeId,
      step: input.step,
      stage: locked.status,
      hadNumber: contact.phone !== null,
    },
  });
  return contact;
}

export { isLivePackage };
