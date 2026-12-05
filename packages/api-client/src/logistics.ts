// The logistics endpoints (F-065, m2 §5): the partner portal's own (`logistics-ops`, LOGISTICS scope)
// and the staff ones the TrustOps console's Logistics tab will call (STAFF, `logistics.manage`).
//
// No portal endpoint takes a company id. The backend derives the company from the session, and these
// contracts do not offer a way to say otherwise.
import {
  packageAdvanceTargetSchema,
  packageContactSchema,
  packageContactStepSchema,
  packageDisclosureLevelSchema,
  packageItemSchema,
  packagePlaceSchema,
  packageStatusSchema,
  pagedSchema,
} from '@komtru/shared-types';
import { z } from 'zod';
import { defineEndpoint } from './contracts.js';

export const LOGISTICS_ROLES = ['ADMIN', 'OPERATOR'] as const;
export type LogisticsRole = (typeof LOGISTICS_ROLES)[number];

export const LOGISTICS_MEMBER_STATUSES = ['INVITED', 'ACTIVE', 'REMOVED'] as const;
export const LOGISTICS_INVITATION_STATUSES = ['PENDING', 'ACCEPTED', 'CANCELLED', 'EXPIRED'] as const;

export const logisticsCompanySchema = z.object({
  id: z.uuid(),
  name: z.string(),
  status: z.enum(['ENABLED', 'DISABLED']),
  /** Park, the one default company. Its agents work in the Park app, not this portal. */
  isDefault: z.boolean(),
  createdAt: z.string(),
});
export type LogisticsCompany = z.infer<typeof logisticsCompanySchema>;

export const logisticsMemberSchema = z.object({
  id: z.uuid(),
  name: z.string().nullable(),
  contactMasked: z.string().nullable(),
  role: z.enum(LOGISTICS_ROLES),
  /** INVITED: has a Komtru account, has not signed in to the portal yet. */
  status: z.enum(LOGISTICS_MEMBER_STATUSES),
  invitedAt: z.string(),
  acceptedAt: z.string().nullable(),
  removedAt: z.string().nullable(),
});
export type LogisticsMember = z.infer<typeof logisticsMemberSchema>;

/** An invitation to an address no Komtru account has proved yet. */
export const logisticsInvitationSchema = z.object({
  id: z.uuid(),
  role: z.enum(LOGISTICS_ROLES),
  channel: z.enum(['EMAIL', 'PHONE']),
  contactMasked: z.string(),
  status: z.enum(LOGISTICS_INVITATION_STATUSES),
  invitedAt: z.string(),
  expiresAt: z.string(),
});
export type LogisticsInvitation = z.infer<typeof logisticsInvitationSchema>;

export const logisticsInviteOutcomeSchema = z.discriminatedUnion('outcome', [
  z.object({ outcome: z.literal('LINKED'), member: logisticsMemberSchema }),
  z.object({ outcome: z.literal('PENDING'), invitation: logisticsInvitationSchema }),
]);
export type LogisticsInviteOutcome = z.infer<typeof logisticsInviteOutcomeSchema>;

const pageQuery = z.object({
  page: z.number().int().min(1).optional(),
  limit: z.number().int().min(1).max(100).optional(),
});
const idParams = z.object({ id: z.uuid() });

// ── Portal (LOGISTICS) ───────────────────────────────────────────────────────────────────────────

export const getLogisticsMe = defineEndpoint({
  method: 'get',
  path: '/logistics/me',
  scope: 'LOGISTICS',
  schema: {
    response: z.object({
      company: logisticsCompanySchema,
      member: z.object({ id: z.uuid(), role: z.enum(LOGISTICS_ROLES) }),
    }),
  },
});
export type LogisticsMe = z.infer<(typeof getLogisticsMe)['schema']['response']>;

export const listLogisticsMembers = defineEndpoint({
  method: 'get',
  path: '/logistics/members',
  scope: 'LOGISTICS',
  paginated: 'page',
  schema: {
    query: pageQuery.extend({ status: z.enum(LOGISTICS_MEMBER_STATUSES).optional() }),
    response: pagedSchema(logisticsMemberSchema),
  },
});

export const inviteLogisticsMember = defineEndpoint({
  method: 'post',
  path: '/logistics/members',
  scope: 'LOGISTICS',
  retryable: true,
  schema: {
    body: z.union([
      z.strictObject({ email: z.string().min(3).max(254), role: z.enum(LOGISTICS_ROLES) }),
      z.strictObject({ phone: z.string().min(5).max(32), role: z.enum(LOGISTICS_ROLES) }),
    ]),
    response: logisticsInviteOutcomeSchema,
  },
});

export const updateLogisticsMember = defineEndpoint({
  method: 'patch',
  path: '/logistics/members/:id',
  scope: 'LOGISTICS',
  schema: {
    params: idParams,
    body: z.union([
      z.strictObject({ role: z.enum(LOGISTICS_ROLES) }),
      z.strictObject({ status: z.literal('REMOVED') }),
    ]),
    response: logisticsMemberSchema,
  },
});

export const listLogisticsInvitations = defineEndpoint({
  method: 'get',
  path: '/logistics/invitations',
  scope: 'LOGISTICS',
  paginated: 'page',
  schema: {
    query: pageQuery.extend({ status: z.enum(LOGISTICS_INVITATION_STATUSES).optional() }),
    response: pagedSchema(logisticsInvitationSchema),
  },
});

export const cancelLogisticsInvitation = defineEndpoint({
  method: 'delete',
  path: '/logistics/invitations/:id',
  scope: 'LOGISTICS',
  schema: { params: idParams, response: logisticsInvitationSchema },
});

// ── Staff (STAFF, logistics.manage) ──────────────────────────────────────────────────────────────

const contact = z.union([
  z.strictObject({ email: z.string().min(3).max(254) }),
  z.strictObject({ phone: z.string().min(5).max(32) }),
]);

export const onboardLogisticsCompany = defineEndpoint({
  method: 'post',
  path: '/admin/logistics/companies',
  scope: 'STAFF',
  retryable: true,
  schema: {
    body: z.strictObject({ name: z.string().min(2).max(120), initialPoc: contact }),
    response: z.discriminatedUnion('outcome', [
      z.object({
        company: logisticsCompanySchema,
        outcome: z.literal('LINKED'),
        member: logisticsMemberSchema,
      }),
      z.object({
        company: logisticsCompanySchema,
        outcome: z.literal('PENDING'),
        invitation: logisticsInvitationSchema,
      }),
    ]),
  },
});

export const listLogisticsCompanies = defineEndpoint({
  method: 'get',
  path: '/admin/logistics/companies',
  scope: 'STAFF',
  paginated: 'page',
  schema: {
    query: pageQuery.extend({ status: z.enum(['ENABLED', 'DISABLED']).optional() }),
    response: pagedSchema(logisticsCompanySchema),
  },
});

export const updateLogisticsCompany = defineEndpoint({
  method: 'patch',
  path: '/admin/logistics/companies/:id',
  scope: 'STAFF',
  schema: {
    params: idParams,
    body: z.strictObject({
      name: z.string().min(2).max(120).optional(),
      status: z.enum(['ENABLED', 'DISABLED']).optional(),
    }),
    response: logisticsCompanySchema,
  },
});

export const listLogisticsCompanyMembers = defineEndpoint({
  method: 'get',
  path: '/admin/logistics/companies/:id/members',
  scope: 'STAFF',
  paginated: 'page',
  schema: {
    params: idParams,
    query: pageQuery.extend({ status: z.enum(LOGISTICS_MEMBER_STATUSES).optional() }),
    response: pagedSchema(logisticsMemberSchema),
  },
});

// ── Packages (T-087, m2 §5a and §5b) ─────────────────────────────────────────────────────────────

/**
 * A package as either surface reads it (owner decision, 2026-12-05).
 *
 * Two levels, named by `disclosure`:
 *
 *   * `BOARD` — the package is still `REQUESTED` (or was refused). A company deciding whether to
 *     take the job sees the **city** at each end and the **item size**, and nothing that names
 *     anybody: `streetLine`, `landmark`, `firstName` and the item description are all null.
 *   * `WORKING` — the company has accepted. Both addresses, a short item description and each
 *     party's **first name**, which is the whole of what was decided: never a surname, never a
 *     name taken from identity's KYC record.
 *
 * **There is no phone number here at any level, and no field for one.** Numbers are answered one
 * step at a time by `revealLogisticsPackageContact`, and only while the courier is on that step.
 */
export const logisticsPackageSchema = z.object({
  disclosure: packageDisclosureLevelSchema,
  /** The seller's end: where the parcel is collected. */
  pickup: packagePlaceSchema,
  /** The buyer's end: where it is going. */
  delivery: packagePlaceSchema,
  item: packageItemSchema,
  id: z.uuid(),
  tradeId: z.uuid(),
  tradeCode: z.string(),
  companyId: z.uuid(),
  companyName: z.string(),
  status: packageStatusSchema,
  /** Required at SHIPPED, null before it. */
  trackingNumber: z.string().nullable(),
  /** What the company said when it refused, and what the seller is told. */
  rejectionReason: z.string().nullable(),
  assignedOperatorId: z.uuid().nullable(),
  requestedAt: z.string(),
  acceptedAt: z.string().nullable(),
  rejectedAt: z.string().nullable(),
  pickedUpAt: z.string().nullable(),
  packagedAt: z.string().nullable(),
  shippedAt: z.string().nullable(),
  deliveredAt: z.string().nullable(),
  updatedAt: z.string(),
});
export type LogisticsPackage = z.infer<typeof logisticsPackageSchema>;

/** One line of the pipeline's history. Append-only: a correction is another row, never an edit. */
export const logisticsPackageEventSchema = z.object({
  id: z.uuid(),
  fromStatus: packageStatusSchema.nullable(),
  toStatus: packageStatusSchema,
  actorUserId: z.uuid().nullable(),
  note: z.string().nullable(),
  createdAt: z.string(),
});
export type LogisticsPackageEvent = z.infer<typeof logisticsPackageEventSchema>;

export const logisticsPackageDetailSchema = logisticsPackageSchema.extend({
  history: z.array(logisticsPackageEventSchema),
});
export type LogisticsPackageDetail = z.infer<typeof logisticsPackageDetailSchema>;

/**
 * The portal's filter, and **strict on purpose**: a client that sends a `companyId` is refused
 * rather than quietly having it dropped. The backend derives the company from the session, so
 * there is nothing here to say otherwise.
 */
const portalPackagesQuery = z.strictObject({
  page: z.number().int().min(1).optional(),
  limit: z.number().int().min(1).max(100).optional(),
  status: packageStatusSchema.optional(),
});

export const listLogisticsPackages = defineEndpoint({
  method: 'get',
  path: '/logistics/packages',
  scope: 'LOGISTICS',
  paginated: 'page',
  schema: { query: portalPackagesQuery, response: pagedSchema(logisticsPackageSchema) },
});

export const getLogisticsPackage = defineEndpoint({
  method: 'get',
  path: '/logistics/packages/:id',
  scope: 'LOGISTICS',
  schema: { params: idParams, response: logisticsPackageDetailSchema },
});

/**
 * The four portal writes. Every one is `retryable`, so the client mints an Idempotency-Key and a
 * dropped connection replays rather than moving the package twice — and asking for the stage a
 * package already holds is answered with the package, not a 409, so a double tap by a person is
 * harmless too. A genuine out-of-order jump is the 409.
 */
export const acceptLogisticsPackage = defineEndpoint({
  method: 'post',
  path: '/logistics/packages/:id/accept',
  scope: 'LOGISTICS',
  retryable: true,
  schema: { params: idParams, response: logisticsPackageDetailSchema },
});

export const rejectLogisticsPackage = defineEndpoint({
  method: 'post',
  path: '/logistics/packages/:id/reject',
  scope: 'LOGISTICS',
  retryable: true,
  schema: {
    params: idParams,
    /** The reason is required: the seller reads it and then picks another way to ship. */
    body: z.strictObject({ reason: z.string().trim().min(3).max(500) }),
    response: logisticsPackageDetailSchema,
  },
});

export const advanceLogisticsPackage = defineEndpoint({
  method: 'post',
  path: '/logistics/packages/:id/advance',
  scope: 'LOGISTICS',
  retryable: true,
  schema: {
    params: idParams,
    /**
     * The stage is named, never inferred: a screen that has drifted a stage behind is told so with
     * a 409 instead of silently advancing the package the person was not looking at. A tracking
     * number is required at SHIPPED and refused — 422 — without one.
     */
    body: z.strictObject({
      to: packageAdvanceTargetSchema,
      trackingNumber: z.string().trim().min(3).max(80).optional(),
    }),
    response: logisticsPackageDetailSchema,
  },
});

/** Its own endpoint rather than an advance target: delivery is what tells the trade it arrived. */
export const deliverLogisticsPackage = defineEndpoint({
  method: 'post',
  path: '/logistics/packages/:id/deliver',
  scope: 'LOGISTICS',
  retryable: true,
  schema: { params: idParams, response: logisticsPackageDetailSchema },
});

/**
 * The party's phone number for the step the courier is on (owner decision, 2026-12-05): the
 * seller's while the package is `ACCEPTED` and waiting to be collected, the buyer's while it is
 * `SHIPPED` and out for delivery. Any other stage — including after the step is over — is a 409
 * `CONTACT_NOT_AVAILABLE`.
 *
 * A call rather than a field, because "revealed only at the pickup and the delivery step" cannot be
 * said by a payload that carries the number at rest. Not `retryable`, unlike the four writes: the
 * idempotency gate would store a phone number to replay it, and a second look at a number should
 * leave a second line in the Trust Trail rather than a silent replay of the first.
 */
export const revealLogisticsPackageContact = defineEndpoint({
  method: 'post',
  path: '/logistics/packages/:id/contact',
  scope: 'LOGISTICS',
  retryable: false,
  schema: {
    params: idParams,
    body: z.strictObject({ step: packageContactStepSchema }),
    response: packageContactSchema,
  },
});

/** m2 §5a: the staff list spans every company, so here — and only here — one may be named. */
export const listAdminLogisticsPackages = defineEndpoint({
  method: 'get',
  path: '/admin/logistics/packages',
  scope: 'STAFF',
  paginated: 'page',
  schema: {
    query: pageQuery.extend({
      status: packageStatusSchema.optional(),
      companyId: z.uuid().optional(),
      requestedFrom: z.string().optional(),
      requestedTo: z.string().optional(),
    }),
    response: pagedSchema(logisticsPackageSchema),
  },
});

export const getAdminLogisticsPackage = defineEndpoint({
  method: 'get',
  path: '/admin/logistics/packages/:id',
  scope: 'STAFF',
  schema: { params: idParams, response: logisticsPackageDetailSchema },
});
