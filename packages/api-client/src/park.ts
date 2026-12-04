// The Park hub onboarding endpoints (F-060): the applicant's half (PH1 to PH6, PA7, PA8, T-130) and TrustOps'
// (OP-07 to OP-09, T-147). Mirrors `apps/backend-api/src/modules/park/http/validations.ts` field for field;
// dates arrive as ISO strings.
//
// There is no bank, account or payout field anywhere here: hubs are never paid through Komtru, the agent
// collects the cash handling fee from the buyer (design C23).
//
// Permissions (T-037 catalogue), which the console mirrors and the backend enforces:
//   park.view     the queue, the count, one application and its evidence, the hubs and one hub
//   park.manage   take an application, confirm its authority evidence, decide it, register a hub on someone's
//                 behalf, and every hub lifecycle action
import { pagedSchema } from '@komtru/shared-types';
import { z } from 'zod';
import { CASE_ADVISORY_LABEL } from './cases.js';
import { defineEndpoint } from './contracts.js';

const iso = z.iso.datetime();

const pageQuery = z.object({
  page: z.int().min(1).optional(),
  limit: z.int().min(1).max(100).optional(),
});

export const PARK_APPLICATION_STATUSES = [
  'DRAFT',
  'SUBMITTED',
  'IN_REVIEW',
  'CHANGES_REQUESTED',
  'APPROVED',
  'REJECTED',
] as const;
export type ParkApplicationStatus = (typeof PARK_APPLICATION_STATUSES)[number];

/** PH2's ID upload and PH3's authorization grid (up to three files). */
export const PARK_DOCUMENT_TYPES = ['IDENTITY_DOCUMENT', 'AUTHORIZATION_EVIDENCE'] as const;
export type ParkDocumentType = (typeof PARK_DOCUMENT_TYPES)[number];
export const PARK_MAX_SLOTS: Record<ParkDocumentType, number> = {
  IDENTITY_DOCUMENT: 1,
  AUTHORIZATION_EVIDENCE: 3,
};

/** What a changes-requested decision can name: a document, or a field on the form. */
export const PARK_FORM_FIELDS = [
  'operatorName',
  'branchName',
  'addressLine',
  'stateId',
  'cityId',
  'contactPhone',
  'applicantFullName',
  'landmark',
  'operatingHours',
] as const;
export type ParkFormField = (typeof PARK_FORM_FIELDS)[number];

export const PARK_HUB_STATUSES = ['PENDING', 'ACTIVE', 'SUSPENDED'] as const;
export type ParkHubStatus = (typeof PARK_HUB_STATUSES)[number];
export const PARK_OPERATING_STATES = ['OPEN', 'CLOSED', 'FULL', 'UNABLE_TO_RECEIVE'] as const;
export type ParkOperatingState = (typeof PARK_OPERATING_STATES)[number];
export const PARK_LIFECYCLE_ACTIONS = [
  'ACTIVATED',
  'SUSPENDED',
  'REINSTATED',
  'REVERIFICATION_REQUESTED',
  'PRIMARY_AGENT_CHANGED',
  'CLOSED',
  'REOPENED',
] as const;

const changeItemSchema = z.object({
  kind: z.enum(['DOCUMENT', 'FIELD']),
  key: z.string(),
  note: z.string().optional(),
});
export type ParkChangeItem = z.infer<typeof changeItemSchema>;

// --- applicant ---------------------------------------------------------------------------------

export const parkApplicationSchema = z.object({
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
  /** The state and city named, so the review step and the status screen need no second call. */
  location: z.object({ stateName: z.string(), cityName: z.string() }).nullable(),
  documents: z.array(
    z.object({
      docType: z.enum(PARK_DOCUMENT_TYPES),
      slot: z.number().int(),
      label: z.string(),
      fileId: z.uuid(),
    }),
  ),
  changesRequested: z.array(changeItemSchema),
  /** The last decision, in the words staff wrote for the applicant. Never the policy citation. */
  lastDecision: z.object({ outcome: z.string(), reason: z.string(), decidedAt: iso }).nullable(),
  /** Set once approved: the hub the applicant now runs. */
  hub: z.object({ id: z.uuid(), code: z.string() }).nullable(),
  canEdit: z.boolean(),
  submissionCount: z.number().int(),
  submittedAt: iso.nullable(),
  decidedAt: iso.nullable(),
  createdAt: iso,
});
export type ParkApplication = z.infer<typeof parkApplicationSchema>;

const applicationParams = z.object({ id: z.uuid() });

const phone = z
  .string()
  .trim()
  .regex(/^\+?[0-9][0-9 ()-]{6,19}$/, 'must be a phone number');

const draftFields = {
  operatorName: z.string().trim().min(1).max(200).optional(),
  branchName: z.string().trim().min(1).max(200).optional(),
  addressLine: z.string().trim().min(1).max(300).optional(),
  landmark: z.string().trim().max(200).optional(),
  stateId: z.uuid().optional(),
  cityId: z.uuid().optional(),
  operatingHours: z.string().trim().max(200).optional(),
  contactPhone: phone.optional(),
  applicantFullName: z.string().trim().min(1).max(200).optional(),
  /** Each one replaces the file in its slot. */
  documents: z
    .array(
      z.strictObject({
        docType: z.enum(PARK_DOCUMENT_TYPES),
        slot: z.number().int().min(1).max(3).optional(),
        fileId: z.uuid(),
      }),
    )
    .max(4)
    .optional(),
  /** Slots to empty: the PH3 grid's remove. */
  removeDocuments: z
    .array(z.strictObject({ docType: z.enum(PARK_DOCUMENT_TYPES), slot: z.number().int().min(1).max(3) }))
    .max(4)
    .optional(),
};

/** `null` before the person has started an application. */
// --- coverage, for the ship step (F-062, T-093, design §7.8) ------------------------------------
//
// A city is served when it has an active, open hub with at least one agent who may receive and one who may
// release. Both reads are CONSUMER: the seller choosing a hub is the one who needs them. No money and nobody's
// name — a party learns the address and the hours, never who works there (C23, §7.3).

export const parkCoverageCitySchema = z.object({
  cityId: z.uuid(),
  cityName: z.string(),
  stateId: z.uuid(),
  stateName: z.string(),
  /** How many hubs stand behind the answer. */
  hubCount: z.number().int().min(1),
});
export type ParkCoverageCity = z.infer<typeof parkCoverageCitySchema>;

export const parkCoverageHubSchema = z.object({
  id: z.uuid(),
  code: z.string(),
  name: z.string(),
  branch: z.string(),
  cityId: z.uuid(),
  addressLine: z.string(),
  landmark: z.string().nullable(),
  operatingHours: z.string().nullable(),
});
export type ParkCoverageHub = z.infer<typeof parkCoverageHubSchema>;

/** Every city Park can carry a parcel for today. */
export const getParkCoverage = defineEndpoint({
  method: 'get',
  path: '/park/coverage',
  scope: 'CONSUMER',
  paginated: 'page',
  schema: { query: pageQuery, response: pagedSchema(parkCoverageCitySchema) },
});

/** The hubs in one city a seller may choose between. Empty when the city is not served. */
export const listParkCityHubs = defineEndpoint({
  method: 'get',
  path: '/park/coverage/cities/:cityId/hubs',
  scope: 'CONSUMER',
  paginated: 'page',
  schema: {
    params: z.object({ cityId: z.uuid() }),
    query: pageQuery,
    response: pagedSchema(parkCoverageHubSchema),
  },
});

export const getMyParkApplication = defineEndpoint({
  method: 'get',
  path: '/park/applications/me',
  scope: 'CONSUMER',
  schema: { response: parkApplicationSchema.nullable() },
});

export const saveParkDraft = defineEndpoint({
  method: 'put',
  path: '/park/applications/me',
  scope: 'CONSUMER',
  retryable: true,
  schema: { body: z.strictObject(draftFields), response: parkApplicationSchema },
});

/** 422 without identity evidence and without authorization evidence; the field errors name what is missing. */
export const submitParkApplication = defineEndpoint({
  method: 'post',
  path: '/park/applications/:id/submit',
  scope: 'CONSUMER',
  retryable: true,
  schema: { params: applicationParams, body: z.strictObject({}), response: parkApplicationSchema },
});

export const resubmitParkApplication = defineEndpoint({
  method: 'post',
  path: '/park/applications/:id/resubmit',
  scope: 'CONSUMER',
  retryable: true,
  schema: { params: applicationParams, body: z.strictObject({}), response: parkApplicationSchema },
});

// --- staff: applications (OP-07, OP-08) --------------------------------------------------------

export const parkQueueItemSchema = z.object({
  applicationId: z.uuid(),
  caseId: z.uuid(),
  caseNumber: z.string(),
  caseState: z.string(),
  priority: z.string(),
  slaStartedAt: iso,
  slaDueAt: iso,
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
  submittedAt: iso.nullable(),
});
export type ParkQueueItem = z.infer<typeof parkQueueItemSchema>;

export const PARK_UNRESOLVED_CHECKS = ['IDENTITY', 'AUTHORITY', 'HUB_DETAILS', 'DUPLICATE_HUB'] as const;
export type ParkUnresolvedCheck = (typeof PARK_UNRESOLVED_CHECKS)[number];

export const parkEvidenceSchema = z.object({
  identity: z.object({ level: z.number().int(), verified: z.boolean(), documentSubmitted: z.boolean() }),
  authority: z.object({
    evidenceSubmitted: z.boolean(),
    evidenceCount: z.number().int(),
    confirmed: z.boolean(),
    confirmedAt: iso.nullable(),
  }),
  hubDetails: z.object({
    complete: z.boolean(),
    duplicateOf: z.string().nullable(),
    cityActive: z.boolean(),
  }),
  documents: z.object({ present: z.array(z.string()), missing: z.array(z.string()), complete: z.boolean() }),
});
export type ParkEvidence = z.infer<typeof parkEvidenceSchema>;

export const parkApplicationDetailSchema = parkQueueItemSchema.extend({
  form: z.object({
    operatorName: z.string().nullable(),
    branchName: z.string().nullable(),
    addressLine: z.string().nullable(),
    landmark: z.string().nullable(),
    operatingHours: z.string().nullable(),
    contactPhone: z.string().nullable(),
    applicantFullName: z.string().nullable(),
  }),
  /** Listed, never signed: a document is signed, and the view logged, when a person asks (`getParkDocument`). */
  documents: z.array(
    z.object({
      docType: z.enum(PARK_DOCUMENT_TYPES),
      slot: z.number().int(),
      label: z.string(),
      contentType: z.string().nullable(),
      /** False once the application is decided or with the applicant: reviewers' access ends with the decision. */
      viewable: z.boolean(),
    }),
  ),
  evidence: parkEvidenceSchema,
  /** What still blocks an approval. */
  unresolved: z.array(z.enum(PARK_UNRESOLVED_CHECKS)),
  advisory: z.object({
    label: z.literal(CASE_ADVISORY_LABEL),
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
    memberSince: iso,
    trades: z.object({ total: z.number().int(), completed: z.number().int() }),
  }),
  registeredByUserId: z.uuid().nullable(),
  changesRequested: z.array(changeItemSchema),
  history: z.array(
    z.object({
      fromStatus: z.enum(PARK_APPLICATION_STATUSES).nullable(),
      toStatus: z.enum(PARK_APPLICATION_STATUSES),
      actorType: z.string(),
      actorUserId: z.uuid().nullable(),
      reason: z.string().nullable(),
      policyCitation: z.string().nullable(),
      requested: z.array(changeItemSchema),
      createdAt: iso,
    }),
  ),
});
export type ParkApplicationDetail = z.infer<typeof parkApplicationDetailSchema>;

export const listParkApplications = defineEndpoint({
  method: 'get',
  path: '/admin/park/applications',
  scope: 'STAFF',
  paginated: 'page',
  schema: {
    query: pageQuery.extend({
      status: z.enum(PARK_APPLICATION_STATUSES).optional(),
      cityId: z.uuid().optional(),
      stateId: z.uuid().optional(),
      show: z.enum(['open', 'all']).optional(),
    }),
    response: pagedSchema(parkQueueItemSchema),
  },
});

export const countParkApplications = defineEndpoint({
  method: 'get',
  path: '/admin/park/applications/count',
  scope: 'STAFF',
  schema: { response: z.object({ awaitingReview: z.number().int() }) },
});

export const getParkApplication = defineEndpoint({
  method: 'get',
  path: '/admin/park/applications/:id',
  scope: 'STAFF',
  schema: { params: applicationParams, response: parkApplicationDetailSchema },
});

/**
 * One document, signed for the caller and written to the access log. The link is a bearer link, good for a
 * few minutes; it is drawn inline and never offered as a link to open elsewhere.
 */
export const getParkDocument = defineEndpoint({
  method: 'get',
  path: '/admin/park/applications/:id/documents/:docType/:slot',
  scope: 'STAFF',
  schema: {
    params: z.object({
      id: z.uuid(),
      docType: z.enum(PARK_DOCUMENT_TYPES),
      slot: z.coerce.number().int().min(1).max(3),
    }),
    response: z.object({
      docType: z.enum(PARK_DOCUMENT_TYPES),
      slot: z.number().int(),
      label: z.string(),
      url: z.string(),
      expiresAt: iso.nullable(),
      contentType: z.string(),
    }),
  },
});

export const assignParkApplication = defineEndpoint({
  method: 'post',
  path: '/admin/park/applications/:id/assign',
  scope: 'STAFF',
  retryable: true,
  schema: {
    params: applicationParams,
    body: z.strictObject({}),
    response: z.object({
      applicationId: z.uuid(),
      status: z.enum(PARK_APPLICATION_STATUSES),
      ownerUserId: z.uuid().nullable(),
    }),
  },
});

const reason = z.string().max(1000).optional();
const policyCitation = z.string().trim().min(1).max(200);

/** The reviewer's own check that the proof of authorization is genuine. An approval is refused without it. */
export const confirmParkAuthority = defineEndpoint({
  method: 'post',
  path: '/admin/park/applications/:id/confirm-authority',
  scope: 'STAFF',
  retryable: true,
  schema: {
    params: applicationParams,
    body: z.strictObject({ reason }),
    response: z.object({ applicationId: z.uuid(), confirmedAt: iso }),
  },
});

const decisionResponse = z.object({
  applicationId: z.uuid(),
  status: z.enum(PARK_APPLICATION_STATUSES),
  hubId: z.uuid().optional(),
  hubCode: z.string().optional(),
});

/** Activation in one transaction. 409 with `unresolved` while any check is open. */
export const approveParkApplication = defineEndpoint({
  method: 'post',
  path: '/admin/park/applications/:id/approve',
  scope: 'STAFF',
  retryable: true,
  schema: {
    params: applicationParams,
    body: z.strictObject({ reason, policyCitation }),
    response: decisionResponse,
  },
});

export const requestParkChanges = defineEndpoint({
  method: 'post',
  path: '/admin/park/applications/:id/request-changes',
  scope: 'STAFF',
  retryable: true,
  schema: {
    params: applicationParams,
    body: z.strictObject({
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
    }),
    response: decisionResponse,
  },
});

export const rejectParkApplication = defineEndpoint({
  method: 'post',
  path: '/admin/park/applications/:id/reject',
  scope: 'STAFF',
  retryable: true,
  schema: {
    params: applicationParams,
    body: z.strictObject({ reason, policyCitation }),
    response: decisionResponse,
  },
});

// --- staff: registering a hub for an agent (TrustOps-led, park.manage) --------------------------

/**
 * TrustOps starts a draft for an existing agent account and fills it in. The draft belongs to the registering
 * staff member until they submit it; the agent's own routes refuse it until then. The reply is the applicant's
 * view of the application.
 */
export const registerParkHub = defineEndpoint({
  method: 'post',
  path: '/admin/park/registrations',
  scope: 'STAFF',
  retryable: true,
  schema: {
    body: z.strictObject({ agentUserId: z.uuid(), ...draftFields }),
    response: parkApplicationSchema,
  },
});

export const saveParkRegistration = defineEndpoint({
  method: 'put',
  path: '/admin/park/registrations/:id',
  scope: 'STAFF',
  retryable: true,
  schema: { params: applicationParams, body: z.strictObject(draftFields), response: parkApplicationSchema },
});

export const submitParkRegistration = defineEndpoint({
  method: 'post',
  path: '/admin/park/registrations/:id/submit',
  scope: 'STAFF',
  retryable: true,
  schema: { params: applicationParams, body: z.strictObject({}), response: parkApplicationSchema },
});

// --- staff: hubs (OP-09) -----------------------------------------------------------------------

export const parkHubItemSchema = z.object({
  id: z.uuid(),
  code: z.string(),
  name: z.string(),
  operatorName: z.string(),
  cityId: z.uuid(),
  cityName: z.string().nullable(),
  stateName: z.string().nullable(),
  status: z.enum(PARK_HUB_STATUSES),
  operatingState: z.enum(PARK_OPERATING_STATES),
  verifiedAt: iso.nullable(),
  reviewDueAt: iso.nullable(),
  primaryAgent: z.object({ userId: z.uuid(), publicId: z.string(), status: z.string() }).nullable(),
  createdAt: iso,
});
export type ParkHubItem = z.infer<typeof parkHubItemSchema>;

export const parkHubDetailSchema = parkHubItemSchema.extend({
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
      grantedAt: iso,
    }),
  ),
  history: z.array(
    z.object({
      action: z.enum(PARK_LIFECYCLE_ACTIONS),
      actorUserId: z.uuid().nullable(),
      reason: z.string(),
      detail: z.string().nullable(),
      createdAt: iso,
    }),
  ),
});
export type ParkHubDetail = z.infer<typeof parkHubDetailSchema>;

export const listParkHubs = defineEndpoint({
  method: 'get',
  path: '/admin/park/hubs',
  scope: 'STAFF',
  paginated: 'page',
  schema: {
    query: pageQuery.extend({
      status: z.enum(PARK_HUB_STATUSES).optional(),
      operatingState: z.enum(PARK_OPERATING_STATES).optional(),
      cityId: z.uuid().optional(),
      stateId: z.uuid().optional(),
      q: z.string().trim().min(1).max(100).optional(),
    }),
    response: pagedSchema(parkHubItemSchema),
  },
});

export const getParkHub = defineEndpoint({
  method: 'get',
  path: '/admin/park/hubs/:id',
  scope: 'STAFF',
  schema: { params: z.object({ id: z.uuid() }), response: parkHubDetailSchema },
});

const lifecycleResponse = z.object({
  hubId: z.uuid(),
  code: z.string(),
  status: z.enum(PARK_HUB_STATUSES),
  operatingState: z.enum(PARK_OPERATING_STATES),
  reviewDueAt: iso.nullable(),
  primaryAgentUserId: z.uuid().optional(),
});

const lifecycleEndpoint = (action: 'suspend' | 'reinstate' | 'close' | 'reopen') =>
  defineEndpoint({
    method: 'post',
    path: `/admin/park/hubs/:id/${action}`,
    scope: 'STAFF',
    retryable: true,
    schema: {
      params: z.object({ id: z.uuid() }),
      body: z.strictObject({ reason }),
      response: lifecycleResponse,
    },
  });

/** Every lifecycle action needs a reason, in the body or in `X-Admin-Reason`. */
export const suspendParkHub = lifecycleEndpoint('suspend');
export const reinstateParkHub = lifecycleEndpoint('reinstate');
export const closeParkHub = lifecycleEndpoint('close');
export const reopenParkHub = lifecycleEndpoint('reopen');

export const reverifyParkHub = defineEndpoint({
  method: 'post',
  path: '/admin/park/hubs/:id/reverify',
  scope: 'STAFF',
  retryable: true,
  schema: {
    params: z.object({ id: z.uuid() }),
    body: z.strictObject({ reason, reviewDueAt: z.iso.datetime().optional() }),
    response: lifecycleResponse,
  },
});

export const changeParkPrimaryAgent = defineEndpoint({
  method: 'post',
  path: '/admin/park/hubs/:id/change-primary',
  scope: 'STAFF',
  retryable: true,
  schema: {
    params: z.object({ id: z.uuid() }),
    body: z.strictObject({ reason, newPrimaryUserId: z.uuid() }),
    response: lifecycleResponse,
  },
});
