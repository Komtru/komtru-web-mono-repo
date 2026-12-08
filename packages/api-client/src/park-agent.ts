// The Park Agent's custody surface (F-061, T-092): the eleven `LOGISTICS` routes under `/park/agent`. Mirrors
// `apps/backend-api/src/modules/park/http/validations.ts` field for field; dates arrive as ISO strings.
//
// What an agent may do is their hub assignment's flags (`canReceive`, `canInspect`, `canRelease`), which the
// server re-reads on every request and `/park/agent/me` returns, so a screen hides what the flags forbid and the
// server refuses it anyway. Nothing here names a hub on a write: the server resolves it from the parcel.
//
// No money (design C23) and no PIN: a parcel's `pins` say whether each leg's PIN is usable, never the digits.
// `releaseParkParcel` and `dispatchParkParcel` are contracts only; their screens are T-173 and later.
import { pagedSchema } from '@komtru/shared-types';
import { z } from 'zod';
import { defineEndpoint } from './contracts.js';

const iso = z.iso.datetime();

export const PARCEL_STATUSES = [
  'AWAITING_SOURCE_DROPOFF',
  'AT_SOURCE_HUB',
  'IN_TRANSIT',
  'AT_DESTINATION_HUB',
  'RELEASED',
  'EXCEPTION',
] as const;
export type ParcelStatus = (typeof PARCEL_STATUSES)[number];

export const SEAL_STATES = ['INTACT', 'DAMAGED', 'TAMPERED'] as const;
export type SealState = (typeof SEAL_STATES)[number];

export const CUSTODY_EVENT_KINDS = [
  'DROPOFF_RECEIVED',
  'ARRIVAL_LOGGED',
  'INSPECTED',
  'PIN_ATTEMPT',
  'RELEASED',
  'EXCEPTION_RAISED',
  'EXCEPTION_CLEARED',
  'DISPATCHED',
] as const;
export type CustodyEventKind = (typeof CUSTODY_EVENT_KINDS)[number];

/** Four digits, as the server's own rule. */
export const PARK_PIN_PATTERN = /^[0-9]{4}$/;
export const PARK_EVIDENCE_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;

const page = z.object({ page: z.int().min(1).optional(), limit: z.int().min(1).max(100).optional() });
const parcelParams = z.object({ id: z.uuid() });
const pin = z.string().trim().regex(PARK_PIN_PATTERN, 'must be 4 digits');
const note = z.string().trim().min(1).max(500);
const phone = z
  .string()
  .trim()
  .regex(/^\+?[0-9][0-9 ()-]{6,19}$/, 'must be a phone number');

const hubSummarySchema = z.object({
  id: z.uuid(),
  code: z.string(),
  name: z.string(),
  branch: z.string(),
  addressLine: z.string(),
  landmark: z.string().nullable(),
  operatingHours: z.string().nullable(),
  status: z.enum(['PENDING', 'ACTIVE', 'SUSPENDED']),
  operatingState: z.enum(['OPEN', 'CLOSED', 'FULL', 'UNABLE_TO_RECEIVE']),
});

export const parkAgentAssignmentSchema = z.object({
  hub: hubSummarySchema,
  roleLabel: z.enum(['PRIMARY_AGENT', 'STAFF']),
  canReceive: z.boolean(),
  canInspect: z.boolean(),
  canRelease: z.boolean(),
  canAddStaff: z.boolean(),
});
export type ParkAgentAssignment = z.infer<typeof parkAgentAssignmentSchema>;

export const parkParcelSchema = z.object({
  id: z.uuid(),
  tradeCode: z.string().nullable(),
  status: z.enum(PARCEL_STATUSES),
  statusBeforeException: z.enum(PARCEL_STATUSES).nullable(),
  leg: z.enum(['SOURCE', 'DESTINATION']).nullable(),
  hubId: z.uuid(),
  originHubId: z.uuid().nullable(),
  destinationHubId: z.uuid(),
  waybill: z.string().nullable(),
  transitCarrier: z.string().nullable(),
  driverPhone: z.string().nullable(),
  vehiclePlate: z.string().nullable(),
  createdAt: iso,
  updatedAt: iso,
});
export type ParkParcel = z.infer<typeof parkParcelSchema>;

const pinStateSchema = z.object({
  issued: z.boolean(),
  verified: z.boolean(),
  locked: z.boolean(),
  attemptsRemaining: z.number().int().min(0),
});
export type ParkPinState = z.infer<typeof pinStateSchema>;

export const parkParcelDetailSchema = parkParcelSchema.extend({
  hub: hubSummarySchema,
  pins: z.object({ DROPOFF: pinStateSchema, PICKUP: pinStateSchema }),
});
export type ParkParcelDetail = z.infer<typeof parkParcelDetailSchema>;

export const parkCustodyEventSchema = z.object({
  id: z.uuid(),
  kind: z.enum(CUSTODY_EVENT_KINDS),
  sealState: z.enum(SEAL_STATES).nullable(),
  photoFileId: z.uuid().nullable(),
  hubId: z.uuid(),
  actorAgentId: z.uuid().nullable(),
  detail: z.record(z.string(), z.unknown()),
  occurredAt: iso,
});
export type ParkCustodyEvent = z.infer<typeof parkCustodyEventSchema>;

export const parkArrivalResultSchema = z.object({
  parcelId: z.uuid(),
  status: z.enum(PARCEL_STATUSES),
  leg: z.enum(['SOURCE', 'DESTINATION']),
  hubId: z.uuid(),
  replayed: z.boolean(),
  /** True when this hub is where the buyer collects, so a PICKUP is next rather than a dispatch. */
  finalHub: z.boolean(),
  /** Set when the arrival opened a custody case: a damaged or tampered seal. The parcel is then in EXCEPTION. */
  caseId: z.uuid().nullable(),
});
export type ParkArrivalResult = z.infer<typeof parkArrivalResultSchema>;

export const parkCustodyActionResultSchema = z.object({
  parcelId: z.uuid(),
  status: z.enum(PARCEL_STATUSES),
  hubId: z.uuid(),
  replayed: z.boolean(),
  /** Set when the action opened or joined a custody case (an exception, a bad seal). */
  caseId: z.uuid().nullable(),
});
export type ParkCustodyActionResult = z.infer<typeof parkCustodyActionResultSchema>;

export const parkEvidenceTicketSchema = z.object({
  fileId: z.uuid(),
  hubId: z.uuid(),
  cloudName: z.string(),
  uploadUrl: z.url(),
  params: z.record(z.string(), z.string()),
  maxBytes: z.number().int(),
  expiresAt: iso,
});
export type ParkEvidenceTicket = z.infer<typeof parkEvidenceTicketSchema>;

export const parkEvidenceFinalizeSchema = z.object({
  fileId: z.uuid(),
  hubId: z.uuid(),
  /** RECONCILING while a job checks with the storage provider; READY once it has, or on a repeat call. */
  uploadState: z.string(),
});
export type ParkEvidenceFinalize = z.infer<typeof parkEvidenceFinalizeSchema>;

// --- reads -----------------------------------------------------------------------------------

export const getParkAgentHubs = defineEndpoint({
  method: 'get',
  path: '/park/agent/me',
  scope: 'LOGISTICS',
  paginated: 'page',
  schema: { query: page, response: pagedSchema(parkAgentAssignmentSchema) },
});

export const listParkAgentParcels = defineEndpoint({
  method: 'get',
  path: '/park/agent/parcels',
  scope: 'LOGISTICS',
  paginated: 'page',
  schema: {
    query: page.extend({ status: z.enum(PARCEL_STATUSES).optional() }),
    response: pagedSchema(parkParcelSchema),
  },
});

export const getParkAgentParcel = defineEndpoint({
  method: 'get',
  path: '/park/agent/parcels/:id',
  scope: 'LOGISTICS',
  schema: { params: parcelParams, response: parkParcelDetailSchema },
});

export const listParkAgentParcelEvents = defineEndpoint({
  method: 'get',
  path: '/park/agent/parcels/:id/events',
  scope: 'LOGISTICS',
  paginated: 'page',
  schema: { params: parcelParams, query: page, response: pagedSchema(parkCustodyEventSchema) },
});

/**
 * PE1's handover log (F-063, T-094): how many parcels the hub(s) handed over today, in the last 7 and 30 days
 * and ever, and the most recent releases. Counts and releases only: no earnings, balance or withdrawal exists in
 * this app (C23). `hubId` narrows it to one of the caller's hubs; a hub they are not at is a 404.
 */
export const parkHandoverLogSchema = pagedSchema(
  z.object({
    parcelId: z.uuid(),
    tradeCode: z.string().nullable(),
    hubId: z.uuid(),
    releasedAt: iso,
  }),
).extend({
  hub: z.object({ id: z.uuid(), code: z.string(), name: z.string() }).nullable(),
  counts: z.object({
    today: z.number().int().min(0),
    last7Days: z.number().int().min(0),
    last30Days: z.number().int().min(0),
    allTime: z.number().int().min(0),
  }),
});
export type ParkHandoverLog = z.infer<typeof parkHandoverLogSchema>;

export const getParkHandoverLog = defineEndpoint({
  method: 'get',
  path: '/park/agent/handovers',
  scope: 'LOGISTICS',
  paginated: 'page',
  schema: { query: page.extend({ hubId: z.uuid().optional() }), response: parkHandoverLogSchema },
});

// --- writes: every one is guarded by an Idempotency-Key, so every one may go through the retry queue --

/** `can_receive`. `pin` is the seller's drop-off PIN, required on the source leg. */
export const logParkArrival = defineEndpoint({
  method: 'post',
  path: '/park/agent/arrivals',
  scope: 'LOGISTICS',
  retryable: true,
  schema: {
    body: z.strictObject({
      reference: z.string().trim().min(3).max(64),
      pin: pin.optional(),
      sealState: z.enum(SEAL_STATES).optional(),
      photoFileId: z.uuid().optional(),
    }),
    response: parkArrivalResultSchema,
  },
});

/** `can_inspect`. The photograph is required: it is the evidence a custody dispute turns on. */
export const inspectParkParcel = defineEndpoint({
  method: 'post',
  path: '/park/agent/parcels/:id/inspections',
  scope: 'LOGISTICS',
  retryable: true,
  schema: {
    params: parcelParams,
    body: z.strictObject({ sealState: z.enum(SEAL_STATES), photoFileId: z.uuid(), note: note.optional() }),
    response: parkCustodyActionResultSchema,
  },
});

/** `can_receive`. No screen yet. */
export const dispatchParkParcel = defineEndpoint({
  method: 'post',
  path: '/park/agent/parcels/:id/dispatch',
  scope: 'LOGISTICS',
  retryable: true,
  schema: {
    params: parcelParams,
    body: z.strictObject({
      transitCarrier: z.string().trim().min(1).max(200),
      driverPhone: phone,
      vehiclePlate: z.string().trim().min(1).max(20),
      waybill: z.string().trim().min(1).max(64).optional(),
    }),
    response: parkCustodyActionResultSchema,
  },
});

/** `can_release`. The contract only: the handover screens are T-173's. A wrong PIN answers 422 with `attemptsRemaining`. */
export const releaseParkParcel = defineEndpoint({
  method: 'post',
  path: '/park/agent/parcels/:id/release',
  scope: 'LOGISTICS',
  retryable: true,
  schema: {
    params: parcelParams,
    body: z.strictObject({ pin }),
    response: parkCustodyActionResultSchema,
  },
});

/** Any custody flag. */
export const raiseParkException = defineEndpoint({
  method: 'post',
  path: '/park/agent/parcels/:id/exceptions',
  scope: 'LOGISTICS',
  retryable: true,
  schema: {
    params: parcelParams,
    body: z.strictObject({ note, photoFileId: z.uuid().optional() }),
    response: parkCustodyActionResultSchema,
  },
});

/** `can_receive` or `can_inspect`. An upload ticket stamped with the agent's hub. */
export const requestParkEvidenceTicket = defineEndpoint({
  method: 'post',
  path: '/park/agent/parcels/:id/evidence',
  scope: 'LOGISTICS',
  retryable: true,
  schema: {
    params: parcelParams,
    body: z.strictObject({ contentType: z.enum(PARK_EVIDENCE_TYPES) }),
    response: parkEvidenceTicketSchema,
  },
});

/**
 * `can_receive` or `can_inspect`. Tells the server the photo landed. 202: it answers RECONCILING until a job has
 * confirmed the file, and READY on a repeat afterwards, so repeating it is how a client waits. Nothing attaches a
 * file that is not READY. The consumer `/files/:id/finalize` answers a LOGISTICS session 403.
 */
export const finalizeParkEvidence = defineEndpoint({
  method: 'post',
  path: '/park/agent/parcels/:id/evidence/:fileId/finalize',
  scope: 'LOGISTICS',
  retryable: true,
  schema: { params: z.object({ id: z.uuid(), fileId: z.uuid() }), response: parkEvidenceFinalizeSchema },
});

/** The writes the durable queue may replay, by the name the queue stores. */
export const PARK_QUEUE_ENDPOINTS = {
  logParkArrival,
  inspectParkParcel,
  dispatchParkParcel,
  releaseParkParcel,
  raiseParkException,
  finalizeParkEvidence,
} as const;
export type ParkQueueEndpointName = keyof typeof PARK_QUEUE_ENDPOINTS;
