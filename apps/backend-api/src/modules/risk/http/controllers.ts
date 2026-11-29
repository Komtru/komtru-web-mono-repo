// The HTTP layer: turn a request into a service call. Every staff handler requires a STAFF principal and a
// REASON where the action changes something (a 400 without one, M1 §10.6), and hands over the caller's live roles
// and session. The services write the audit row and the event, so a route cannot forget to.
import { isIP } from 'node:net';
import type { Request } from 'express';
import type { z } from 'zod';
import type { Db } from '../../../db/index.js';
import { ApiError } from '../../../platform/errors.js';
import { requireUserId, type Actor } from '../../../platform/http/principal.js';
import { reviewCode, type ReviewStatus } from '../domain/cases.js';
import {
  getReview,
  listReviews,
  openManualReview,
  resolveReview,
  restrictFromReview,
  reviewCounts as countReviews,
  takeReview,
} from '../services/cases.service.js';
import type { RiskPorts, StaffActor } from '../services/ports.js';
import { approveRestriction, liftRestriction, rejectRestriction } from '../services/restrictions.service.js';
import {
  addEntry,
  approveEntry,
  listScreeningHits,
  listWatchlist,
  rejectEntry,
  removeEntry,
  watchlistCounts,
} from '../services/watchlist.service.js';
import type {
  addEntryBody,
  openReviewBody,
  resolveBody,
  restrictBody,
  reviewQuery,
  watchlistQuery,
} from './validations.js';

export interface RiskHttpDeps {
  db: () => Db;
  ports: () => RiskPorts;
  /** `risk.single_reviewer_max_hours`, read through the config accessor. */
  singleReviewerMaxHours: () => Promise<number>;
}

interface Ctx {
  actor: Actor;
  req: Request;
}

const MAX_REASON_LENGTH = 1000;
const SIGN_IN_STAFF = 'Sign in with a staff session';

export function staffActor({ actor, req }: Ctx): StaffActor {
  return {
    userId: requireUserId(actor, SIGN_IN_STAFF),
    roles: actor.principal?.roles ?? [],
    sessionId: actor.principal?.sessionId,
    ip: req.ip !== undefined && isIP(req.ip) ? req.ip : null,
    userAgent: req.get('user-agent') ?? null,
  };
}

/** The body member wins over `X-Admin-Reason`; whitespace counts as missing. 400 without one. */
export function requireReason(req: Request, reason: string | undefined): string {
  const trimmed = (reason ?? req.get('x-admin-reason') ?? '').trim();
  if (trimmed.length > MAX_REASON_LENGTH) {
    throw new ApiError(400, 'VALIDATION_FAILED', 'The reason is too long', undefined, [
      { path: 'reason', message: `At most ${MAX_REASON_LENGTH} characters` },
    ]);
  }
  if (trimmed.length === 0) {
    throw new ApiError(400, 'VALIDATION_FAILED', 'A reason is required', 'Say why you are doing this', [
      { path: 'reason', message: 'Required' },
    ]);
  }
  return trimmed;
}

const deps2 = (deps: RiskHttpDeps) => ({
  db: deps.db(),
  ports: deps.ports(),
  singleReviewerMaxHours: deps.singleReviewerMaxHours,
});

// --- OP-17, OP-18 ------------------------------------------------------------------------------

export async function listReviewsHandler(deps: RiskHttpDeps, query: z.output<typeof reviewQuery>) {
  const db = deps.db();
  const [page, counts] = await Promise.all([
    listReviews(db, { view: query.view, page: query.page, limit: query.limit }),
    countReviews(db),
  ]);
  return { ...page, counts };
}

export async function getReviewHandler(deps: RiskHttpDeps, ctx: Ctx, id: string) {
  return getReview(deps.db(), {
    id,
    viewerUserId: requireUserId(ctx.actor, SIGN_IN_STAFF),
    singleReviewerMaxHours: await deps.singleReviewerMaxHours(),
  });
}

export async function openReviewHandler(deps: RiskHttpDeps, ctx: Ctx, body: z.output<typeof openReviewBody>) {
  const actor = staffActor(ctx);
  const review = await openManualReview(
    { db: deps.db() },
    { actor, subject: body.subject, category: body.category, reason: requireReason(ctx.req, body.reason) },
  );
  return { id: review.id, code: reviewCode(review.caseNumber) };
}

export async function takeReviewHandler(deps: RiskHttpDeps, ctx: Ctx, id: string) {
  const review = await takeReview({ db: deps.db() }, { actor: staffActor(ctx), id });
  return { id: review.id, status: review.status as ReviewStatus };
}

export async function resolveReviewHandler(
  deps: RiskHttpDeps,
  ctx: Ctx,
  id: string,
  body: z.output<typeof resolveBody>,
) {
  const review = await resolveReview(deps2(deps), {
    actor: staffActor(ctx),
    id,
    outcome: body.outcome,
    reason: requireReason(ctx.req, body.reason),
  });
  return { id: review.id, status: review.status as ReviewStatus };
}

export async function restrictHandler(
  deps: RiskHttpDeps,
  ctx: Ctx,
  id: string,
  body: z.output<typeof restrictBody>,
) {
  const { restriction, awaitingApproval } = await restrictFromReview(deps2(deps), {
    actor: staffActor(ctx),
    id,
    type: body.type,
    hours: body.hours,
    reason: requireReason(ctx.req, body.reason),
  });
  return {
    id: restriction.id,
    type: body.type,
    status: restriction.status,
    awaitingApproval,
    expiresAt: restriction.expiresAt?.toISOString() ?? null,
  };
}

const restrictionAnswer = (row: { id: string; type: string; status: string; expiresAt: Date | null }) => ({
  id: row.id,
  type: row.type as 'TRADE_HOLD' | 'PAYOUT_HOLD' | 'FULL_FREEZE',
  status: row.status,
  awaitingApproval: row.status === 'PENDING_APPROVAL',
  expiresAt: row.expiresAt?.toISOString() ?? null,
});

export async function approveRestrictionHandler(
  deps: RiskHttpDeps,
  ctx: Ctx,
  id: string,
  body: { reason?: string | undefined },
) {
  return restrictionAnswer(
    await approveRestriction(
      { db: deps.db(), ports: deps.ports() },
      { actor: staffActor(ctx), id, reason: requireReason(ctx.req, body.reason) },
    ),
  );
}

export async function rejectRestrictionHandler(
  deps: RiskHttpDeps,
  ctx: Ctx,
  id: string,
  body: { reason?: string | undefined },
) {
  return restrictionAnswer(
    await rejectRestriction(
      { db: deps.db() },
      { actor: staffActor(ctx), id, reason: requireReason(ctx.req, body.reason) },
    ),
  );
}

export async function liftRestrictionHandler(
  deps: RiskHttpDeps,
  ctx: Ctx,
  id: string,
  body: { reason?: string | undefined },
) {
  return restrictionAnswer(
    await liftRestriction(
      { db: deps.db(), ports: deps.ports() },
      { actor: staffActor(ctx), id, reason: requireReason(ctx.req, body.reason) },
    ),
  );
}

// --- OP-45, OP-44 ------------------------------------------------------------------------------

export async function listWatchlistHandler(
  deps: RiskHttpDeps,
  ctx: Ctx,
  query: z.output<typeof watchlistQuery>,
) {
  const db = deps.db();
  const viewerUserId = requireUserId(ctx.actor, SIGN_IN_STAFF);
  const [page, counts] = await Promise.all([
    listWatchlist(db, { kind: query.kind, page: query.page, limit: query.limit, viewerUserId }),
    watchlistCounts(db),
  ]);
  return { ...page, counts };
}

const entryAnswer = (row: { id: string; status: string }) => ({
  id: row.id,
  status: row.status as 'PENDING_APPROVAL' | 'ACTIVE' | 'REJECTED' | 'REMOVED',
  awaitingApproval: row.status === 'PENDING_APPROVAL',
});

export async function addEntryHandler(deps: RiskHttpDeps, ctx: Ctx, body: z.output<typeof addEntryBody>) {
  return entryAnswer(
    await addEntry(
      { db: deps.db(), ports: deps.ports() },
      {
        actor: staffActor(ctx),
        kind: body.kind,
        value: body.value,
        effect: body.effect,
        reason: requireReason(ctx.req, body.reason),
        expiresInDays: body.expiresInDays,
      },
    ),
  );
}

export async function decideEntryHandler(
  deps: RiskHttpDeps,
  ctx: Ctx,
  id: string,
  action: 'approve' | 'reject' | 'remove',
  body: { reason?: string | undefined },
) {
  const input = { actor: staffActor(ctx), id, reason: requireReason(ctx.req, body.reason) };
  const run = { approve: approveEntry, reject: rejectEntry, remove: removeEntry }[action];
  return entryAnswer(await run({ db: deps.db(), ports: deps.ports() }, input));
}

export async function complianceHandler(deps: RiskHttpDeps, query: { page: number; limit: number }) {
  const page = await listScreeningHits(deps.db(), query);
  return { ...page, notYetAvailable: ['DATA_REQUESTS' as const, 'LEGAL_REQUESTS' as const] };
}
