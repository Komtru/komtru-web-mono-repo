// Turns a module's RouteDefinitions into Express handlers: rate limit, validate, idempotency gate,
// handler, response validation. Nothing else registers a route (design §4.4), so these steps cannot
// be forgotten on one endpoint.
import { cursorPageRequestSchema, pageRequestSchema, type ProblemCode } from '@komtru/shared-types';
import { type Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { ApiError } from '../errors.js';
import type { Logger } from '../logger.js';
import { decodeCursor, type CursorKey } from './paginate.js';
import { ANONYMOUS_ACTOR, type Actor, type AuthFailure } from './principal.js';
import { assertRouteInvariants, routeLabel, type RouteDefinition } from './route.js';

/** What a retryable route's handler is wrapped in; supplied by idempotency.ts in the API process. */
export type IdempotencyGate = (
  context: { route: RouteDefinition; req: Request; res: Response; actor: Actor; body: unknown },
  run: () => Promise<{ status: number; body: unknown }>,
) => Promise<{ status: number; body: unknown }>;

/**
 * What a rate-limited route is checked against; supplied by rateLimit.ts in the API process.
 * Called twice per request: before parsing for the keys that do not need the body (so a malformed
 * body cannot buy unmetered work), and after it for the identifier key, which does.
 */
export type RateLimitGate = (context: {
  route: RouteDefinition;
  req: Request;
  res: Response;
  actor: Actor;
  parsed?: ParsedRequest;
  phase: 'before-parse' | 'after-parse';
}) => Promise<void>;

export interface ParsedRequest {
  params: unknown;
  query: unknown;
  body: unknown;
}

/** What a denial hook is told. Only a caller who HAS a principal reaches it (an anonymous one is a 401). */
export interface AccessDenial {
  route: RouteDefinition;
  actor: Actor;
  req: Request;
  reason: 'SCOPE' | 'PERMISSION';
}

export interface MountDeps {
  logger: Logger;
  idempotency?: IdempotencyGate;
  rateLimit?: RateLimitGate;
  /**
   * Resolves the caller from the request's credential. Identity's `createActorResolver` (T-031) is
   * what the API process passes; a process with no identity module leaves every caller anonymous.
   * It never throws for an auth failure — it reports one, and the enforcement below decides.
   */
  resolveActor?: (req: Request) => Promise<Actor>;
  /**
   * Told about every 403 the scope and permission check produces, so the module that owns the audit
   * log can record a refusal the handler never saw. Best-effort: a failure here is logged and the
   * caller still gets their 403.
   */
  onDenied?: (denial: AccessDenial) => Promise<void>;
  /**
   * Told about every request to a STAFF route, with its outcome (T-103, M14). The admin module
   * writes the `admin.admin_action_log` row; the platform decides *that* one is written, so no
   * route can forget.
   *
   * **Not best-effort, unlike `onDenied`.** A failure here fails the request. An administrative
   * action that happened with no record of it is the exact thing M14 exists to prevent, and
   * "the log was down" is not a reason to let one through unrecorded.
   */
  onAdminAction?: (record: AdminActionRecord) => Promise<void>;
}

/** One admin request as the log receives it. Assembled by the mount; written by the admin module. */
export interface AdminActionRecord {
  route: RouteDefinition;
  actor: Actor;
  req: Request;
  action: string;
  outcome: 'SUCCESS' | 'FAILURE' | 'DENIED';
  /** What the actor gave, on a route that requires one; null on a read. */
  reason: string | null;
  /** Named by the handler through `ctx.admin`. Never inferred from the path. */
  subject: { type: string; id: string } | null;
  metadata: Record<string, unknown> | null;
}

/**
 * How a handler names what it acted on.
 *
 * The path cannot be trusted to say it — `/admin/users/:id/roles` acts on a user *and* a role, and
 * plenty of admin routes carry no id at all — so the handler says, and says it explicitly.
 */
export interface AdminActionContext {
  subject: (type: string, id: string) => void;
  detail: (metadata: Record<string, unknown>) => void;
}

const adminContext = (): {
  ctx: AdminActionContext;
  read: () => Pick<AdminActionRecord, 'subject' | 'metadata'>;
} => {
  let subject: { type: string; id: string } | null = null;
  let metadata: Record<string, unknown> | null = null;
  return {
    ctx: {
      subject: (type, id) => {
        subject = { type, id };
      },
      detail: (extra) => {
        metadata = { ...(metadata ?? {}), ...extra };
      },
    },
    read: () => ({ subject, metadata }),
  };
};

/**
 * M1 §10.6: "A missing reason is a 400." Whitespace is missing.
 *
 * Deliberately the SAME answer `requireReason` in identity's admin controller already gives, down
 * to the code and the field error — the admin surface has answered 400 for a missing reason since
 * T-037, and a second spelling of the same refusal from the platform would mean a console had to
 * branch on two shapes to render one message.
 */
const reasonMissing = (): ApiError =>
  new ApiError(400, 'VALIDATION_FAILED', 'A reason is required', 'Say why you are doing this', [
    { path: 'reason', message: 'Required' },
  ]);

const member = (source: unknown, field: string): string | undefined => {
  if (typeof source !== 'object' || source === null) return undefined;
  const value = (source as Record<string, unknown>)[field];
  return typeof value === 'string' ? value : undefined;
};

/**
 * The reason, from wherever the admin surface already accepts one.
 *
 * The body or the query member wins over `X-Admin-Reason`, which exists for a client that would
 * rather not put prose in a URL. Matching all three sources matters: the routes this check now
 * covers were written against that rule, and reading only the body would refuse a request the
 * handler behind it would have accepted.
 */
const reasonFrom = (parsed: ParsedRequest, req: Request, field = 'reason'): string | null => {
  const found = (
    member(parsed.body, field) ??
    member(parsed.query, field) ??
    req.get('x-admin-reason') ??
    ''
  ).trim();
  return found.length === 0 ? null : found;
};

export { ANONYMOUS_ACTOR } from './principal.js';

/**
 * What the client should do about a 401, in the one field it is allowed to branch on. An expired
 * token is worth a refresh; a revoked, expired or epoch-killed session is not, and the api-client
 * turns the failed refresh into a sign-out.
 */
const UNAUTHENTICATED_CODE: Record<AuthFailure, ProblemCode> = {
  TOKEN_MISSING: 'UNAUTHENTICATED',
  TOKEN_INVALID: 'UNAUTHENTICATED',
  TOKEN_EXPIRED: 'TOKEN_EXPIRED',
  SESSION_REVOKED: 'SESSION_REVOKED',
  SESSION_EXPIRED: 'SESSION_REVOKED',
  EPOCH_STALE: 'SESSION_REVOKED',
  USER_INACTIVE: 'SESSION_REVOKED',
};

const UNAUTHENTICATED_DETAIL: Record<AuthFailure, string> = {
  TOKEN_MISSING: 'Send an access token in the Authorization header',
  TOKEN_INVALID: 'Sign in again',
  TOKEN_EXPIRED: 'Refresh the access token and retry',
  SESSION_REVOKED: 'This session was revoked; sign in again',
  SESSION_EXPIRED: 'This session timed out; sign in again',
  EPOCH_STALE: 'This session was revoked; sign in again',
  USER_INACTIVE: 'This account cannot be used right now',
};

/**
 * Scope, then permission. A session of the wrong scope is a 403 and never a 401: the credential is
 * perfectly valid, it simply belongs to another app, and answering 401 would send the api-client
 * into a refresh it does not need and a sign-out it should not do (design §7.3).
 */
function enforceAccess(
  route: RouteDefinition,
  actor: Actor,
  res: Response,
): { denied: AccessDenial['reason'] } | undefined {
  if (route.scope === 'PUBLIC') return;

  const { principal } = actor;
  if (!principal) {
    const failure = actor.failure ?? 'TOKEN_MISSING';
    // RFC 6750: a client (and a proxy) should be able to see this is a token problem without
    // parsing the body.
    res.setHeader('WWW-Authenticate', `Bearer error="invalid_token", error_description="${failure}"`);
    throw new ApiError(401, UNAUTHENTICATED_CODE[failure], 'Not signed in', UNAUTHENTICATED_DETAIL[failure]);
  }
  if (principal.scope !== route.scope) return { denied: 'SCOPE' };
  if (route.permission && !principal.permissions.has(route.permission)) return { denied: 'PERMISSION' };
  // No impersonation guard here. The earlier revision refused every mutation on an impersonated
  // session; the owner's product allows them, so prevention is replaced by attribution and the
  // guarantee moved to the logging below — which no route can opt out of.
  return undefined;
}

const deniedError = (route: RouteDefinition, denied: AccessDenial['reason']): ApiError => {
  if (denied === 'SCOPE') {
    return new ApiError(
      403,
      'FORBIDDEN',
      'This session cannot call this endpoint',
      `Sign in with a ${route.scope.toLowerCase()} session`,
    );
  }
  return new ApiError(403, 'FORBIDDEN', 'You do not have permission to do that');
};

const EMPTY = z.object({});

/** Merges the route's own query schema with the pagination one, so both are parsed in one pass. */
const querySchema = (route: RouteDefinition): z.ZodType => {
  const own = route.schema.query;
  if (!route.paginated) return own ?? EMPTY;
  const paging = route.paginated === 'cursor' ? cursorPageRequestSchema : pageRequestSchema;
  if (!own) return paging;
  // Intersection, never `extend`: extending copies the shape and drops the route's own refinements
  // (a from <= to check, say), and lets a route silently override the capped shared `limit`.
  return z.intersection(paging, own);
};

/**
 * A route that declares a control it cannot get is worse than one that declares none: it reads as
 * protected. Mounting fails rather than silently dropping it.
 */
function assertGatesPresent(routes: RouteDefinition[], deps: MountDeps): void {
  const missing = routes
    .filter((route) => (route.retryable && !deps.idempotency) || (route.rateLimit && !deps.rateLimit))
    .map((route) => routeLabel(route));
  if (missing.length) {
    throw new Error(
      `Routes declare idempotency or rate limiting but no gate was supplied: ${missing.join(', ')}`,
    );
  }
}

export function mountRoutes(routes: RouteDefinition[], deps: MountDeps): (router: Router) => void {
  assertRouteInvariants(routes);
  assertGatesPresent(routes, deps);
  const { logger, idempotency, rateLimit, resolveActor = () => Promise.resolve(ANONYMOUS_ACTOR) } = deps;

  return (router: Router) => {
    for (const route of routes) {
      const query = querySchema(route);
      const defaultStatus = route.status ?? 200;

      router[route.method](route.path, async (req: Request, res: Response) => {
        const actor = await resolveActor(req);
        // Before the rate limiter: a caller who may not be here at all should not be able to spend
        // another caller's budget, and refusing costs nothing to meter.
        // Two things make a request loggable, and the second is why impersonation is safe to allow
        // at all: the route declared an adminAction, OR a staff member is driving this session. The
        // second needs no declaration and admits no opt-out — an impersonated session spends its
        // life on CONSUMER routes, which know nothing about admin actions and never will.
        const impersonated = (actor.principal?.impersonatedByUserId ?? null) !== null;
        const loggable = route.adminAction !== undefined || impersonated;
        const admin = loggable ? adminContext() : undefined;
        const logAdmin = async (
          outcome: AdminActionRecord['outcome'],
          reason: string | null,
        ): Promise<void> => {
          if (!loggable || !deps.onAdminAction) return;
          await deps.onAdminAction({
            route,
            actor,
            req,
            // An impersonated consumer route has no declared name, so the route label is the
            // honest one: `POST /trades/:id/fund` says what happened better than any constant.
            action: route.adminAction?.name ?? routeLabel(route),
            outcome,
            reason,
            ...(admin?.read() ?? { subject: null, metadata: null }),
          });
        };

        const refusal = enforceAccess(route, actor, res);
        if (refusal) {
          await deps
            .onDenied?.({ route, actor, req, reason: refusal.denied })
            .catch((error: unknown) => logger.error({ err: error }, 'access denial hook failed'));
          // A refusal is an administrative act: somebody with a staff session tried to do this.
          // Recorded only once there is an actor to record — an anonymous 401 never gets here.
          if (actor.principal) await logAdmin('DENIED', null);
          throw deniedError(route, refusal.denied);
        }

        // Charged before validation: otherwise one malformed field buys an attacker unlimited
        // unmetered requests to exactly the routes that asked to be metered.
        if (route.rateLimit && rateLimit) {
          await rateLimit({ route, req, res, actor, phase: 'before-parse' });
        }

        const parsed: ParsedRequest = {
          params: (route.schema.params ?? EMPTY).parse(req.params),
          query: query.parse(req.query),
          body: (route.schema.body ?? z.unknown()).parse(req.body),
        };

        // The identifier key (an email, a phone, a parcel) only exists once the body is parsed.
        if (route.rateLimit && rateLimit) {
          await rateLimit({ route, req, res, actor, parsed, phase: 'after-parse' });
        }

        // T-103. The reason is read once, here, from the parsed body — so a route cannot be
        // justified by a query string or a header, and the 422 arrives before anything happens.
        // 'NONE' does not read one at all; 'OPTIONAL' records what it is given; 'REQUIRED' also
        // refuses without it. Only the last of the three can fail the request.
        const collects = route.adminAction && route.adminAction.reason !== 'NONE';
        const reasonField =
          route.adminAction && route.adminAction.reason !== 'NONE' ? route.adminAction.member : undefined;
        const reason = collects ? reasonFrom(parsed, req, reasonField) : null;
        if (route.adminAction?.reason === 'REQUIRED' && reason === null) throw reasonMissing();

        // Decoded here rather than in each handler: a tampered cursor is then a 422 by construction.
        const rawCursor = (parsed.query as { cursor?: string }).cursor;
        const cursor: CursorKey | undefined =
          route.paginated === 'cursor' && rawCursor ? decodeCursor(rawCursor) : undefined;

        const run = async (): Promise<{ status: number; body: unknown }> => {
          const result = await route.handler({ ...parsed, cursor, actor, req, res, admin: admin?.ctx });
          const check = route.schema.response.safeParse(result);
          if (!check.success) {
            // The client did nothing wrong: this is the server breaking its own contract, so it is
            // a 500 and it goes to Sentry rather than being reported as a validation failure.
            logger.error(
              { route: routeLabel(route), issues: check.error.issues },
              'http: response did not match its schema',
            );
            throw new Error(`${routeLabel(route)} returned a response that does not match its schema`);
          }
          if (route.paginated) {
            const limit = (parsed.query as { limit?: number }).limit;
            const items = (check.data as { items?: unknown[] }).items;
            if (limit !== undefined && items !== undefined && items.length > limit) {
              logger.error(
                { route: routeLabel(route), limit, returned: items.length },
                'http: paginated route ignored its limit',
              );
              throw new Error(`${routeLabel(route)} returned more items than its limit`);
            }
          }
          return { status: defaultStatus, body: check.data };
        };

        // The log row is written after the handler, with the outcome it actually had: a failure
        // recorded as a success is worse than no log, and a failure recorded as nothing at all
        // hides the attempt. The handler has named its subject by now, which is why it is here
        // and not before.
        let outcome: AdminActionRecord['outcome'] = 'SUCCESS';
        const { status, body } = await (async () => {
          try {
            return route.retryable && idempotency
              ? await idempotency({ route, req, res, actor, body: parsed.body }, run)
              : await run();
          } catch (error) {
            outcome = 'FAILURE';
            throw error;
          } finally {
            await logAdmin(outcome, reason);
          }
        })();

        // A gate may already have answered (a 429 or a replay that streamed its own body).
        if (res.headersSent) return;
        res.status(status).json(body);
      });
    }
  };
}
