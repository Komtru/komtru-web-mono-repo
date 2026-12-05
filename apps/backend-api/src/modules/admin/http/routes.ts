// The impersonation surface (T-103, M14). Three routes and no more: start, read what you are in,
// and stop.
//
// There is deliberately no "impersonate as a token" route. A separate credential for the mode
// would be a second way to be signed in, with its own expiry to get wrong and its own revocation
// to forget; the session stays the staff member's own and the MODE is a row this module owns.
// Everything downstream — the read-only refusal, the banner, the log's second name — reads that
// row through the principal.
import { z } from 'zod';
import { ApiError } from '../../../platform/errors.js';
import { defineRoute, type RouteDefinition } from '../../../platform/http/route.js';
import { callerAgent, callerIp } from '../../identity/index.js';
import {
  endImpersonation,
  liveSessionFor,
  startImpersonation,
  type ImpersonationDeps,
} from '../services/impersonation.service.js';

const sessionResponse = z.object({
  id: z.uuid(),
  staffUserId: z.uuid(),
  subjectUserId: z.uuid(),
  reason: z.string(),
  startedAt: z.string(),
  expiresAt: z.string(),
  endedAt: z.string().nullable(),
  endedReason: z.string().nullable(),
});

/** Null rather than a 404 when nothing is live: "am I impersonating" is a question, not an error. */
const currentResponse = z.object({ session: sessionResponse.nullable() });

const startBody = z
  .object({
    subjectUserId: z.uuid(),
    /**
     * Required, and required here as well as in the platform's `reason: 'REQUIRED'` check, because
     * this one also bounds the length and trims it. The platform decides that a reason exists;
     * the route decides what a reason may be.
     */
    reason: z.string().trim().min(10).max(500),
  })
  .strict();

const WRITE_BUDGET = { points: 10, durationSeconds: 60, by: ['user' as const] };

export function adminRoutes(deps: () => ImpersonationDeps): RouteDefinition[] {
  return [
    defineRoute({
      method: 'post',
      path: '/admin/impersonation',
      scope: 'STAFF',
      permission: 'user.impersonate',
      summary: 'Start viewing the product as somebody, read-only, for the configured window',
      adminAction: { name: 'ADMIN_IMPERSONATION_STARTED', reason: 'REQUIRED' },
      // A repeat is refused by the one-live-session rule rather than replayed: pressing start
      // twice on two different people is two different intentions, and the second is a mistake
      // worth answering rather than silently making true.
      retryable: false,
      rateLimit: WRITE_BUDGET,
      status: 201,
      schema: { body: startBody, response: sessionResponse },
      handler: async (ctx) => {
        const principal = ctx.actor.principal;
        if (!principal) throw new ApiError(401, 'UNAUTHENTICATED', 'Not signed in');
        ctx.admin?.subject('USER', ctx.body.subjectUserId);
        const session = await startImpersonation(deps(), {
          staffUserId: principal.userId,
          subjectUserId: ctx.body.subjectUserId,
          reason: ctx.body.reason,
          ip: callerIp(ctx.req),
          userAgent: callerAgent(ctx.req),
        });
        ctx.admin?.detail({ expiresAt: session.expiresAt });
        return session;
      },
    }),

    defineRoute({
      method: 'get',
      path: '/admin/impersonation',
      scope: 'STAFF',
      permission: 'user.impersonate',
      summary: 'The session you are in, or none',
      adminAction: { name: 'ADMIN_IMPERSONATION_READ', reason: 'NONE' },
      schema: { response: currentResponse },
      handler: async (ctx) => {
        const principal = ctx.actor.principal;
        if (!principal) throw new ApiError(401, 'UNAUTHENTICATED', 'Not signed in');
        const resolved = deps();
        const session = await liveSessionFor(resolved.db, principal.userId, resolved.now());
        if (session) ctx.admin?.subject('USER', session.subjectUserId);
        return { session };
      },
    }),

    defineRoute({
      method: 'delete',
      path: '/admin/impersonation',
      scope: 'STAFF',
      permission: 'user.impersonate',
      summary: 'Stop viewing as somebody',
      adminAction: {
        name: 'ADMIN_IMPERSONATION_ENDED',
        reason: 'NONE',
        because:
          'stopping needs no justification — the justification was given to start, and asking again would be a reason to stay in the mode',
      },
      retryable: false,
      // The one door out of a read-only mode. Without this the guard would refuse the DELETE that
      // ends impersonation, and a staff member would be stuck in the mode until it timed out.
      allowedWhileImpersonating: true,
      rateLimit: WRITE_BUDGET,
      schema: { response: sessionResponse },
      handler: async (ctx) => {
        const principal = ctx.actor.principal;
        if (!principal) throw new ApiError(401, 'UNAUTHENTICATED', 'Not signed in');
        const session = await endImpersonation(deps(), { staffUserId: principal.userId });
        ctx.admin?.subject('USER', session.subjectUserId);
        return session;
      },
    }),
  ];
}
