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
  canInspect,
  canMove,
  canRelease,
  custodyHubId,
  intakeStep,
  isFinalHub,
  requiresOpenHub,
  sealRaisesException,
  type CustodyAction,
  type CustodyFlag,
  type CustodyLeg,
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
  input: { userId: string; hubId: string; action: CustodyAction; leg?: CustodyLeg },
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

  assertMayAct(row, input.action, input.leg);
  return row;
}

/**
 * The flag and hub-state half of the check, over an assignment already loaded.
 *
 * Split out because the arrivals route resolves the caller's assignments BEFORE it looks a parcel up
 * (see `logArrival`), so it holds the row already and must not query for it a second time.
 */
export function assertMayAct(assignment: Assignment, action: CustodyAction, leg?: CustodyLeg): void {
  const needed: readonly CustodyFlag[] = FLAGS_FOR_ACTION[action];
  if (needed.length > 0 && !needed.some((flag) => assignment.agent[flag])) {
    throw notYourHub('Your hub permissions do not cover this action.');
  }
  if (assignment.hub.status !== 'ACTIVE') {
    throw notYourHub('This hub is not active, so custody actions are paused.');
  }
  if (requiresOpenHub(action, leg) && assignment.hub.operatingState !== 'OPEN') {
    throw notYourHub('This hub is not open for parcels right now.');
  }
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

/** Parcels whose origin or destination is one of these hubs. */
const atAnyOf = (hubIds: readonly string[]) =>
  or(inArray(parkParcels.destinationHubId, [...hubIds]), inArray(parkParcels.originHubId, [...hubIds]));

/**
 * A parcel by trade code or waybill (U2), locked for the transaction that is about to move it, and
 * **scoped to the caller's own hubs**.
 *
 * The scoping is the security control, not a filter for convenience. A trade code is five to eight
 * digits and guessable, so an unscoped lookup let any `LOGISTICS` session tell a real code from an
 * invented one by the status it got back — 404 for nothing, 409 for a real parcel at the wrong step.
 * Restricted to the hubs the caller actually works at, "not yours" and "not a parcel" are the same
 * answer because they reach the same empty result.
 *
 * Waybills come off a courier's own sticker and are not unique in this schema, so two matches at the
 * caller's own hubs are a refusal that names the way out rather than a coin toss on somebody's parcel.
 */
export async function findParcelByReference(
  tx: Tx,
  ports: ParkPorts,
  reference: string,
  hubIds: readonly string[],
): Promise<ParkParcel> {
  const trimmed = reference.trim();
  if (hubIds.length === 0) throw parcelNotFound();

  if (TRADE_CODE.test(trimmed)) {
    const tradeId = await ports.findTradeIdByCode(trimmed.toUpperCase());
    if (!tradeId) throw parcelNotFound();
    const [parcel] = await tx
      .select()
      .from(parkParcels)
      .where(and(eq(parkParcels.tradeId, tradeId), atAnyOf(hubIds)))
      .for('update');
    if (!parcel) throw parcelNotFound();
    return parcel;
  }

  const matches = await tx
    .select()
    .from(parkParcels)
    .where(and(eq(parkParcels.waybill, trimmed), atAnyOf(hubIds)))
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
  | ({
      outcome: 'RECEIVED';
      leg: CustodyLeg;
      /** True when this is the hub the buyer collects from (T-094's cash-fee notice fires on it). */
      finalHub: boolean;
      /** Set when the seal was not intact: the parcel was received and then frozen. */
      caseId: string | null;
    } & CustodyResult)
  | { outcome: 'PIN_WRONG'; attemptsRemaining: number; locked: boolean; caseId: string | null }
  | { outcome: 'PIN_LOCKED' }
  | { outcome: 'PIN_MISSING' }
  | { outcome: 'PIN_SPENT' };

/**
 * Logs an arrival (U2), with the leg worked out from the parcel's own state and the hub from the
 * caller's assignment at it.
 *
 * The order of the first two steps is deliberate: the caller's assignments are resolved BEFORE the
 * parcel is looked up, and the lookup is scoped to those hubs. A `LOGISTICS` session with no Park
 * assignment therefore cannot learn anything about any parcel — it is refused before a trade code is
 * read, and nothing takes a row lock on its behalf. An agent asking about a parcel that is not
 * theirs gets the same 404 as one asking about a parcel that does not exist.
 *
 * On the source leg this is the drop-off: the seller's `DROPOFF` PIN is validated first, and a wrong
 * one commits the spent attempt and returns an outcome the controller turns into a 422 — the
 * transaction must COMMIT, or the attempt would be free.
 *
 * A seal that is not `INTACT` is received and then frozen, in the same transaction: the hub really
 * does have the parcel, so the receipt is true and the trade must still learn the parcel moved, but
 * §7.4.7's hold has to be on the trade before anyone acts on that. Receiving a tampered box with no
 * hold is the one outcome this feature exists to prevent.
 */
export async function logArrival(
  deps: CustodyDeps,
  caller: AgentCaller,
  input: ArrivalInput,
): Promise<ArrivalResult> {
  return deps.db.transaction(async (tx) => {
    // 1. Who is calling, before anything is read about any parcel.
    const assignments = await agentAssignments(tx, caller.userId);
    if (assignments.length === 0) throw notYourHub('This account is not an active Park agent.');

    // 2. The parcel, among this caller's own hubs only.
    const parcel = await findParcelByReference(
      tx,
      deps.ports,
      input.reference,
      assignments.map((assignment) => assignment.hub.id),
    );
    const step = intakeStep(parcel);
    if (!step) throw invalidTransition(parcel.status, 'received');

    // 3. The assignment at the hub whose step this is. A parcel at the caller's OTHER hub answers
    //    exactly as an unknown reference does, so the status code reveals nothing either way.
    const assignment = assignments.find(({ hub }) => hub.id === step.hubId);
    if (!assignment) throw parcelNotFound();
    assertMayAct(assignment, 'RECEIVE', step.leg);
    if (!canMove(parcel, step.to)) throw invalidTransition(parcel.status, 'received');

    // 4. The photo, before a PIN attempt is charged: a file id the client made up must not cost the
    //    seller one of their three attempts, and an unchecked id would put another hub's photo of an
    //    intact seal on this parcel's timeline.
    if (input.photoFileId) await deps.ports.assertCustodyPhoto(input.photoFileId, step.hubId);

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
        actorAgentId: assignment.agent.id,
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
      actorAgentId: assignment.agent.id,
      kind: step.kind,
      sealState: input.sealState ?? null,
      photoFileId: input.photoFileId ?? null,
      detail: { leg: step.leg, finalHub: isFinalHub(parcel, step.leg) },
    });

    await publish(tx, parkParcelReceived, {
      payload: {
        parcelId: parcel.id,
        tradeId: parcel.tradeId,
        hubId: step.hubId,
        leg: step.leg,
        finalHub: isFinalHub(parcel, step.leg),
        receivedByUserId: caller.userId,
        sealState: input.sealState ?? null,
        photoFileId: input.photoFileId ?? null,
      },
      aggregateType: 'park.parcel',
      aggregateId: parcel.id,
      actor: { type: 'LOGISTICS', id: caller.userId },
    });

    const exception =
      input.sealState !== undefined && sealRaisesException(input.sealState)
        ? await raiseException(tx, {
            parcel: moved,
            reason: 'SEAL',
            note: `Seal ${input.sealState.toLowerCase()} when the parcel was received`,
            sealState: input.sealState,
            photoFileId: input.photoFileId ?? null,
            actorAgentId: assignment.agent.id,
            actorUserId: caller.userId,
          })
        : undefined;

    return {
      outcome: 'RECEIVED',
      leg: step.leg,
      finalHub: isFinalHub(parcel, step.leg),
      caseId: exception?.caseId ?? null,
      parcel: exception?.parcel ?? moved,
      hubId: step.hubId,
      replayed: false,
    };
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
    if (!canInspect(parcel)) throw invalidTransition(parcel.status, 'inspected');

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

/**
 * Completes a custody photo's upload (M20's finalize), for the hub that issued its ticket.
 *
 * The same assignment check as the ticket, re-resolved: the agent may have been removed between
 * taking the photo and the bytes landing, and the hub comes from the parcel either way. A file that
 * is not this hub's custody capture is a 404 — the agent is not told whose it is.
 */
export async function finalizeCustodyPhoto(
  deps: CustodyDeps,
  caller: AgentCaller,
  input: { parcelId: string; fileId: string },
): Promise<{ fileId: string; uploadState: string; hubId: string }> {
  const [parcel] = await deps.db
    .select()
    .from(parkParcels)
    .where(eq(parkParcels.id, input.parcelId))
    .limit(1);
  if (!parcel) throw parcelNotFound();
  const hubId = custodyHubId(parcel);
  await requireAssignment(deps.db, { userId: caller.userId, hubId, action: 'EVIDENCE' });

  const result = await deps.ports.finalizeCustodyPhoto({
    fileId: input.fileId,
    uploaderUserId: caller.userId,
    hubId,
  });
  return { ...result, hubId };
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

/**
 * The parcels the caller's hubs are accountable for right now. Paginated; never a bare SELECT *.
 *
 * "Right now" is the custody hub, the same question `custodyHubId` answers and the same one the
 * detail read authorises against — so the list never shows a parcel that opening it would refuse.
 * It used to match on origin-or-destination, which left a source agent watching a dispatched
 * parcel's driver phone, plate and waybill on their list and then getting a 403 when they tapped it.
 * A hub's own history is T-095's handover log, not this screen.
 *
 * The CASE mirrors `custodyHubId` in SQL. `coalesce(status_before_exception, status)` is the same
 * substitution the domain makes, because the table's check constraint holds
 * `(status = 'EXCEPTION') = (status_before_exception IS NOT NULL)` — the column is never a stale
 * leftover. The two are checked against each other by a test, because that test is the only thing
 * keeping them in step.
 */
export async function listParcels(
  db: Db,
  input: ParcelListInput,
): Promise<{ rows: ParkParcel[]; total: number; hubIds: string[] }> {
  const assignments = await agentAssignments(db, input.userId);
  const hubIds = assignments.map((a) => a.hub.id);
  if (hubIds.length === 0) return { rows: [], total: 0, hubIds };

  const atMyHubs = inArray(
    sql<string>`
    CASE
      WHEN coalesce(${parkParcels.statusBeforeException}, ${parkParcels.status})
           IN ('AWAITING_SOURCE_DROPOFF', 'AT_SOURCE_HUB')
        THEN coalesce(${parkParcels.originHubId}, ${parkParcels.destinationHubId})
      ELSE ${parkParcels.destinationHubId}
    END`,
    hubIds,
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
