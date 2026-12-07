// Every route in the platform is declared here, once, with the decisions design §4.4 requires:
// which scope may call it, whether a list is paginated, whether a retry is safe, what it rate
// limits on, and the zod schemas for what goes in and comes out.
//
// The point of making this the only way to register a route is that the invariants are checked at
// boot (assertRouteInvariants, called by mountRoutes), so "we forgot to paginate that admin list"
// fails the process rather than reaching production.
import type { SessionScope } from '@komtru/shared-types';
import type { Request, Response } from 'express';
import { z } from 'zod';
import type { AdminActionContext } from './mount.js';
import type { CursorKey } from './paginate.js';
import type { Actor } from './principal.js';

export const HTTP_METHODS = ['get', 'post', 'put', 'patch', 'delete'] as const;
export type HttpMethod = (typeof HTTP_METHODS)[number];

const MUTATING: readonly HttpMethod[] = ['post', 'put', 'patch', 'delete'];

/** `PUBLIC` is a route anyone may call (login, webhooks); the rest need a session of that scope. */
export type RouteScope = SessionScope | 'PUBLIC';

export type RateLimitKey = 'ip' | 'user' | 'identifier' | 'device';

/** One key's budget, when it differs from the route's default. */
export interface RateLimitWindow {
  points: number;
  durationSeconds: number;
}

export interface RateLimitSpec {
  points: number;
  durationSeconds: number;
  /** Which keys the budget is counted against; every listed key is checked. */
  by: RateLimitKey[];
  /**
   * A looser or tighter budget for one key.
   *
   * M1 §S4 asks for "login 5/min/identifier + 20/min/IP", which is two windows on one route. One
   * shared window would have to be the tighter of the two, and behind Nigerian carrier-grade NAT
   * one public IP is thousands of unrelated subscribers — five sign-ins a minute for all of them is
   * an outage for a large part of the market, and an attacker simply varies their source. So a key
   * may carry its own.
   */
  perKey?: Partial<Record<RateLimitKey, RateLimitWindow>>;
  /**
   * Routes naming the same bucket count their `identifier` key into one Redis counter. Used by the
   * consumer and staff login routes, which are two doors onto one password.
   */
  identifierBucket?: string;
  /** For `identifier`: pulls the email, phone or PIN subject out of the request. */
  identifierFrom?: (input: { body: unknown; query: unknown; params: unknown }) => string | undefined;
  /**
   * For `device`: pulls the client's device fingerprint out of the request.
   *
   * Behind Nigerian carrier-grade NAT one IP is thousands of unrelated people and one identifier is
   * one account, so neither key bounds the attacker who walks a list of identifiers from a single
   * handset — M1 §17 asks for all three to trigger independently. The fingerprint is a SIGNAL and
   * never an authenticator (§S15): it is spoofable, which costs an attacker one more thing to vary
   * and costs an honest client nothing.
   */
  deviceFrom?: (input: { body: unknown; query: unknown; params: unknown }) => string | undefined;
}

/**
 * What a STAFF route writes to `admin.admin_action_log` (T-103, M14).
 *
 * Required on every STAFF route, with no opt-out: `assertRouteInvariants` refuses to start the
 * process without it. The criterion M14 asks for is "every admin route writes one row with
 * reason", and the only way to mean that is to make forgetting impossible rather than to
 * remember it per route.
 *
 * `reason: 'REQUIRED'` makes the middleware refuse the request with 400 when the body carries
 * none, so the guarantee is the platform's. A read declares `'NONE'` — it has no body to carry
 * one — and is logged anyway, because "who looked at whose record" is the question the audited
 * reveal on OP-27 exists to answer and a log of writes alone cannot answer it.
 */
export type AdminActionSpec =
  /**
   * The caller must say why. The middleware answers 400 when the request carries no reason.
   *
   * `member` names the body field the justification arrives in, for a route whose own vocabulary
   * already has one — a dispute decision's `rationale`, which the reviewer types and the case
   * record keeps. Without it such a route is UNCALLABLE: the middleware looks for `reason`, the
   * body schema is strict and has no such field, so there is no request any client can send that
   * the route accepts. That is not hypothetical — it is how `/admin/disputes/:id/decide` shipped,
   * and F-035's local walk is what found it, by pressing the button. `assertRouteInvariants`
   * refuses to start a process with that pairing broken, so it cannot happen again.
   */
  | { name: string; reason: 'REQUIRED'; member?: string }
  /**
   * A reason is recorded when the caller gives one and the request is not refused without one.
   *
   * This exists because a route's reason rule is the handler's, not the log's. Two T-046 routes
   * — adding and merging a city request — have answered without a reason since they shipped, and
   * a logging ticket is the wrong place to tighten a contract the console already calls. Declaring
   * `'REQUIRED'` on them would reject work that used to succeed.
   *
   * It is still an opt-out from the M14 default, so `because` is mandatory on a mutating route
   * exactly as it is for `'NONE'`. The difference from `'NONE'` is only that a reason the caller
   * does supply reaches the log instead of being dropped.
   */
  | { name: string; reason: 'OPTIONAL'; because?: string; member?: string }
  /**
   * No reason is collected. Always right for a read — there is no body to carry one in — and on
   * a *mutating* route it is an opt-out, so `because` is mandatory there and the registry refuses
   * the route without it.
   *
   * The justification lives at the route rather than in a central list on purpose: a list drifts
   * away from the routes it describes, and the person adding the next admin mutation is the one
   * who has to write the sentence.
   */
  | { name: string; reason: 'NONE'; because?: string };

export interface RouteSchemas {
  params?: z.ZodType;
  query?: z.ZodType;
  body?: z.ZodType;
  response: z.ZodType;
}

export interface RouteContext {
  params: unknown;
  query: unknown;
  body: unknown;
  /** The decoded cursor on a cursor-paginated route; the platform already rejected a bad one. */
  cursor?: CursorKey;
  /**
   * The caller, re-resolved from the database this request (T-031). `actor.principal` is null on a
   * PUBLIC route with no credential; on any scoped route mount.ts has already proved it is not.
   */
  actor: Actor;
  req: Request;
  res: Response;
  /**
   * Present on a STAFF route, and only there (T-103): how the handler names what it acted on, so
   * the admin action log says more than "somebody called this route". Optional in the type because
   * a consumer route genuinely has none.
   */
  admin?: AdminActionContext;
}

/** What a handler sees once its own schemas are taken into account. */
export interface TypedRouteContext<P extends z.ZodType, Q extends z.ZodType, B extends z.ZodType> {
  params: z.output<P>;
  query: z.output<Q> & { limit?: number; page?: number; cursor?: string };
  body: z.output<B>;
  cursor?: CursorKey;
  actor: Actor;
  req: Request;
  res: Response;
  admin?: AdminActionContext;
}

/** A route as its author writes it: schemas and handler types line up, with no casts at the call site. */
export interface TypedRoute<
  P extends z.ZodType = z.ZodUnknown,
  Q extends z.ZodType = z.ZodUnknown,
  B extends z.ZodType = z.ZodUnknown,
  R extends z.ZodType = z.ZodType,
> extends Omit<RouteDefinition, 'schema' | 'handler'> {
  schema: { params?: P; query?: Q; body?: B; response: R };
  handler: (ctx: TypedRouteContext<P, Q, B>) => Promise<z.input<R>>;
}

export interface RouteDefinition {
  method: HttpMethod;
  /** Mounted under `/v1`, so `/trades/:id` is `/v1/trades/:id`. */
  path: string;
  scope: RouteScope;
  /** One line, for the route table and the generated docs. */
  summary: string;
  /** RBAC permission from the catalogue (T-037). mountRoutes refuses the request without it. */
  permission?: string;
  /** Required on every STAFF route (T-103). See `AdminActionSpec`. */
  adminAction?: AdminActionSpec;
  /**
   * Required on every mutating route: `true` adds the idempotency middleware, `false` is a
   * deliberate statement that a repeat is harmless (or impossible) and needs no key.
   */
  retryable?: boolean;
  /** Required on any route returning a collection. */
  paginated?: 'cursor' | 'page';
  rateLimit?: RateLimitSpec;
  /** Defaults to 200; a route that creates something declares 201 itself. */
  status?: number;
  schema: RouteSchemas;
  handler: (ctx: RouteContext) => Promise<unknown>;
}

/**
 * Infers the handler's parameter types from the route's own schemas, then erases them: the registry
 * stores one uniform `RouteDefinition`, while the author gets `ctx.params.id` typed from the schema
 * instead of a cast that quietly rots when the schema changes.
 */
export const defineRoute = <
  P extends z.ZodType,
  Q extends z.ZodType,
  B extends z.ZodType,
  R extends z.ZodType,
>(
  route: TypedRoute<P, Q, B, R>,
): RouteDefinition => route as unknown as RouteDefinition;

export const routeLabel = (route: RouteDefinition): string => `${route.method.toUpperCase()} ${route.path}`;

/**
 * Unwraps the wrappers a schema can be dressed in — `.transform()`, `.optional()`, `.readonly()`,
 * `z.lazy()` and friends — so a collection stays recognisable however it is spelled. Without this,
 * `paginatedSchema(x).transform(...)` would slip past the pagination invariant.
 */
const unwrap = (schema: z.ZodType, depth = 0): z.ZodType[] => {
  if (depth > 10) return [schema];
  const def = schema.def as {
    innerType?: z.ZodType;
    in?: z.ZodType;
    getter?: () => z.ZodType;
    options?: z.ZodType[];
  };
  if (def.options) return def.options.flatMap((option) => unwrap(option, depth + 1));
  const inner = def.innerType ?? def.in ?? (typeof def.getter === 'function' ? def.getter() : undefined);
  return inner ? unwrap(inner, depth + 1) : [schema];
};

/**
 * A response is a collection if it is an array, or an object with an `items` array — which is what
 * `paginatedSchema` and `pagedSchema` produce, so a route that uses them is recognised without
 * having to announce itself. A union counts if any branch does.
 */
export function isCollectionSchema(schema: z.ZodType): boolean {
  return unwrap(schema).some((candidate) => {
    if (candidate instanceof z.ZodArray) return true;
    if (candidate instanceof z.ZodObject) {
      const items: unknown = (candidate.shape as Record<string, unknown>).items;
      return items !== undefined && unwrap(items as z.ZodType).some((i) => i instanceof z.ZodArray);
    }
    return false;
  });
}

/** Throws one error naming every route that breaks a rule, so a boot failure is fixed in one pass. */
/**
 * Whether a request-body schema could carry `field` through to the handler.
 *
 * Three cases, and the middle one is the trap. A `strictObject` REFUSES an unknown key; a plain
 * `object` silently STRIPS it, so the value is gone by the time `reasonFrom` reads the parsed body;
 * only a `looseObject` (catchall `unknown`) lets one through unnamed. So "accepted" means the field
 * is in the shape, or the schema keeps what it was not told about.
 *
 * Anything that is not a plain object schema — a union, a transform, a bare `unknown` — answers
 * true. This check exists to catch a definite contradiction, not to police every schema shape, and
 * refusing to boot over one it cannot read would be worse than the bug.
 */
function accepts(schema: z.ZodType, field: string): boolean {
  const def = (schema as { def?: { type?: string; shape?: Record<string, unknown>; catchall?: unknown } })
    .def;
  if (def?.type !== 'object' || def.shape === undefined) return true;
  if (field in def.shape) return true;
  // No catchall at all is a stripping object; `never` is strict. Both lose the field.
  const catchall = (def.catchall as { def?: { type?: string } } | undefined)?.def?.type;
  return catchall !== undefined && catchall !== 'never';
}

export function assertRouteInvariants(routes: RouteDefinition[]): void {
  const problems: string[] = [];
  const seen = new Set<string>();

  for (const route of routes) {
    const label = routeLabel(route);
    if (!route.path.startsWith('/')) problems.push(`${label}: path must start with "/"`);
    if (seen.has(label)) problems.push(`duplicate route ${label}`);
    seen.add(label);

    const collection = isCollectionSchema(route.schema.response);
    if (collection && !route.paginated) {
      problems.push(
        `${label}: returns a collection, so it must declare paginated: 'cursor' | 'page' (design §4.4)`,
      );
    }
    if (!collection && route.paginated) {
      problems.push(`${label}: declares pagination but does not return a collection`);
    }
    if (MUTATING.includes(route.method) && route.retryable === undefined) {
      problems.push(
        `${label}: mutating routes must decide retryable: true (idempotency key) or false (a repeat is harmless)`,
      );
    }
    if (route.path.includes(':') && !route.schema.params) {
      problems.push(`${label}: the path has parameters, so it needs a params schema`);
    }
    if (route.rateLimit?.by.includes('identifier') && !route.rateLimit.identifierFrom) {
      problems.push(`${label}: rate limits by identifier but provides no identifierFrom`);
    }
    if (route.rateLimit?.by.includes('device') && !route.rateLimit.deviceFrom) {
      problems.push(`${label}: rate limits by device but provides no deviceFrom`);
    }
    for (const key of Object.keys(route.rateLimit?.perKey ?? {}) as RateLimitKey[]) {
      // A budget nobody charges reads as a control and is not one — the same reasoning as the
      // permission-on-a-PUBLIC-route check below.
      if (!route.rateLimit?.by.includes(key)) {
        problems.push(`${label}: overrides the budget for "${key}", which it does not count`);
      }
    }
    // T-103 (M14). Every admin route is logged, and forgetting is not a thing a route can do.
    if (route.scope === 'STAFF' && !route.adminAction) {
      problems.push(
        `${label}: a STAFF route must declare adminAction: { name, reason } — every admin action is logged (T-103)`,
      );
    }
    if (route.adminAction && route.scope !== 'STAFF') {
      problems.push(
        `${label}: declares adminAction but is not a STAFF route, where it would never be written`,
      );
    }
    if (
      route.adminAction &&
      MUTATING.includes(route.method) &&
      route.adminAction.reason !== 'REQUIRED' &&
      !route.adminAction.because
    ) {
      problems.push(
        `${label}: a mutating admin route collects a reason (reason: 'REQUIRED') or says in "because" why it does not — an administrative change nobody has to justify is what the log exists to prevent`,
      );
    }
    // The pairing that `/admin/disputes/:id/decide` shipped broken: a route that demands a reason
    // whose body cannot carry one is refused by its own middleware on every request, from every
    // client, forever. Checked here rather than trusted to review, because the two halves live in
    // different files and a 400 on a staff-only write is not something anybody runs into by accident.
    if (route.adminAction && route.adminAction.reason !== 'NONE') {
      const field = route.adminAction.member ?? 'reason';
      const body = route.schema.body;
      if (body !== undefined && !accepts(body, field)) {
        problems.push(
          `${label}: requires a reason in "${field}", but its body schema has no such field — ` +
            'no client could ever satisfy it. Add the field, or name the one that carries the ' +
            'justification with adminAction.member',
        );
      }
    }
    if (route.adminAction?.reason !== 'NONE' && route.adminAction && !MUTATING.includes(route.method)) {
      problems.push(
        `${label}: cannot collect a reason — it has no body to carry one in. Use reason: 'NONE'; the row is written either way`,
      );
    }
    // A permission on a route anyone may call reads as protection and is never checked, which is
    // the worst of both: the same reasoning as the idempotency and rate-limit gates above.
    if (route.scope === 'PUBLIC' && route.permission) {
      problems.push(
        `${label}: declares permission "${route.permission}" on a PUBLIC route, where it can never be checked`,
      );
    }
  }

  if (problems.length) {
    throw new Error(`Route registry rejected ${problems.length} route(s):\n  ${problems.join('\n  ')}`);
  }
}
