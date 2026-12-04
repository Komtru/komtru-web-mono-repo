// T-091's HTTP layer: turn a request into a service call. Every staff handler requires a STAFF principal,
// requires a REASON where the action changes something (a 400 without one, M1 section 10.6), and hands
// over the caller's live roles and session. The services write the log, the audit rows and the events,
// so a route cannot forget to.
import { isIP } from 'node:net';
import type { Request } from 'express';
import type { z } from 'zod';
import type { Db } from '../../../db/index.js';
import { ApiError } from '../../../platform/errors.js';
import { requireUserId, type Actor } from '../../../platform/http/principal.js';
import type { Logger } from '../../../platform/logger.js';
import type { DocumentType } from '../domain/application.js';
import type { StaffActor } from '../services/audit.js';
import {
  getMyApplication,
  saveDraft,
  submitApplication,
  type DraftInput,
  type SubmitMode,
} from '../services/application.service.js';
import {
  changePrimaryAgent,
  closeHub,
  getHubDetail,
  listHubs,
  reinstateHub,
  reopenHub,
  requestReverification,
  suspendHub,
  type HubResult,
} from '../services/lifecycle.service.js';
import type { ParkPorts } from '../services/ports.js';
import { clearParcelException } from '../services/exception.service.js';
import {
  registerDraft,
  saveRegistrationDraft,
  submitRegistration,
} from '../services/registration.service.js';
import {
  assignApplication,
  confirmAuthority,
  countAwaitingReview,
  decideApplication,
  getApplicationDetail,
  listApplications,
  viewDocument,
} from '../services/review.service.js';
import type {
  approveBody,
  changePrimaryBody,
  draftBody,
  hubsQuery,
  queueQuery,
  registerBody,
  rejectBody,
  requestChangesBody,
  reverifyBody,
} from './validations.js';

export interface ParkHttpDeps {
  db: () => Db;
  ports: () => ParkPorts;
  logger: () => Logger;
}

interface Ctx {
  actor: Actor;
  req: Request;
}

const MAX_REASON_LENGTH = 1000;
const SIGN_IN_STAFF = 'Sign in with a staff session';
const SIGN_IN_APPLY = 'Sign in to apply to run a Park hub';

const deps3 = (deps: ParkHttpDeps) => ({ db: deps.db(), ports: deps.ports(), logger: deps.logger() });

/** The draft input with the keys the caller did not send left out, which `exactOptionalPropertyTypes` insists on. */
const draftOf = (body: z.output<typeof draftBody>): DraftInput => ({
  ...(body.operatorName === undefined ? {} : { operatorName: body.operatorName }),
  ...(body.branchName === undefined ? {} : { branchName: body.branchName }),
  ...(body.addressLine === undefined ? {} : { addressLine: body.addressLine }),
  ...(body.landmark === undefined ? {} : { landmark: body.landmark }),
  ...(body.stateId === undefined ? {} : { stateId: body.stateId }),
  ...(body.cityId === undefined ? {} : { cityId: body.cityId }),
  ...(body.operatingHours === undefined ? {} : { operatingHours: body.operatingHours }),
  ...(body.contactPhone === undefined ? {} : { contactPhone: body.contactPhone }),
  ...(body.applicantFullName === undefined ? {} : { applicantFullName: body.applicantFullName }),
  ...(body.documents === undefined ? {} : { documents: body.documents }),
  ...(body.removeDocuments === undefined ? {} : { removeDocuments: body.removeDocuments }),
});

// --- applicant ---------------------------------------------------------------------------------

export const myApplicationHandler = (deps: ParkHttpDeps, { actor }: Ctx) =>
  getMyApplication(deps3(deps), requireUserId(actor, SIGN_IN_APPLY));

export const saveDraftHandler = (deps: ParkHttpDeps, { actor }: Ctx, body: z.output<typeof draftBody>) =>
  saveDraft(deps3(deps), requireUserId(actor, SIGN_IN_APPLY), draftOf(body));

export const submitHandler = (deps: ParkHttpDeps, { actor }: Ctx, applicationId: string, mode: SubmitMode) =>
  submitApplication(deps3(deps), { userId: requireUserId(actor, SIGN_IN_APPLY), applicationId, mode });

// --- staff -------------------------------------------------------------------------------------

/** The caller as the services want it, read off the principal built from the database this request. */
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

export const listHandler = (deps: ParkHttpDeps, query: z.output<typeof queueQuery>) =>
  listApplications(deps3(deps), {
    status: query.status,
    cityId: query.cityId,
    stateId: query.stateId,
    show: query.show,
    page: query.page,
    limit: query.limit,
  });

export const countHandler = (deps: ParkHttpDeps) => countAwaitingReview(deps.db());

export const detailHandler = (deps: ParkHttpDeps, applicationId: string) =>
  getApplicationDetail(deps3(deps), { applicationId });

export const documentHandler = (
  deps: ParkHttpDeps,
  ctx: Ctx,
  applicationId: string,
  docType: DocumentType,
  slot: number,
) => viewDocument(deps3(deps), { applicationId, docType, slot, viewer: staffActor(ctx) });

export const assignHandler = (deps: ParkHttpDeps, ctx: Ctx, applicationId: string) =>
  assignApplication(deps.db(), { actor: staffActor(ctx), applicationId });

export const confirmAuthorityHandler = (
  deps: ParkHttpDeps,
  ctx: Ctx,
  applicationId: string,
  body: { reason?: string | undefined },
) =>
  confirmAuthority(deps3(deps), {
    actor: staffActor(ctx),
    applicationId,
    reason: requireReason(ctx.req, body.reason),
  });

type DecisionBody = z.output<typeof approveBody> | z.output<typeof rejectBody>;

export const approveHandler = (deps: ParkHttpDeps, ctx: Ctx, applicationId: string, body: DecisionBody) =>
  decideApplication(deps3(deps), {
    actor: staffActor(ctx),
    applicationId,
    decision: { outcome: 'APPROVE' },
    reason: requireReason(ctx.req, body.reason),
    policyCitation: body.policyCitation,
  });

export const rejectHandler = (deps: ParkHttpDeps, ctx: Ctx, applicationId: string, body: DecisionBody) =>
  decideApplication(deps3(deps), {
    actor: staffActor(ctx),
    applicationId,
    decision: { outcome: 'REJECT' },
    reason: requireReason(ctx.req, body.reason),
    policyCitation: body.policyCitation,
  });

export const requestChangesHandler = (
  deps: ParkHttpDeps,
  ctx: Ctx,
  applicationId: string,
  body: z.output<typeof requestChangesBody>,
) =>
  decideApplication(deps3(deps), {
    actor: staffActor(ctx),
    applicationId,
    decision: {
      outcome: 'REQUEST_CHANGES',
      requested: body.requested.map((item) => ({
        kind: item.kind,
        key: item.key,
        ...(item.note === undefined ? {} : { note: item.note }),
      })),
    },
    reason: requireReason(ctx.req, body.reason),
    policyCitation: body.policyCitation,
  });

// --- staff registration ------------------------------------------------------------------------

export const registerHandler = (deps: ParkHttpDeps, ctx: Ctx, body: z.output<typeof registerBody>) =>
  registerDraft(deps3(deps), { actor: staffActor(ctx), agentUserId: body.agentUserId, draft: draftOf(body) });

export const saveRegistrationHandler = (
  deps: ParkHttpDeps,
  ctx: Ctx,
  applicationId: string,
  body: z.output<typeof draftBody>,
) => saveRegistrationDraft(deps3(deps), { actor: staffActor(ctx), applicationId, draft: draftOf(body) });

export const submitRegistrationHandler = (deps: ParkHttpDeps, ctx: Ctx, applicationId: string) =>
  submitRegistration(deps3(deps), { actor: staffActor(ctx), applicationId });

// --- hubs --------------------------------------------------------------------------------------

export const hubsHandler = (deps: ParkHttpDeps, query: z.output<typeof hubsQuery>) =>
  listHubs(deps.db(), deps.ports(), {
    status: query.status,
    operatingState: query.operatingState,
    cityId: query.cityId,
    stateId: query.stateId,
    q: query.q,
    page: query.page,
    limit: query.limit,
  });

export const hubDetailHandler = (deps: ParkHttpDeps, hubId: string) =>
  getHubDetail(deps.db(), deps.ports(), hubId);

type Lifecycle = (db: Db, input: { actor: StaffActor; hubId: string; reason: string }) => Promise<HubResult>;

const lifecycleHandler =
  (run: Lifecycle) => (deps: ParkHttpDeps, ctx: Ctx, hubId: string, body: { reason?: string | undefined }) =>
    run(deps.db(), { actor: staffActor(ctx), hubId, reason: requireReason(ctx.req, body.reason) });

export const suspendHandler = lifecycleHandler(suspendHub);
export const reinstateHandler = lifecycleHandler(reinstateHub);
export const closeHandler = lifecycleHandler(closeHub);
export const reopenHandler = lifecycleHandler(reopenHub);

export const reverifyHandler = (
  deps: ParkHttpDeps,
  ctx: Ctx,
  hubId: string,
  body: z.output<typeof reverifyBody>,
) =>
  requestReverification(deps.db(), {
    actor: staffActor(ctx),
    hubId,
    reason: requireReason(ctx.req, body.reason),
    reviewDueAt: body.reviewDueAt,
  });

export const changePrimaryHandler = (
  deps: ParkHttpDeps,
  ctx: Ctx,
  hubId: string,
  body: z.output<typeof changePrimaryBody>,
) =>
  changePrimaryAgent(deps.db(), {
    actor: staffActor(ctx),
    hubId,
    reason: requireReason(ctx.req, body.reason),
    newPrimaryUserId: body.newPrimaryUserId,
  });

// --- custody holds (F-062) ---------------------------------------------------------------------

/**
 * TO-PA5's "clear for another attempt": TrustOps lifts a custody hold, which lifts the trade's
 * `PARK_EXCEPTION` hold with it.
 *
 * T-095 owns the screen and the other two answers ("keep held", "escalate"). This exists because a
 * hold with no exit freezes the escrow with no way back — not to pre-empt that ticket.
 */
export const clearParcelExceptionHandler = (
  deps: ParkHttpDeps,
  ctx: Ctx,
  parcelId: string,
  body: { reason?: string | undefined },
) =>
  clearParcelException(deps.db(), {
    actor: staffActor(ctx),
    parcelId,
    reason: requireReason(ctx.req, body.reason),
  });
