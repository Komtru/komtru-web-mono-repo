// The staff-facing endpoints the TrustOps console (T-140) calls: who the signed-in staff member is,
// and the staff invitation acceptance that happens before they have a staff session at all.
//
// `getStaffMe` is `GET /admin/me` (F-051): any live STAFF session may read its own id, display name,
// live roles and effective permission codes. The console hides sidebar items and controls by them; the
// backend still decides every call.
//
// Acceptance and TOTP enrolment are **CONSUMER** routes (T-038, T-031): a staff role is granted to
// an existing account, and that account proves its address and sets up a second factor as itself,
// before staff sign-in — which demands a second factor — is possible.
import { z } from 'zod';
import { pagedSchema, pageRequestSchema } from '@komtru/shared-types';
import { defineEndpoint } from './contracts.js';

export const staffRoleSchema = z.object({ code: z.string().min(1), name: z.string().min(1) });

export const staffMeSchema = z.object({
  user: z.object({
    id: z.uuid(),
    publicId: z.string().min(1),
    displayName: z.string().nullable(),
    username: z.string().nullable(),
  }),
  roles: z.array(staffRoleSchema),
  /** Permission codes, from the T-037 catalogue. A code the console does not know is ignored. */
  permissions: z.array(z.string().min(1)),
});
export type StaffMe = z.infer<typeof staffMeSchema>;

export const getStaffMe = defineEndpoint({
  method: 'get',
  path: '/admin/me',
  scope: 'STAFF',
  schema: { response: staffMeSchema },
});

/**
 * Optional: the emailed link carries one, and someone who signs in to the console to finish does
 * not — the platform finds their invitation by their own verified address instead. The bounds are
 * the caller's type, not a check this package runs: request bodies are serialised as given, and a
 * token of the wrong shape is refused by the platform's own validation.
 */
const invitationToken = z.string().min(20).max(128).optional();

export const myStaffInvitationSchema = z.object({
  id: z.uuid(),
  roleCode: z.string(),
  status: z.enum(['PENDING', 'CLAIMED', 'EXPIRED', 'CANCELLED']),
  expiresAt: z.string(),
});
export type MyStaffInvitation = z.infer<typeof myStaffInvitationSchema>;

/**
 * `GET /me/staff-invitations` — where the signed-in account stands on its own invitations. The
 * emailed link is spent the moment it is used, so this is how the welcome flow finds someone who
 * accepted and never finished, with nothing but a sign-in. Carries no token and no address.
 */
export const listMyStaffInvitations = defineEndpoint({
  method: 'get',
  path: '/me/staff-invitations',
  scope: 'CONSUMER',
  paginated: 'page',
  schema: { query: pageRequestSchema, response: pagedSchema(myStaffInvitationSchema) },
});

export const startStaffAcceptance = defineEndpoint({
  method: 'post',
  path: '/me/staff-invitations/start',
  scope: 'CONSUMER',
  schema: {
    body: z.strictObject({ token: invitationToken }),
    response: z.object({ challengeId: z.uuid(), expiresAt: z.string() }),
  },
});

export const acceptStaffInvitation = defineEndpoint({
  method: 'post',
  path: '/me/staff-invitations/accept',
  scope: 'CONSUMER',
  schema: {
    body: z.strictObject({
      token: invitationToken,
      challengeId: z.uuid(),
      code: z.string().regex(/^\d{6}$/),
    }),
    response: z.discriminatedUnion('status', [
      z.object({ status: z.literal('GRANTED'), roleCode: z.string(), assignmentId: z.uuid() }),
      z.object({ status: z.literal('PENDING_APPROVAL'), roleCode: z.string(), approvalId: z.uuid() }),
    ]),
  },
});

export const enrolTotp = defineEndpoint({
  method: 'post',
  path: '/me/mfa/totp/enroll',
  scope: 'CONSUMER',
  schema: {
    response: z.object({ factorId: z.uuid(), secret: z.string().min(1), otpauthUri: z.string().min(1) }),
  },
});

export const activateTotp = defineEndpoint({
  method: 'post',
  path: '/me/mfa/totp/activate',
  scope: 'CONSUMER',
  schema: {
    body: z.strictObject({ factorId: z.uuid(), code: z.string().trim().min(1).max(64) }),
    response: z.object({ factorId: z.uuid(), recoveryCodes: z.array(z.string()).nullable() }),
  },
});

// --- staff: finding a person (T-037, `user.search`) ---------------------------------------------

/**
 * A person as the staff search answers: no personal data at all.
 *
 * Mirrors `userSummary` in the backend's admin validation. There is no email and no phone here and
 * there must not be — reading somebody's contact details is `GET /admin/users/:id/pii`, a separate
 * route behind a separate permission that takes a reason and writes an audit row. A picker needs to
 * identify a person, not to learn about them.
 */
export const staffUserSummarySchema = z.looseObject({
  id: z.uuid(),
  publicId: z.string(),
  username: z.string().nullable(),
  status: z.string(),
  verificationLevel: z.string(),
  createdAt: z.iso.datetime(),
});
export type StaffUserSummary = z.infer<typeof staffUserSummarySchema>;

/**
 * `GET /admin/users` — the search behind every "which person is this for?" field in the console.
 *
 * `q` matches a handle or a public id (`KMT-U-...`) and nothing else: not an email, not a name. A
 * staff member therefore has to be told which account they are acting on, rather than finding it
 * by guessing at somebody's address.
 */
export const searchStaffUsers = defineEndpoint({
  method: 'get',
  path: '/admin/users',
  scope: 'STAFF',
  paginated: 'page',
  schema: {
    query: z.object({
      q: z.string().min(1).max(64).optional(),
      status: z.string().optional(),
      verificationLevel: z.string().optional(),
      /**
       * Required: the platform answers 400 to a search with no reason, because every admin read leaves a
       * row in the admin action log. Making it required here turns a forgotten reason into a type error
       * rather than a failure nobody sees until the real API is called.
       */
      reason: z.string().trim().min(1).max(1000),
      page: z.int().min(1).optional(),
      limit: z.int().min(1).max(100).optional(),
    }),
    response: pagedSchema(staffUserSummarySchema),
  },
});
