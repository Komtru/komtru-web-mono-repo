// The endpoints behind the console's Team & access section (T-150, F-054): finding a person, reading
// them and — audited — their personal data, granting and revoking a staff role, inviting staff,
// the dual-approval decisions and impersonation. Mirrors `identity/http/validations/admin.validation.ts`,
// `staff-invitation.validation.ts` and `admin/http/routes.ts` in the backend; dates arrive as ISO strings.
//
// A read here takes a `reason` for the admin action log. The platform answers 400 without one, and a
// person's own words are what the log is for, so the console sends the staff member's when it asks
// for personal data and a fixed truthful sentence when it is only browsing.
//
// `approveApproval` and `listApprovals` already exist in `kyc.ts`; only the missing half, rejecting,
// is here.
import { pagedSchema } from '@komtru/shared-types';
import { z } from 'zod';
import { defineEndpoint } from './contracts.js';
import { staffUserSummarySchema, type StaffUserSummary } from './staff.js';

const iso = z.iso.datetime();
const reason = z.string().max(1000);
const pageQuery = z.object({ page: z.int().min(1).optional(), limit: z.int().min(1).max(100).optional() });

/** A person as the search answers: `staff.ts`'s summary, which `searchStaffUsers` returns. */
export const adminUserSummarySchema = staffUserSummarySchema;
export type AdminUserSummary = StaffUserSummary;

export const adminUserSchema = adminUserSummarySchema.extend({
  statusReason: z.string().nullable(),
  statusChangedAt: iso,
  mfaEnrolled: z.boolean(),
  capabilities: z.array(z.object({ capability: z.string(), status: z.string() })),
});
export type AdminUser = z.infer<typeof adminUserSchema>;

/** `GET /admin/users/:id` — one person, without personal data. `user.view`. */
export const getAdminUser = defineEndpoint({
  method: 'get',
  path: '/admin/users/:id',
  scope: 'STAFF',
  schema: {
    params: z.object({ id: z.uuid() }),
    query: z.object({ reason }),
    response: adminUserSchema,
  },
});

export const piiSchema = z.object({
  email: z.string().optional(),
  phone: z.string().optional(),
  firstName: z.string().optional(),
  lastName: z.string().optional(),
  dateOfBirth: z.string().optional(),
});
export type UserPii = z.infer<typeof piiSchema>;

/** `GET /admin/users/:id/pii` — the reveal. `user.view_pii`; one audit row per field. */
export const revealUserPii = defineEndpoint({
  method: 'get',
  path: '/admin/users/:id/pii',
  scope: 'STAFF',
  schema: {
    params: z.object({ id: z.uuid() }),
    query: z.object({ reason }),
    response: piiSchema,
  },
});

export const grantRoleOutcomeSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('GRANTED'), assignmentId: z.uuid() }),
  z.object({ status: z.literal('PENDING_APPROVAL'), approvalId: z.uuid(), expiresAt: iso }),
]);
export type GrantRoleOutcome = z.infer<typeof grantRoleOutcomeSchema>;

/**
 * `POST /admin/users/:id/roles` — `role.grant`. A role that needs two people answers
 * `PENDING_APPROVAL` and nothing is granted until someone else approves it.
 */
export const grantStaffRole = defineEndpoint({
  method: 'post',
  path: '/admin/users/:id/roles',
  scope: 'STAFF',
  retryable: true,
  schema: {
    params: z.object({ id: z.uuid() }),
    body: z.strictObject({ roleCode: z.string().min(1).max(64), reason, expiresAt: iso.optional() }),
    response: grantRoleOutcomeSchema,
  },
});

/** `DELETE /admin/users/:id/roles/:roleCode` — `role.revoke`. Also ends their live staff sessions. */
export const revokeStaffRole = defineEndpoint({
  method: 'delete',
  path: '/admin/users/:id/roles/:roleCode',
  scope: 'STAFF',
  retryable: true,
  schema: {
    params: z.object({ id: z.uuid(), roleCode: z.string().min(1).max(64) }),
    body: z.strictObject({ reason }),
    response: z.object({ revokedAt: iso, staffSessionsRevoked: z.number().int().min(0) }),
  },
});

/**
 * `identity.invitation_status`, in the platform's own order. CLAIMED is what acceptance sets —
 * there is no ACCEPTED — and a client enum that disagrees fails the whole page's response on the
 * first person who has accepted.
 */
export const STAFF_INVITATION_STATUSES = ['PENDING', 'CLAIMED', 'EXPIRED', 'CANCELLED'] as const;
export type StaffInvitationStatus = (typeof STAFF_INVITATION_STATUSES)[number];

export const staffInvitationSchema = z.object({
  id: z.uuid(),
  roleCode: z.string(),
  maskedDestination: z.string(),
  status: z.enum(STAFF_INVITATION_STATUSES),
  invitedBy: z.uuid(),
  boundUserId: z.uuid().nullable(),
  claimedByUserId: z.uuid().nullable(),
  grantExpiresAt: iso.nullable(),
  expiresAt: iso,
  createdAt: iso,
  /**
   * Whether the person who claimed it holds a second factor yet, and `null` while nobody has
   * claimed it. Accepting is not finishing: without one they cannot open a console session, and no
   * status says so on its own.
   */
  secured: z.boolean().nullable(),
});
export type StaffInvitation = z.infer<typeof staffInvitationSchema>;

/** `GET /admin/staff-invitations` — `role.grant`. Never a token or an address. */
export const listStaffInvitations = defineEndpoint({
  method: 'get',
  path: '/admin/staff-invitations',
  scope: 'STAFF',
  paginated: 'page',
  schema: {
    query: pageQuery.extend({ status: z.enum(STAFF_INVITATION_STATUSES).optional(), reason }),
    response: pagedSchema(staffInvitationSchema),
  },
});

/**
 * `POST /admin/staff-invitations` — `role.grant`. The response carries the token **once**, so it is
 * never replayed from an idempotency key.
 */
export const createStaffInvitation = defineEndpoint({
  method: 'post',
  path: '/admin/staff-invitations',
  scope: 'STAFF',
  schema: {
    body: z.strictObject({
      email: z.email().max(254),
      roleCode: z.string().min(1).max(64),
      reason,
      grantExpiresAt: iso.optional(),
    }),
    response: z.object({
      invitationId: z.uuid(),
      token: z.string(),
      maskedDestination: z.string(),
      expiresAt: iso,
    }),
  },
});

/** `DELETE /admin/staff-invitations/:invitationId` — cancel a pending invitation. `role.grant`. */
export const cancelStaffInvitation = defineEndpoint({
  method: 'delete',
  path: '/admin/staff-invitations/:invitationId',
  scope: 'STAFF',
  retryable: true,
  schema: {
    params: z.object({ invitationId: z.uuid() }),
    body: z.strictObject({ reason }),
    response: z.object({ cancelledAt: iso }),
  },
});

/**
 * `POST /admin/approvals/:approvalId/approve`, with the one member `kyc.ts`'s `approveApproval` cannot
 * carry: `identityChallengeRef`, the ticket or call that proves the identity challenge happened, which
 * the platform requires before it lets an MFA reset through.
 */
export const approveTwoStep = defineEndpoint({
  method: 'post',
  path: '/admin/approvals/:approvalId/approve',
  scope: 'STAFF',
  retryable: true,
  schema: {
    params: z.object({ approvalId: z.uuid() }),
    body: z.strictObject({ reason, identityChallengeRef: z.string().trim().min(3).max(120).optional() }),
    response: z.object({
      approvalId: z.uuid(),
      action: z.string(),
      state: z.enum(['EXECUTED', 'APPROVED', 'REJECTED']),
    }),
  },
});

/** `POST /admin/approvals/:approvalId/reject` — the permission is that of the action the approval names. */
export const rejectApproval = defineEndpoint({
  method: 'post',
  path: '/admin/approvals/:approvalId/reject',
  scope: 'STAFF',
  retryable: true,
  schema: {
    params: z.object({ approvalId: z.uuid() }),
    body: z.strictObject({ reason }),
    response: z.object({
      approvalId: z.uuid(),
      action: z.string(),
      state: z.enum(['EXECUTED', 'APPROVED', 'REJECTED']),
    }),
  },
});

export const impersonationSessionSchema = z.looseObject({
  id: z.uuid(),
  staffUserId: z.uuid(),
  subjectUserId: z.uuid(),
  reason: z.string(),
  startedAt: iso,
  expiresAt: iso,
  endedAt: iso.nullable(),
  endedReason: z.string().nullable(),
});
export type ImpersonationSession = z.infer<typeof impersonationSessionSchema>;

/** `POST /admin/impersonation` — `user.impersonate`. A reason of at least ten characters is required. */
export const startImpersonation = defineEndpoint({
  method: 'post',
  path: '/admin/impersonation',
  scope: 'STAFF',
  schema: {
    body: z.strictObject({ subjectUserId: z.uuid(), reason: z.string().trim().min(10).max(500) }),
    response: impersonationSessionSchema,
  },
});

/** `GET /admin/impersonation` — the session the signed-in staff member is in, or none. */
export const getImpersonation = defineEndpoint({
  method: 'get',
  path: '/admin/impersonation',
  scope: 'STAFF',
  schema: { response: z.object({ session: impersonationSessionSchema.nullable() }) },
});

/** `DELETE /admin/impersonation` — stop. Needs no reason: it was given to start. */
export const stopImpersonation = defineEndpoint({
  method: 'delete',
  path: '/admin/impersonation',
  scope: 'STAFF',
  schema: { response: impersonationSessionSchema },
});
