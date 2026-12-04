// Custody operations (T-092): what a Park Agent actually does at a terminal — log an arrival,
// inspect, dispatch onward, and release to the buyer.
//
// Two rules shape every function here.
//
//  1. **Authorisation is server-side and per hub** (design §7.3). A request names a PARCEL. The
//     server loads it, works out which hub the parcel's current step belongs to, and then looks for
//     an ACTIVE assignment of the CALLER at that hub carrying the flag the action needs. The hub is
//     never read from the body, and membership is re-resolved on every request, so a removed agent
//     is refused on their very next call.
//  2. **A parcel moves only when `canTransition` says so.** There is no `if (status === ...)` branch
//     deciding a move anywhere in this file or in the controller; an invalid jump is a 409 that the
//     state machine decided.
//
// Money appears nowhere: no price, fee or payout is read, written or returned (C23).
import { and, desc, eq, inArray, or, sql } from 'drizzle-orm';
import type { Db } from '../../../db/index.js';
import { ApiError } from '../../../platform/errors.js';
import { publish, type Tx } from '../../../platform/events/publish.js';
import { PARK_COMPANY_ID, logisticsCompanyMembers } from '../../logistics/index.js';
import {
  FLAGS_FOR_ACTION,
  canMove,
  canRelease,
  custodyHubId,
  intakeStep,
  sealRaisesException,
  type CustodyAction,
  type CustodyFlag,
} from '../domain/custody.js';
import { parkParcelInspected, parkParcelReceived, parkParcelReleased } from '../domain/events.js';
import type { ParcelStatus } from '../domain/parcel.js';
import type { SealState } from '../domain/seal.js';
import { parkHubAgents, type ParkHubAgent } from '../infrastructure/postgres/schema/agents.js';
import { parkHubs, type ParkHub } from '../infrastructure/postgres/schema/hubs.js';
import { parkParcels, type ParkParcel } from '../infrastructure/postgres/schema/parcels.js';
import { raiseException, type ExceptionResult } from './exception.service.js';
import type { PinBudget } from '../infrastructure/redis/pin-budget.js';
import { validatePin, type PinDeps } from './pin.service.js';
import type { ParkPorts } from './ports.js';
import { recordCustody } from './trail.js';

export interface CustodyDeps extends PinDeps {
  db: Db;
  ports: ParkPorts;
  /** The per-parcel, per-agent and per-hub Redis budgets on PIN validation. */
  pinBudget: PinBudget;
}

/** Everything a custody call needs to know about who is asking. */
export interface AgentCaller {
  userId: string;
}

// ---------------------------------------------------------------------------
// Authorisation
// ---------------------------------------------------------------------------

/**
 * One refusal for "you are not a Park agent", "you are not at that hub" and "you lack that flag".
 *
 * Deliberately one code and one message: three codes would tell a caller which hub a parcel is at
 * and which flags they would need to forge, and the honest next step is the same in all three cases
 * — ask Komtru.
 */
export const notYourHub = (detail: string): ApiError =>
  new ApiError(403, 'FORBIDDEN', 'You cannot act on this parcel', detail);

export const parcelNotFound = (): ApiError =>
  new ApiError(
    404,
    'NOT_FOUND',
    'No parcel for that reference',
    'Check the trade code or the waybill number and try again.',
  );

/** The caller's ACTIVE Park membership, re-read per request (§7.3). Null when they have none. */
async function parkMembership(tx: Pick<Tx, 'select'>, userId: string): Promise<string | null> {
  const [row] = await tx
    .select({ id: logisticsCompanyMembers.id })
    .from(logisticsCompanyMembers)
    .where(
      and(
        eq(logisticsCompanyMembers.userId, userId),
        eq(logisticsCompanyMembers.companyId, PARK_COMPANY_ID),
        eq(logisticsCompanyMembers.status, 'ACTIVE'),
      ),
    )
    .limit(1);
  return row?.id ?? null;
}

export interface Assignment {
  agent: ParkHubAgent;
  hub: ParkHub;
}

/**
 * The caller's ACTIVE assignment at this hub, with the flag the action needs, or a 403.
 *
 * The order matters: membership, then assignment, then flag, then the hub's own state. A SUSPENDED
 * or REMOVED assignment, or a membership that is no longer ACTIVE, fails the first two — which is
 * what makes "a removed agent loses access on the next request" true without anything being
 * invalidated anywhere.
 */
export async function requireAssignment(
  tx: Pick<Tx, 'select'>,
  input: { userId: string; hubId: string; action: CustodyAction },
): Promise<Assignment> {
  const memberId = await parkMembership(tx, input.userId);
  if (!memberId) throw notYourHub('This account is not an active Park agent.');

  const [row] = await tx
    .select({ agent: parkHubAgents, hub: parkHubs })
    .from(parkHubAgents)
    .innerJoin(parkHubs, eq(parkHubs.id, parkHubAgents.hubId))
    .where(
      and(
        eq(parkHubAgents.hubId, input.hubId),
        eq(parkHubAgents.userId, input.userId),
        eq(parkHubAgents.memberId, memberId),
        eq(parkHubAgents.status, 'ACTIVE'),
      ),
    )
    .limit(1);
  if (!row) throw notYourHub('You are not an active agent at the hub holding this parcel.');

  const needed: readonly CustodyFlag[] = FLAGS_FOR_ACTION[input.action];
  if (needed.length > 0 && !needed.some((flag) => row.agent[flag])) {
    throw notYourHub('Your hub permissions do not cover this action.');
  }

  if (row.hub.status !== 'ACTIVE') {
    throw notYourHub('This hub is not active, so custody actions are paused.');
  }
  // Operating state gates INTAKE only. A temporarily closed or full hub still holds parcels, and
  // they must still be inspectable and releasable — refusing those would strand the parcels.
  if (input.action === 'RECEIVE' && row.hub.operatingState !== 'OPEN') {
    throw notYourHub('This hub is not open for parcels right now.');
  }

  return row;
}

/** Every hub the caller is an ACTIVE agent at (U1's hub picker, and the parcel list's scope). */
export async function agentAssignments(
  tx: Pick<Tx, 'select'>,
  userId: string,
  page?: { limit: number; offset: number },
): Promise<Assignment[]> {
  const memberId = await parkMembership(tx, userId);
  if (!memberId) return [];
  const query = tx
    .select({ agent: parkHubAgents, hub: parkHubs })
    .from(parkHubAgents)
    .innerJoin(parkHubs, eq(parkHubs.id, parkHubAgents.hubId))
    .where(
      and(
        eq(parkHubAgents.userId, userId),
        eq(parkHubAgents.memberId, memberId),
        eq(parkHubAgents.status, 'ACTIVE'),
      ),
    )
    .orderBy(parkHubs.code);
  return page ? query.limit(page.limit).offset(page.offset) : query;
}

// ---------------------------------------------------------------------------
// Finding the parcel
// ---------------------------------------------------------------------------

const TRADE_CODE = /^KMT-[0-9]{5,8}-NG$/i;

const ambiguousWaybill = (): ApiError =>
  new ApiError(
    409,
    'CONFLICT',
    'More than one parcel has that waybill',
    'Use the trade code instead, so we log the arrival against the right parcel.',
  );

/**
 * A parcel by trade code or waybill (U2), locked for the transaction that is about to move it.
 *
 * Waybills come off a courier's own sticker and are not unique in this schema, so two matches are a
 * refusal that names the way out rather than a coin toss on somebody's parcel.
 */
export async function findParcelByReference(
  tx: Tx,
  ports: ParkPorts,
  reference: string,
): Promise<ParkParcel> {
  const trimmed = reference.trim();

  if (TRADE_CODE.test(trimmed)) {
    const tradeId = await ports.findTradeIdByCode(trimmed.toUpperCase());
    if (!tradeId) throw parcelNotFound();
    const [parcel] = await tx
      .select()
      .from(parkParcels)
      .where(eq(parkParcels.tradeId, tradeId))
      .for('update');
    if (!parcel) throw parcelNotFound();
    return parcel;
  }

  const matches = await tx
    .select()
    .from(parkParcels)
    .where(eq(parkParcels.waybill, trimmed))
    .limit(2)
    .for('update');
  if (matches.length > 1) throw ambiguousWaybill();
  const [parcel] = matches;
  if (!parcel) throw parcelNotFound();
  return parcel;
}

/** One parcel by id, locked. */
export async function lockParcel(tx: Tx, parcelId: string): Promise<ParkParcel> {
  const [parcel] = await tx.select().from(parkParcels).where(eq(parkParcels.id, parcelId)).for('update');
  if (!parcel) throw parcelNotFound();
  return parcel;
}

const invalidTransition = (from: ParcelStatus, what: string): ApiError =>
  new ApiError(
    409,
    'INVALID_TRANSITION',
    `This parcel cannot be ${what}`,
    `A parcel that is ${from} is not at that step.`,
  );

// ---------------------------------------------------------------------------
// The operations
// ---------------------------------------------------------------------------

export interface CustodyResult {
  parcel: ParkParcel;
  hubId: string;
  /** True when the call found the work already done and changed nothing (a retry without a key). */
  replayed: boolean;
}

export interface ArrivalInput {
  reference: string;
  /** The caller's `Idempotency-Key`, so a retry does not re-charge the drop-off attempt. */
  idempotencyKey?: string | undefined;
  /** Required on the source leg: the seller's drop-off PIN. Ignored on the destination leg. */
  pin?: string | undefined;
  sealState?: SealState | undefined;
  photoFileId?: string | undefined;
}

export type ArrivalResult =
  | ({ outcome: 'RECEIVED'; leg: 'SOURCE' | 'DESTINATION' } & CustodyResult)
  | { outcome: 'PIN_WRONG'; attemptsRemaining: number; locked: boolean; caseId: string | null }
  | { outcome: 'PIN_LOCKED' }
  | { outcome: 'PIN_MISSING' }
  | { outcome: 'PIN_SPENT' };

/**
 * Logs an arrival (U2), with the leg worked out from the parcel's own state and the hub from the
 * caller's assignment at it.
 *
 * On the source leg this is the drop-off: the seller's `DROPOFF` PIN is validated first, and a wrong
 * one commits the spent attempt and returns an outcome the controller turns into a 422 — the
 * transaction must COMMIT, or the attempt would be free.
 */
export async function logArrival(
  deps: CustodyDeps,
  caller: AgentCaller,
  input: ArrivalInput,
): Promise<ArrivalResult> {
  return deps.db.transaction(async (tx) => {
    const parcel = await findParcelByReference(tx, deps.ports, input.reference);
    const step = intakeStep(parcel);
    if (!step) throw invalidTransition(parcel.status, 'received');

    const { agent } = await requireAssignment(tx, {
      userId: caller.userId,
      hubId: step.hubId,
      action: 'RECEIVE',
    });
    if (!canMove(parcel, step.to)) throw invalidTransition(parcel.status, 'received');

    if (step.pinLeg) {
      if (!input.pin) {
        throw new ApiError(
          422,
          'VALIDATION_FAILED',
          'The seller’s drop-off PIN is required',
          'Ask the person dropping the parcel off for the 4-digit PIN from their trade.',
          [{ path: 'pin', message: 'required on a drop-off' }],
        );
      }
      await deps.pinBudget.charge({
        parcelId: parcel.id,
        agentUserId: caller.userId,
        hubId: step.hubId,
      });
      const result = await validatePin(tx, deps, {
        parcelId: parcel.id,
        leg: step.pinLeg,
        pin: input.pin,
        hubId: step.hubId,
        actorAgentId: agent.id,
        alreadyDone: false,
        idempotencyKey: input.idempotencyKey,
      });
      switch (result.outcome) {
        case 'WRONG':
          return {
            outcome: 'PIN_WRONG',
            attemptsRemaining: result.attemptsRemaining,
            locked: result.locked,
            caseId: result.caseId,
          };
        case 'LOCKED':
          return { outcome: 'PIN_LOCKED' };
        case 'MISSING':
          return { outcome: 'PIN_MISSING' };
        case 'SPENT':
          return { outcome: 'PIN_SPENT' };
        default:
          break;
      }
    }

    const [moved] = await tx
      .update(parkParcels)
      .set({ status: step.to, updatedAt: sql`now()` })
      .where(and(eq(parkParcels.id, parcel.id), eq(parkParcels.status, parcel.status)))
      .returning();
    if (!moved) throw invalidTransition(parcel.status, 'received');

    await recordCustody(tx, {
      parcelId: parcel.id,
      hubId: step.hubId,
      actorAgentId: agent.id,
      kind: step.kind,
      sealState: input.sealState ?? null,
      photoFileId: input.photoFileId ?? null,
      detail: { leg: step.leg },
    });

    await publish(tx, parkParcelReceived, {
      payload: {
        parcelId: parcel.id,
        tradeId: parcel.tradeId,
        hubId: step.hubId,
        leg: step.leg,
        receivedByUserId: caller.userId,
        sealState: input.sealState ?? null,
        photoFileId: input.photoFileId ?? null,
      },
      aggregateType: 'park.parcel',
      aggregateId: parcel.id,
      actor: { type: 'LOGISTICS', id: caller.userId },
    });

    return { outcome: 'RECEIVED', leg: step.leg, parcel: moved, hubId: step.hubId, replayed: false };
  });
}

export interface InspectionInput {
  parcelId: string;
  sealState: SealState;
  photoFileId: string;
  note?: string | undefined;
}

export type InspectionResult =
  ({ outcome: 'INSPECTED' } & CustodyResult) | ({ outcome: 'EXCEPTION'; caseId: string } & CustodyResult);

/**
 * Inspection (U3): the seal state plus a photo, with the server's time and the hub stamped on the
 * event by `recordCustody`.
 *
 * A `DAMAGED` or `TAMPERED` seal does not record a passing inspection and then an exception — it
 * records the exception, because the inspection's verdict IS the exception (§7.4.7).
 */
export async function inspectParcel(
  deps: CustodyDeps,
  caller: AgentCaller,
  input: InspectionInput,
): Promise<InspectionResult> {
  return deps.db.transaction(async (tx) => {
    const parcel = await lockParcel(tx, input.parcelId);
    const hubId = custodyHubId(parcel);
    const { agent } = await requireAssignment(tx, {
      userId: caller.userId,
      hubId,
      action: 'INSPECT',
    });
    // Nothing to inspect before the parcel is in a hub's hands, or after it has left them.
    const inspectable: ParcelStatus[] = ['AT_SOURCE_HUB', 'AT_DESTINATION_HUB'];
    if (!inspectable.includes(parcel.status)) throw invalidTransition(parcel.status, 'inspected');

    await deps.ports.assertCustodyPhoto(input.photoFileId, hubId);

    if (sealRaisesException(input.sealState)) {
      const raised: ExceptionResult = await raiseException(tx, {
        parcel,
        reason: 'SEAL',
        note: input.note ?? `Seal ${input.sealState.toLowerCase()} at inspection`,
        sealState: input.sealState,
        photoFileId: input.photoFileId,
        actorAgentId: agent.id,
        actorUserId: caller.userId,
      });
      return {
        outcome: 'EXCEPTION',
        caseId: raised.caseId,
        parcel: raised.parcel,
        hubId,
        replayed: !raised.moved,
      };
    }

    await recordCustody(tx, {
      parcelId: parcel.id,
      hubId,
      actorAgentId: agent.id,
      kind: 'INSPECTED',
      sealState: input.sealState,
      photoFileId: input.photoFileId,
      ...(input.note === undefined ? {} : { detail: { note: input.note } }),
    });

    await publish(tx, parkParcelInspected, {
      payload: {
        parcelId: parcel.id,
        tradeId: parcel.tradeId,
        hubId,
        inspectedByUserId: caller.userId,
        sealState: input.sealState,
        photoFileId: input.photoFileId,
      },
      aggregateType: 'park.parcel',
      aggregateId: parcel.id,
      actor: { type: 'LOGISTICS', id: caller.userId },
    });

    // An inspection records a judgement; it is not a step of the journey, so the status is untouched.
    return { outcome: 'INSPECTED', parcel, hubId, replayed: false };
  });
}

export interface DispatchInput {
  parcelId: string;
  transitCarrier: string;
  driverPhone: string;
  vehiclePlate: string;
  waybill?: string | undefined;
}

/**
 * Hands the parcel to the onward carrier (§7.4.4): `AT_SOURCE_HUB -> IN_TRANSIT`, with the carrier,
 * driver and plate recorded.
 *
 * §7.5 lists no event for dispatch, so none is published: the custody row is the record, and the
 * trade learns nothing new (it is already SHIPPED).
 */
export async function dispatchParcel(
  deps: CustodyDeps,
  caller: AgentCaller,
  input: DispatchInput,
): Promise<CustodyResult> {
  return deps.db.transaction(async (tx) => {
    const parcel = await lockParcel(tx, input.parcelId);
    const hubId = custodyHubId(parcel);
    const { agent } = await requireAssignment(tx, {
      userId: caller.userId,
      hubId,
      action: 'DISPATCH',
    });
    if (!canMove(parcel, 'IN_TRANSIT')) throw invalidTransition(parcel.status, 'dispatched');

    const [moved] = await tx
      .update(parkParcels)
      .set({
        status: 'IN_TRANSIT',
        transitCarrier: input.transitCarrier,
        driverPhone: input.driverPhone,
        vehiclePlate: input.vehiclePlate,
        ...(input.waybill === undefined ? {} : { waybill: input.waybill }),
        updatedAt: sql`now()`,
      })
      .where(and(eq(parkParcels.id, parcel.id), eq(parkParcels.status, parcel.status)))
      .returning();
    if (!moved) throw invalidTransition(parcel.status, 'dispatched');

    await recordCustody(tx, {
      parcelId: parcel.id,
      hubId,
      actorAgentId: agent.id,
      kind: 'DISPATCHED',
      detail: {
        transitCarrier: input.transitCarrier,
        vehiclePlate: input.vehiclePlate,
        ...(input.waybill === undefined ? {} : { waybill: input.waybill }),
      },
    });

    return { parcel: moved, hubId, replayed: false };
  });
}

export type ReleaseResult =
  | ({ outcome: 'RELEASED' } & CustodyResult)
  | { outcome: 'PIN_WRONG'; attemptsRemaining: number; locked: boolean; caseId: string | null }
  | { outcome: 'PIN_LOCKED' }
  | { outcome: 'PIN_MISSING' }
  | { outcome: 'PIN_SPENT' };

/**
 * Release (U4): the buyer's `PICKUP` PIN, and on a match the parcel is theirs.
 *
 * The replay guarantee lives here and not only in the idempotency middleware: a parcel that is
 * already `RELEASED`, presented with the PIN that released it, answers with the same success —
 * charging no attempt, writing no custody row and publishing no second `park.parcel.released`. A
 * client that lost the first response therefore cannot double-release with or without a key.
 *
 * The agent collects the cash handling fee at this moment. Komtru records nothing about it (C23),
 * and nothing in this function reads a fee.
 */
export async function releaseParcel(
  deps: CustodyDeps,
  caller: AgentCaller,
  input: { parcelId: string; pin: string; idempotencyKey?: string | undefined },
): Promise<ReleaseResult> {
  return deps.db.transaction(async (tx) => {
    const parcel = await lockParcel(tx, input.parcelId);
    const hubId = custodyHubId(parcel);
    const { agent } = await requireAssignment(tx, {
      userId: caller.userId,
      hubId,
      action: 'RELEASE',
    });

    const alreadyDone = parcel.status === 'RELEASED';
    if (!alreadyDone && !canRelease(parcel)) throw invalidTransition(parcel.status, 'released');

    await deps.pinBudget.charge({
      parcelId: parcel.id,
      agentUserId: caller.userId,
      hubId,
    });
    const result = await validatePin(tx, deps, {
      parcelId: parcel.id,
      leg: 'PICKUP',
      pin: input.pin,
      hubId,
      actorAgentId: agent.id,
      alreadyDone,
      idempotencyKey: input.idempotencyKey,
    });

    switch (result.outcome) {
      case 'WRONG':
        return {
          outcome: 'PIN_WRONG',
          attemptsRemaining: result.attemptsRemaining,
          locked: result.locked,
          caseId: result.caseId,
        };
      case 'LOCKED':
        return { outcome: 'PIN_LOCKED' };
      case 'MISSING':
        return { outcome: 'PIN_MISSING' };
      case 'SPENT':
        return { outcome: 'PIN_SPENT' };
      case 'REPLAYED':
        return { outcome: 'RELEASED', parcel, hubId, replayed: true };
      default:
        break;
    }

    const [moved] = await tx
      .update(parkParcels)
      .set({ status: 'RELEASED', updatedAt: sql`now()` })
      .where(and(eq(parkParcels.id, parcel.id), eq(parkParcels.status, parcel.status)))
      .returning();
    if (!moved) throw invalidTransition(parcel.status, 'released');

    const released = await recordCustody(tx, {
      parcelId: parcel.id,
      hubId,
      actorAgentId: agent.id,
      kind: 'RELEASED',
      detail: { leg: 'PICKUP' },
    });

    await publish(tx, parkParcelReleased, {
      payload: {
        parcelId: parcel.id,
        tradeId: parcel.tradeId,
        hubId,
        releasedByUserId: caller.userId,
        releasedAt: released.occurredAt.toISOString(),
      },
      aggregateType: 'park.parcel',
      aggregateId: parcel.id,
      actor: { type: 'LOGISTICS', id: caller.userId },
    });

    return { outcome: 'RELEASED', parcel: moved, hubId, replayed: false };
  });
}

/** PA10: an agent reports an incident on a parcel their hub holds. */
export async function reportIncident(
  deps: CustodyDeps,
  caller: AgentCaller,
  input: { parcelId: string; note: string; photoFileId?: string | undefined },
): Promise<ExceptionResult & { hubId: string }> {
  return deps.db.transaction(async (tx) => {
    const parcel = await lockParcel(tx, input.parcelId);
    const hubId = custodyHubId(parcel);
    const { agent } = await requireAssignment(tx, {
      userId: caller.userId,
      hubId,
      action: 'EXCEPTION',
    });
    if (input.photoFileId) await deps.ports.assertCustodyPhoto(input.photoFileId, hubId);

    const raised = await raiseException(tx, {
      parcel,
      reason: 'INCIDENT',
      note: input.note,
      photoFileId: input.photoFileId ?? null,
      actorAgentId: agent.id,
      actorUserId: caller.userId,
    });
    return { ...raised, hubId };
  });
}

/**
 * An upload ticket for a custody photo, with `captureHubId` stamped from the caller's assignment.
 *
 * `files`' own HTTP surface deliberately excludes `CUSTODY_EVIDENCE` (design §7.3): a hub id taken
 * from a client would be a custody claim nobody checked, so the ticket is issued here, where the hub
 * is the one the agent is actually assigned to.
 */
export async function custodyUploadTicket(
  deps: CustodyDeps,
  caller: AgentCaller,
  input: { parcelId: string; contentType: string },
): Promise<{ hubId: string; ticket: Awaited<ReturnType<ParkPorts['createCustodyUploadTicket']>> }> {
  const [parcel] = await deps.db
    .select()
    .from(parkParcels)
    .where(eq(parkParcels.id, input.parcelId))
    .limit(1);
  if (!parcel) throw parcelNotFound();
  const hubId = custodyHubId(parcel);
  await requireAssignment(deps.db, { userId: caller.userId, hubId, action: 'EVIDENCE' });

  const ticket = await deps.ports.createCustodyUploadTicket({
    uploaderUserId: caller.userId,
    hubId,
    contentType: input.contentType,
  });
  return { hubId, ticket };
}

// ---------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------

export interface ParcelListInput {
  userId: string;
  statuses?: readonly ParcelStatus[] | undefined;
  limit: number;
  offset: number;
}

/** The parcels at the hubs the caller is an agent of. Paginated; never a bare SELECT *. */
export async function listParcels(
  db: Db,
  input: ParcelListInput,
): Promise<{ rows: ParkParcel[]; total: number; hubIds: string[] }> {
  const assignments = await agentAssignments(db, input.userId);
  const hubIds = assignments.map((a) => a.hub.id);
  if (hubIds.length === 0) return { rows: [], total: 0, hubIds };

  const atMyHubs = or(
    inArray(parkParcels.destinationHubId, hubIds),
    inArray(parkParcels.originHubId, hubIds),
  );
  const where =
    input.statuses && input.statuses.length > 0
      ? and(atMyHubs, inArray(parkParcels.status, [...input.statuses]))
      : atMyHubs;

  const rows = await db
    .select()
    .from(parkParcels)
    .where(where)
    .orderBy(desc(parkParcels.updatedAt), desc(parkParcels.id))
    .limit(input.limit)
    .offset(input.offset);
  const [counted] = await db
    .select({ count: sql<string>`count(*)` })
    .from(parkParcels)
    .where(where);
  return { rows, total: Number(counted?.count ?? 0), hubIds };
}

/** One parcel the caller's hub holds, for the detail screen. 403 when it is another hub's. */
export async function getParcel(deps: CustodyDeps, caller: AgentCaller, parcelId: string) {
  const [parcel] = await deps.db.select().from(parkParcels).where(eq(parkParcels.id, parcelId)).limit(1);
  if (!parcel) throw parcelNotFound();
  const hubId = custodyHubId(parcel);
  const { hub } = await requireAssignment(deps.db, {
    userId: caller.userId,
    hubId,
    // A read needs an assignment at the hub, and no particular flag beyond it.
    action: 'EXCEPTION',
  });
  return { parcel, hub };
}
