// T-091's request and response shapes, applicant and staff halves. As in the merchant module, `reason` is
// optional in the schema on purpose: a schema failure is a 422 and the admin surface answers a missing reason
// with a 400 (`requireReason`), which also reads `X-Admin-Reason`. The policy citation is NOT optional.
import { pageRequestSchema, pagedSchema } from '@komtru/shared-types';
import { z } from 'zod';
import { DOCUMENT_TYPES, MAX_SLOTS } from '../domain/application.js';
import { PIN_DIGITS } from '../domain/custody.js';
import { HUB_STATUSES, LIFECYCLE_ACTIONS, OPERATING_STATES } from '../domain/hub.js';
import { PARCEL_STATUSES } from '../domain/parcel.js';
import { SEAL_STATES } from '../domain/seal.js';
import { PARK_APPLICATION_STATUSES } from '../domain/status.js';
import { CUSTODY_EVENT_KINDS } from '../infrastructure/postgres/schema/enums.js';

export const applicationIdParams = z.object({ id: z.uuid() });
export const hubIdParams = z.object({ id: z.uuid() });
export const documentParams = z.object({
  id: z.uuid(),
  docType: z.enum(DOCUMENT_TYPES),
  slot: z.coerce.number().int().min(1).max(3),
});

const phone = z
  .string()
  .trim()
  .regex(/^\+?[0-9][0-9 ()-]{6,19}$/, 'must be a phone number');

const docInput = z
  .strictObject({
    docType: z.enum(DOCUMENT_TYPES),
    slot: z.number().int().min(1).max(3).optional(),
    fileId: z.uuid(),
  })
  .refine((doc) => (doc.slot ?? 1) <= MAX_SLOTS[doc.docType], {
    message: 'slot is out of range for this document',
  });

const formFields = {
  operatorName: z.string().trim().min(1).max(200).optional(),
  branchName: z.string().trim().min(1).max(200).optional(),
  addressLine: z.string().trim().min(1).max(300).optional(),
  landmark: z.string().trim().max(200).optional(),
  stateId: z.uuid().optional(),
  cityId: z.uuid().optional(),
  operatingHours: z.string().trim().max(200).optional(),
  contactPhone: phone.optional(),
  applicantFullName: z.string().trim().min(1).max(200).optional(),
  documents: z.array(docInput).max(4).optional(),
  removeDocuments: z
    .array(z.strictObject({ docType: z.enum(DOCUMENT_TYPES), slot: z.number().int().min(1).max(3) }))
    .max(4)
    .optional(),
};

export const draftBody = z.strictObject(formFields);
export const registerBody = z.strictObject({ agentUserId: z.uuid(), ...formFields });

const changeItem = z.object({
  kind: z.enum(['DOCUMENT', 'FIELD']),
  key: z.string(),
  note: z.string().optional(),
});

export const applicantViewSchema = z.object({
  id: z.uuid(),
  status: z.enum(PARK_APPLICATION_STATUSES),
  origin: z.enum(['SELF_SERVE', 'TRUSTOPS_REGISTERED']),
  form: z.object({
    operatorName: z.string().optional(),
    branchName: z.string().optional(),
    addressLine: z.string().optional(),
    landmark: z.string().optional(),
    stateId: z.uuid().optional(),
    cityId: z.uuid().optional(),
    contactPhone: z.string().optional(),
    applicantFullName: z.string().optional(),
    operatingHours: z.string().optional(),
  }),
  location: z.object({ stateName: z.string(), cityName: z.string() }).nullable(),
  documents: z.array(
    z.object({
      docType: z.enum(DOCUMENT_TYPES),
      slot: z.number().int(),
      label: z.string(),
      fileId: z.uuid(),
    }),
  ),
  changesRequested: z.array(changeItem),
  lastDecision: z.object({ outcome: z.string(), reason: z.string(), decidedAt: z.date() }).nullable(),
  hub: z.object({ id: z.uuid(), code: z.string() }).nullable(),
  canEdit: z.boolean(),
  submissionCount: z.number().int(),
  submittedAt: z.date().nullable(),
  decidedAt: z.date().nullable(),
  createdAt: z.date(),
});

/** `null` before the person has started an application. */
export const myApplicationResponse = applicantViewSchema.nullable();

// --- staff -------------------------------------------------------------------------------------

export const queueQuery = pageRequestSchema.extend({
  status: z.enum(PARK_APPLICATION_STATUSES).optional(),
  cityId: z.uuid().optional(),
  stateId: z.uuid().optional(),
  show: z.enum(['open', 'all']).default('open'),
});

const queueItem = z.object({
  applicationId: z.uuid(),
  caseId: z.uuid(),
  caseNumber: z.string(),
  caseState: z.string(),
  priority: z.string(),
  slaStartedAt: z.date(),
  slaDueAt: z.date(),
  ownerUserId: z.uuid().nullable(),
  applicantUserId: z.uuid(),
  applicantPublicId: z.string(),
  origin: z.enum(['SELF_SERVE', 'TRUSTOPS_REGISTERED']),
  operatorName: z.string().nullable(),
  branchName: z.string().nullable(),
  cityId: z.uuid().nullable(),
  cityName: z.string().nullable(),
  stateName: z.string().nullable(),
  status: z.enum(PARK_APPLICATION_STATUSES),
  submissionCount: z.number().int(),
  submittedAt: z.date().nullable(),
});

export const queueResponse = pagedSchema(queueItem);
export const countResponse = z.object({ awaitingReview: z.number().int() });

const evidenceSchema = z.object({
  identity: z.object({ level: z.number().int(), verified: z.boolean(), documentSubmitted: z.boolean() }),
  authority: z.object({
    evidenceSubmitted: z.boolean(),
    evidenceCount: z.number().int(),
    confirmed: z.boolean(),
    confirmedAt: z.date().nullable(),
  }),
  hubDetails: z.object({
    complete: z.boolean(),
    duplicateOf: z.string().nullable(),
    cityActive: z.boolean(),
  }),
  documents: z.object({ present: z.array(z.string()), missing: z.array(z.string()), complete: z.boolean() }),
});

export const detailResponse = queueItem.extend({
  form: z.object({
    operatorName: z.string().nullable(),
    branchName: z.string().nullable(),
    addressLine: z.string().nullable(),
    landmark: z.string().nullable(),
    operatingHours: z.string().nullable(),
    contactPhone: z.string().nullable(),
    applicantFullName: z.string().nullable(),
  }),
  documents: z.array(
    z.object({
      docType: z.enum(DOCUMENT_TYPES),
      slot: z.number().int(),
      label: z.string(),
      contentType: z.string().nullable(),
      viewable: z.boolean(),
    }),
  ),
  evidence: evidenceSchema,
  unresolved: z.array(z.enum(['IDENTITY', 'AUTHORITY', 'HUB_DETAILS', 'DUPLICATE_HUB'])),
  advisory: z.object({
    label: z.string(),
    source: z.string(),
    suggestion: z.string(),
    rationale: z.array(z.string()),
  }),
  applicant: z.object({
    userId: z.uuid(),
    publicId: z.string(),
    username: z.string().nullable(),
    verificationLevel: z.number().int(),
    verificationLevelName: z.string(),
    memberSince: z.date(),
    trades: z.object({ total: z.number().int(), completed: z.number().int() }),
  }),
  registeredByUserId: z.uuid().nullable(),
  changesRequested: z.array(changeItem),
  history: z.array(
    z.object({
      fromStatus: z.enum(PARK_APPLICATION_STATUSES).nullable(),
      toStatus: z.enum(PARK_APPLICATION_STATUSES),
      actorType: z.string(),
      actorUserId: z.uuid().nullable(),
      reason: z.string().nullable(),
      policyCitation: z.string().nullable(),
      requested: z.array(changeItem),
      createdAt: z.date(),
    }),
  ),
});

export const assignBody = z.strictObject({});
export const assignResponse = z.object({
  applicationId: z.uuid(),
  status: z.enum(PARK_APPLICATION_STATUSES),
  ownerUserId: z.uuid().nullable(),
});

const reason = z.string().max(1000).optional();
const policyCitation = z.string().trim().min(1).max(200);

export const reasonBody = z.strictObject({ reason });
export const confirmAuthorityResponse = z.object({ applicationId: z.uuid(), confirmedAt: z.date() });

export const approveBody = z.strictObject({ reason, policyCitation });
export const rejectBody = z.strictObject({ reason, policyCitation });
export const requestChangesBody = z.strictObject({
  reason,
  policyCitation,
  requested: z
    .array(
      z.strictObject({
        kind: z.enum(['DOCUMENT', 'FIELD']),
        key: z.string().min(1).max(64),
        note: z.string().trim().min(1).max(500).optional(),
      }),
    )
    .min(1)
    .max(20),
});

export const decisionResponse = z.object({
  applicationId: z.uuid(),
  status: z.enum(PARK_APPLICATION_STATUSES),
  hubId: z.uuid().optional(),
  hubCode: z.string().optional(),
});

export const documentViewResponse = z.object({
  docType: z.enum(DOCUMENT_TYPES),
  slot: z.number().int(),
  label: z.string(),
  /** A short-lived signed link. Treat it as a secret: anyone holding it can fetch the bytes until it expires. */
  url: z.string(),
  expiresAt: z.date().nullable(),
  contentType: z.string(),
});

// --- hubs (OP-09, TO-PA4) -------------------------------------------------------------------------

export const hubsQuery = pageRequestSchema.extend({
  status: z.enum(HUB_STATUSES).optional(),
  operatingState: z.enum(OPERATING_STATES).optional(),
  cityId: z.uuid().optional(),
  stateId: z.uuid().optional(),
  q: z.string().trim().min(1).max(100).optional(),
});

const hubItem = z.object({
  id: z.uuid(),
  code: z.string(),
  name: z.string(),
  operatorName: z.string(),
  cityId: z.uuid(),
  cityName: z.string().nullable(),
  stateName: z.string().nullable(),
  status: z.enum(HUB_STATUSES),
  operatingState: z.enum(OPERATING_STATES),
  verifiedAt: z.date().nullable(),
  reviewDueAt: z.date().nullable(),
  primaryAgent: z.object({ userId: z.uuid(), publicId: z.string(), status: z.string() }).nullable(),
  createdAt: z.date(),
});
export const hubsResponse = pagedSchema(hubItem);

export const hubDetailResponse = hubItem.extend({
  branch: z.string(),
  addressLine: z.string(),
  landmark: z.string().nullable(),
  operatingHours: z.string().nullable(),
  applicationId: z.uuid().nullable(),
  agents: z.array(
    z.object({
      id: z.uuid(),
      userId: z.uuid(),
      publicId: z.string(),
      username: z.string().nullable(),
      verificationLevelName: z.string(),
      roleLabel: z.string(),
      status: z.string(),
      canReceive: z.boolean(),
      canInspect: z.boolean(),
      canRelease: z.boolean(),
      canAddStaff: z.boolean(),
      grantedAt: z.date(),
    }),
  ),
  history: z.array(
    z.object({
      action: z.enum(LIFECYCLE_ACTIONS),
      actorUserId: z.uuid().nullable(),
      reason: z.string(),
      detail: z.string().nullable(),
      createdAt: z.date(),
    }),
  ),
});

export const lifecycleBody = z.strictObject({ reason });

/** TO-PA5's "clear for another attempt" (F-062). The reason is the sentence the parties' timelines carry. */
export const clearExceptionBody = z.strictObject({ reason });
export const clearExceptionResponse = z.object({
  parcelId: z.uuid(),
  status: z.enum(PARCEL_STATUSES),
  resumedStatus: z.enum(PARCEL_STATUSES),
  cleared: z.boolean(),
});
export const reverifyBody = z.strictObject({ reason, reviewDueAt: z.coerce.date().optional() });
export const changePrimaryBody = z.strictObject({ reason, newPrimaryUserId: z.uuid() });
export const lifecycleResponse = z.object({
  hubId: z.uuid(),
  code: z.string(),
  status: z.enum(HUB_STATUSES),
  operatingState: z.enum(OPERATING_STATES),
  reviewDueAt: z.date().nullable(),
  primaryAgentUserId: z.uuid().optional(),
});

// --- agent (T-092) -----------------------------------------------------------------------------
//
// Nothing here names a hub. The hub a custody call acts on is resolved from the parcel and the
// caller's own assignments (design §7.3), so there is no field for a client to put one in — the
// shape of the request is itself part of the control.

export const parcelIdParams = z.object({ id: z.uuid() });

/** The parcel and the file its own evidence ticket issued. */
export const evidenceFinalizeParams = z.object({ id: z.uuid(), fileId: z.uuid() });

/** Four digits. A PIN with a letter in it is a typo, not an attempt, so it fails validation. */
const pinField = z
  .string()
  .trim()
  .regex(new RegExp(`^[0-9]{${String(PIN_DIGITS)}}$`), `must be ${String(PIN_DIGITS)} digits`);

const note = z.string().trim().min(1).max(500);

export const arrivalBody = z.strictObject({
  /** A trade code (`KMT-7398512-NG`) or the waybill on the courier's sticker. */
  reference: z.string().trim().min(3).max(64),
  pin: pinField.optional(),
  sealState: z.enum(SEAL_STATES).optional(),
  photoFileId: z.uuid().optional(),
});

export const inspectionBody = z.strictObject({
  sealState: z.enum(SEAL_STATES),
  /** A photograph is not optional: it is the evidence a custody dispute turns on (§7.4.5). */
  photoFileId: z.uuid(),
  note: note.optional(),
});

export const dispatchBody = z.strictObject({
  transitCarrier: z.string().trim().min(1).max(200),
  driverPhone: phone,
  vehiclePlate: z.string().trim().min(1).max(20),
  waybill: z.string().trim().min(1).max(64).optional(),
});

export const releaseBody = z.strictObject({ pin: pinField });

export const incidentBody = z.strictObject({
  note,
  photoFileId: z.uuid().optional(),
});

export const evidenceTicketBody = z.strictObject({
  contentType: z.enum(['image/jpeg', 'image/png', 'image/webp']),
});

const hubSummary = z.object({
  id: z.uuid(),
  code: z.string(),
  name: z.string(),
  branch: z.string(),
  addressLine: z.string(),
  landmark: z.string().nullable(),
  operatingHours: z.string().nullable(),
  status: z.enum(HUB_STATUSES),
  operatingState: z.enum(OPERATING_STATES),
});

const assignmentItem = z.object({
  hub: hubSummary,
  roleLabel: z.enum(['PRIMARY_AGENT', 'STAFF']),
  canReceive: z.boolean(),
  canInspect: z.boolean(),
  canRelease: z.boolean(),
  canAddStaff: z.boolean(),
});

export const myHubsResponse = pagedSchema(assignmentItem);

/**
 * What an agent sees of a parcel. No price, no fee, no payout (C23) — and no PIN: an agent checks a
 * PIN, they never read one.
 */
const parcelItem = z.object({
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
  createdAt: z.date(),
  updatedAt: z.date(),
});

export const parcelsQuery = pageRequestSchema.extend({
  status: z.enum(PARCEL_STATUSES).optional(),
});

export const parcelsResponse = pagedSchema(parcelItem);

const pinState = z.object({
  issued: z.boolean(),
  verified: z.boolean(),
  locked: z.boolean(),
  attemptsRemaining: z.number().int().min(0),
});

export const parcelDetailResponse = parcelItem.extend({
  hub: hubSummary,
  /** Whether each leg's PIN is still usable. Never the digits. */
  pins: z.object({ DROPOFF: pinState, PICKUP: pinState }),
});

export const custodyEventsQuery = pageRequestSchema;

/** PE1: the handover log, for one of the caller's hubs or all of them. No money anywhere in it (C23). */
export const handoversQuery = pageRequestSchema.extend({ hubId: z.uuid().optional() });

export const handoversResponse = pagedSchema(
  z.object({
    parcelId: z.uuid(),
    tradeCode: z.string().nullable(),
    hubId: z.uuid(),
    releasedAt: z.date(),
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

/** Display only (C23, design §7.7): cash to the agent at pickup, never through Komtru. */
export const cashHandlingFeeResponse = z.object({
  currency: z.string(),
  minMinor: z.string(),
  maxMinor: z.string(),
  rangeLabel: z.string(),
  paidTo: z.literal('AGENT_IN_CASH'),
  throughKomtru: z.literal(false),
  notice: z.string(),
});

export const custodyEventsResponse = pagedSchema(
  z.object({
    id: z.uuid(),
    kind: z.enum(CUSTODY_EVENT_KINDS),
    sealState: z.enum(SEAL_STATES).nullable(),
    photoFileId: z.uuid().nullable(),
    hubId: z.uuid(),
    actorAgentId: z.uuid().nullable(),
    detail: z.record(z.string(), z.unknown()),
    occurredAt: z.date(),
  }),
);

export const arrivalResponse = z.object({
  parcelId: z.uuid(),
  status: z.enum(PARCEL_STATUSES),
  leg: z.enum(['SOURCE', 'DESTINATION']),
  hubId: z.uuid(),
  replayed: z.boolean(),
  /**
   * True when this hub is where the buyer collects, so the app knows to expect a PICKUP next
   * instead of a dispatch. A same-hub trade arrives on the SOURCE leg and is still final, so the
   * leg alone cannot answer this.
   */
  finalHub: z.boolean(),
  /** Set when the arrival opened a custody case — a damaged or tampered seal. */
  caseId: z.uuid().nullable(),
});

export const custodyActionResponse = z.object({
  parcelId: z.uuid(),
  status: z.enum(PARCEL_STATUSES),
  hubId: z.uuid(),
  replayed: z.boolean(),
  /** Set when the action opened or joined a custody case (an exception, a bad seal). */
  caseId: z.uuid().nullable(),
});

export const evidenceFinalizeResponse = z.object({
  fileId: z.uuid(),
  hubId: z.uuid(),
  /** RECONCILING while the job checks with the provider; READY once it has, or on a repeat. */
  uploadState: z.string(),
});

export const evidenceTicketResponse = z.object({
  fileId: z.uuid(),
  hubId: z.uuid(),
  cloudName: z.string(),
  uploadUrl: z.url(),
  params: z.record(z.string(), z.string()),
  maxBytes: z.number().int(),
  expiresAt: z.date(),
});

// --- coverage (T-093, design §7.8) ---------------------------------------------------------

export const coverageQuery = pageRequestSchema;

export const cityHubsParams = z.object({ cityId: z.uuid() });

export const coverageResponse = pagedSchema(
  z.object({
    cityId: z.uuid(),
    cityName: z.string(),
    stateId: z.uuid(),
    stateName: z.string(),
    /** How many hubs stand behind the answer. Never who works at them (C23 and §7.3). */
    hubCount: z.number().int().min(1),
  }),
);

/** A hub as a seller choosing one sees it: where it is and when it is open. No money, no people. */
export const cityHubsResponse = pagedSchema(
  z.object({
    id: z.uuid(),
    code: z.string(),
    name: z.string(),
    branch: z.string(),
    cityId: z.uuid(),
    addressLine: z.string(),
    landmark: z.string().nullable(),
    operatingHours: z.string().nullable(),
  }),
);
