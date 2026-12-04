// T-092's HTTP layer: the park-agent-app's half of the park module (screens U1–U6, PA10).
//
// Thin on purpose. The controller turns a request into a service call and a service outcome into a
// status code, and makes no custody decision of its own: the hub comes from the assignment, the move
// comes from `canTransition`, and the PIN verdict comes from `validatePin`. The one thing it does
// decide is which 4xx a PIN outcome is, because that is a presentation question — the attempt is
// already spent and committed by the time it is asked.
import type { Request } from 'express';
import type { z } from 'zod';
import { ApiError } from '../../../platform/errors.js';
import { IDEMPOTENCY_HEADER } from '../../../platform/http/idempotency.js';
import { requireUserId, type Actor } from '../../../platform/http/principal.js';
import type { ParcelStatus } from '../domain/parcel.js';
import { PIN_MAX_ATTEMPTS, custodyHubId, intakeStep } from '../domain/custody.js';
import type { PinLeg } from '../domain/pin.js';
import {
  agentAssignments,
  custodyUploadTicket,
  finalizeCustodyPhoto,
  dispatchParcel,
  getParcel,
  inspectParcel,
  listParcels,
  logArrival,
  releaseParcel,
  reportIncident,
  type CustodyDeps,
} from '../services/custody.service.js';
import { livePinFacts } from '../services/pin.service.js';
import { countCustody, custodyTimeline, publicDetail } from '../services/trail.js';
import type {
  arrivalBody,
  custodyEventsQuery,
  dispatchBody,
  evidenceTicketBody,
  incidentBody,
  inspectionBody,
  parcelsQuery,
  releaseBody,
} from './validations.js';

/** The park module's agent-side dependencies, resolved per request like the staff side's. */
export interface AgentHttpDeps {
  custody: () => CustodyDeps;
}

const SIGN_IN_AGENT = 'Sign in to the Park agent app';

const caller = (actor: Actor) => ({ userId: requireUserId(actor, SIGN_IN_AGENT) });

/**
 * The key the client sent, if any.
 *
 * The platform gate already replays a COMPLETED response under it. A refusal is not a completed
 * response — the gate releases its claim when a handler throws — so the PIN service is told the key
 * too, and answers a retried wrong PIN from the attempt it already charged.
 */
const idempotencyKey = (req: Request): string | undefined => req.get(IDEMPOTENCY_HEADER);

/** Design §7.3: a PIN is never shown to an agent, so only its usability travels. */
const pinStateOf = (pin: Awaited<ReturnType<typeof livePinFacts>>) => ({
  issued: pin !== undefined,
  verified: pin?.verifiedAt !== undefined && pin.verifiedAt !== null,
  locked: pin?.lockedAt !== undefined && pin.lockedAt !== null,
  attemptsRemaining: pin ? Math.max(0, pin.maxAttempts - pin.attemptsCount) : PIN_MAX_ATTEMPTS,
});

/**
 * Turns a spent PIN attempt into the refusal the agent app renders.
 *
 * `attemptsRemaining` rides along as an RFC 9457 extension member exactly as a wrong OTP's does, so
 * screen U4 can say "2 attempts left" without a second request. The locked case is its own code
 * because U5 is a different screen: there is nothing left to retype.
 */
function pinRefusal(
  outcome: 'PIN_WRONG' | 'PIN_LOCKED' | 'PIN_MISSING' | 'PIN_SPENT',
  extra?: { attemptsRemaining: number; locked: boolean },
): never {
  if (outcome === 'PIN_LOCKED' || (outcome === 'PIN_WRONG' && extra?.locked === true)) {
    throw new ApiError(
      409,
      'PARK_PIN_LOCKED',
      'This PIN is locked',
      'Three attempts have failed, so release is frozen and Komtru is looking into it. Keep the parcel at the hub.',
    );
  }
  if (outcome === 'PIN_WRONG') {
    throw new ApiError(
      422,
      'PARK_PIN_INVALID',
      'That PIN is not right',
      'Ask for the 4-digit PIN from their trade and try again.',
      [{ path: 'pin', message: 'does not match' }],
      { attemptsRemaining: extra?.attemptsRemaining ?? 0 },
    );
  }
  if (outcome === 'PIN_MISSING') {
    throw new ApiError(
      409,
      'CONFLICT',
      'No PIN has been issued for this parcel',
      'Contact Komtru: this parcel has no handover PIN for this step.',
    );
  }
  throw new ApiError(
    409,
    'CONFLICT',
    'That PIN has already been used',
    'This step is already done. Refresh the parcel to see where it is.',
  );
}

export const myHubsHandler = async (
  deps: AgentHttpDeps,
  ctx: { actor: Actor },
  query: { page: number; limit: number },
) => {
  const { db } = deps.custody();
  const offset = (query.page - 1) * query.limit;
  const all = await agentAssignments(db, caller(ctx.actor).userId);
  return {
    items: all.slice(offset, offset + query.limit).map(({ agent, hub }) => ({
      hub: {
        id: hub.id,
        code: hub.code,
        name: hub.name,
        branch: hub.branch,
        addressLine: hub.addressLine,
        landmark: hub.landmark,
        operatingHours: hub.operatingHours,
        status: hub.status,
        operatingState: hub.operatingState,
      },
      roleLabel: agent.roleLabel,
      canReceive: agent.canReceive,
      canInspect: agent.canInspect,
      canRelease: agent.canRelease,
      canAddStaff: agent.canAddStaff,
    })),
    page: query.page,
    limit: query.limit,
    total: all.length,
  };
};

export const parcelsHandler = async (
  deps: AgentHttpDeps,
  ctx: { actor: Actor },
  query: z.output<typeof parcelsQuery>,
) => {
  const custody = deps.custody();
  const { rows, total } = await listParcels(custody.db, {
    userId: caller(ctx.actor).userId,
    ...(query.status === undefined ? {} : { statuses: [query.status] }),
    limit: query.limit,
    offset: (query.page - 1) * query.limit,
  });
  const codes = await custody.ports.tradeCodes(rows.map((row) => row.tradeId));
  return {
    items: rows.map((parcel) => ({
      id: parcel.id,
      tradeCode: codes.get(parcel.tradeId) ?? null,
      status: parcel.status,
      statusBeforeException: parcel.statusBeforeException,
      leg: intakeStep(parcel)?.leg ?? null,
      hubId: custodyHubId(parcel),
      originHubId: parcel.originHubId,
      destinationHubId: parcel.destinationHubId,
      waybill: parcel.waybill,
      transitCarrier: parcel.transitCarrier,
      driverPhone: parcel.driverPhone,
      vehiclePlate: parcel.vehiclePlate,
      createdAt: parcel.createdAt,
      updatedAt: parcel.updatedAt,
    })),
    page: query.page,
    limit: query.limit,
    total,
  };
};

export const parcelDetailHandler = async (deps: AgentHttpDeps, ctx: { actor: Actor }, parcelId: string) => {
  const custody = deps.custody();
  const { parcel, hub } = await getParcel(custody, caller(ctx.actor), parcelId);
  const codes = await custody.ports.tradeCodes([parcel.tradeId]);
  const legs: PinLeg[] = ['DROPOFF', 'PICKUP'];
  const [dropoff, pickup] = await Promise.all(
    legs.map((leg) => livePinFacts(custody.db, { parcelId: parcel.id, leg })),
  );
  return {
    id: parcel.id,
    tradeCode: codes.get(parcel.tradeId) ?? null,
    status: parcel.status,
    statusBeforeException: parcel.statusBeforeException,
    leg: intakeStep(parcel)?.leg ?? null,
    hubId: hub.id,
    originHubId: parcel.originHubId,
    destinationHubId: parcel.destinationHubId,
    waybill: parcel.waybill,
    transitCarrier: parcel.transitCarrier,
    driverPhone: parcel.driverPhone,
    vehiclePlate: parcel.vehiclePlate,
    createdAt: parcel.createdAt,
    updatedAt: parcel.updatedAt,
    hub: {
      id: hub.id,
      code: hub.code,
      name: hub.name,
      branch: hub.branch,
      addressLine: hub.addressLine,
      landmark: hub.landmark,
      operatingHours: hub.operatingHours,
      status: hub.status,
      operatingState: hub.operatingState,
    },
    pins: { DROPOFF: pinStateOf(dropoff), PICKUP: pinStateOf(pickup) },
  };
};

export const custodyEventsHandler = async (
  deps: AgentHttpDeps,
  ctx: { actor: Actor },
  parcelId: string,
  query: z.output<typeof custodyEventsQuery>,
) => {
  const custody = deps.custody();
  // The same assignment check as the detail read: another hub's timeline is not an agent's to see.
  await getParcel(custody, caller(ctx.actor), parcelId);
  const rows = await custodyTimeline(custody.db, parcelId, {
    limit: query.limit,
    offset: (query.page - 1) * query.limit,
  });
  const total = await countCustody(custody.db, parcelId);
  return {
    items: rows.map((row) => ({
      id: row.id,
      kind: row.kind,
      sealState: row.sealState,
      photoFileId: row.photoFileId,
      hubId: row.hubId,
      actorAgentId: row.actorAgentId,
      detail: publicDetail(row.detail),
      occurredAt: row.occurredAt,
    })),
    page: query.page,
    limit: query.limit,
    total,
  };
};

export const arrivalHandler = async (
  deps: AgentHttpDeps,
  ctx: { actor: Actor; req: Request },
  body: z.output<typeof arrivalBody>,
) => {
  const result = await logArrival(deps.custody(), caller(ctx.actor), {
    reference: body.reference,
    pin: body.pin,
    sealState: body.sealState,
    photoFileId: body.photoFileId,
    idempotencyKey: idempotencyKey(ctx.req),
  });
  if (result.outcome !== 'RECEIVED') {
    return pinRefusal(
      result.outcome,
      result.outcome === 'PIN_WRONG'
        ? { attemptsRemaining: result.attemptsRemaining, locked: result.locked }
        : undefined,
    );
  }
  return {
    parcelId: result.parcel.id,
    status: result.parcel.status,
    leg: result.leg,
    hubId: result.hubId,
    replayed: result.replayed,
    finalHub: result.finalHub,
    caseId: result.caseId,
  };
};

const custodyAction = (result: {
  parcel: { id: string; status: ParcelStatus };
  hubId: string;
  replayed: boolean;
  caseId?: string | null;
}) => ({
  parcelId: result.parcel.id,
  status: result.parcel.status,
  hubId: result.hubId,
  replayed: result.replayed,
  caseId: result.caseId ?? null,
});

export const inspectionHandler = async (
  deps: AgentHttpDeps,
  ctx: { actor: Actor },
  parcelId: string,
  body: z.output<typeof inspectionBody>,
) => {
  const result = await inspectParcel(deps.custody(), caller(ctx.actor), {
    parcelId,
    sealState: body.sealState,
    photoFileId: body.photoFileId,
    note: body.note,
  });
  return custodyAction(result.outcome === 'EXCEPTION' ? result : { ...result, caseId: null });
};

export const dispatchHandler = async (
  deps: AgentHttpDeps,
  ctx: { actor: Actor },
  parcelId: string,
  body: z.output<typeof dispatchBody>,
) =>
  custodyAction({
    ...(await dispatchParcel(deps.custody(), caller(ctx.actor), {
      parcelId,
      transitCarrier: body.transitCarrier,
      driverPhone: body.driverPhone,
      vehiclePlate: body.vehiclePlate,
      waybill: body.waybill,
    })),
    caseId: null,
  });

export const releaseHandler = async (
  deps: AgentHttpDeps,
  ctx: { actor: Actor; req: Request },
  parcelId: string,
  body: z.output<typeof releaseBody>,
) => {
  const result = await releaseParcel(deps.custody(), caller(ctx.actor), {
    parcelId,
    pin: body.pin,
    idempotencyKey: idempotencyKey(ctx.req),
  });
  if (result.outcome !== 'RELEASED') {
    return pinRefusal(
      result.outcome,
      result.outcome === 'PIN_WRONG'
        ? { attemptsRemaining: result.attemptsRemaining, locked: result.locked }
        : undefined,
    );
  }
  return custodyAction({ ...result, caseId: null });
};

export const incidentHandler = async (
  deps: AgentHttpDeps,
  ctx: { actor: Actor },
  parcelId: string,
  body: z.output<typeof incidentBody>,
) => {
  const result = await reportIncident(deps.custody(), caller(ctx.actor), {
    parcelId,
    note: body.note,
    photoFileId: body.photoFileId,
  });
  return custodyAction({ ...result, replayed: !result.moved });
};

/**
 * The park half of M20's finalize.
 *
 * `POST /files/:id/finalize` is CONSUMER-scoped and the mount gate refuses a LOGISTICS session on it
 * outright, so without this route an agent can upload a photo and never complete it — and a photo
 * that never reaches READY is refused by every custody action that takes one.
 */
export const evidenceFinalizeHandler = async (
  deps: AgentHttpDeps,
  ctx: { actor: Actor },
  parcelId: string,
  fileId: string,
) => finalizeCustodyPhoto(deps.custody(), caller(ctx.actor), { parcelId, fileId });

export const evidenceTicketHandler = async (
  deps: AgentHttpDeps,
  ctx: { actor: Actor },
  parcelId: string,
  body: z.output<typeof evidenceTicketBody>,
) => {
  const { hubId, ticket } = await custodyUploadTicket(deps.custody(), caller(ctx.actor), {
    parcelId,
    contentType: body.contentType,
  });
  return { ...ticket, hubId };
};
