// T-091's routes. Applicant routes are CONSUMER scope and act only on the caller's own application (the
// applicant is not yet a Park member, design §7.3). Staff routes are STAFF scope, every one paginated where
// it lists, behind `park.view` (reads) or `park.manage` (everything that changes something):
//
//   GET  /park/applications/me                           status, and the draft to fill in (PH1-PH6, PA7, PA8)
//   PUT  /park/applications/me                           save the draft (fields and evidence)
//   POST /park/applications/:id/submit                   422 without identity and authorization evidence
//   POST /park/applications/:id/resubmit                 after changes were requested (PA8)
//
//   GET  /admin/park/applications                        the queue, sorted by SLA risk (OP-07)
//   GET  /admin/park/applications/count                  what awaits review (the sidebar's number)
//   GET  /admin/park/applications/:id                    one application and its evidence (OP-08), signs nothing
//   GET  /admin/park/applications/:id/documents/:docType/:slot   one document, signed on request and logged
//   POST /admin/park/applications/:id/assign             take the case
//   POST /admin/park/applications/:id/confirm-authority  the reviewer's own check of the proof
//   POST /admin/park/applications/:id/approve            activation: one transaction
//   POST /admin/park/applications/:id/request-changes
//   POST /admin/park/applications/:id/reject
//
//   POST /admin/park/registrations                       TrustOps-led: start a draft for an existing agent account
//   PUT  /admin/park/registrations/:id                   fill it in and attach evidence
//   POST /admin/park/registrations/:id/submit
//
//   GET  /admin/park/hubs                                all hubs, with state, city and status filters (OP-09)
//   GET  /admin/park/hubs/:id                            one hub, its agents and its history
//   POST /admin/park/hubs/:id/{suspend,reinstate,reverify,change-primary,close,reopen}
import { defineRoute, type RouteDefinition } from '../../../platform/http/route.js';
import * as http from './controllers.js';
import type { ParkHttpDeps } from './controllers.js';
import {
  applicantViewSchema,
  applicationIdParams,
  approveBody,
  assignBody,
  assignResponse,
  changePrimaryBody,
  confirmAuthorityResponse,
  countResponse,
  decisionResponse,
  detailResponse,
  documentParams,
  documentViewResponse,
  draftBody,
  hubDetailResponse,
  hubIdParams,
  hubsQuery,
  hubsResponse,
  lifecycleBody,
  lifecycleResponse,
  myApplicationResponse,
  queueQuery,
  queueResponse,
  reasonBody,
  registerBody,
  rejectBody,
  requestChangesBody,
  reverifyBody,
} from './validations.js';

const READ_BUDGET = { points: 120, durationSeconds: 60, by: ['user' as const, 'ip' as const] };
const WRITE_BUDGET = { points: 30, durationSeconds: 60, by: ['user' as const, 'ip' as const] };
// Saving a draft is a screen of the flow at a time, so it is allowed more often than a decision is.
const DRAFT_BUDGET = { points: 60, durationSeconds: 60, by: ['user' as const, 'ip' as const] };

export function parkRoutes(deps: ParkHttpDeps): RouteDefinition[] {
  const lifecycle = (
    action: string,
    summary: string,
    handler: (typeof http)['suspendHandler'],
  ): RouteDefinition =>
    defineRoute({
      method: 'post',
      path: `/admin/park/hubs/:id/${action}`,
      scope: 'STAFF',
      permission: 'park.manage',
      summary,
      retryable: true,
      rateLimit: WRITE_BUDGET,
      schema: { params: hubIdParams, body: lifecycleBody, response: lifecycleResponse },
      handler: (ctx) => handler(deps, ctx, ctx.params.id, ctx.body),
    });

  return [
    defineRoute({
      method: 'get',
      path: '/park/applications/me',
      scope: 'CONSUMER',
      summary: 'Your Park hub application, or null before you start one',
      rateLimit: READ_BUDGET,
      schema: { response: myApplicationResponse },
      handler: (ctx) => http.myApplicationHandler(deps, ctx),
    }),

    defineRoute({
      method: 'put',
      path: '/park/applications/me',
      scope: 'CONSUMER',
      summary: 'Save your Park hub application draft',
      retryable: true,
      rateLimit: DRAFT_BUDGET,
      schema: { body: draftBody, response: applicantViewSchema },
      handler: (ctx) => http.saveDraftHandler(deps, ctx, ctx.body),
    }),

    defineRoute({
      method: 'post',
      path: '/park/applications/:id/submit',
      scope: 'CONSUMER',
      summary: 'Submit your Park hub application for review',
      retryable: true,
      rateLimit: WRITE_BUDGET,
      schema: { params: applicationIdParams, body: assignBody, response: applicantViewSchema },
      handler: (ctx) => http.submitHandler(deps, ctx, ctx.params.id, 'SUBMIT'),
    }),

    defineRoute({
      method: 'post',
      path: '/park/applications/:id/resubmit',
      scope: 'CONSUMER',
      summary: 'Resubmit your Park hub application after the changes we asked for',
      retryable: true,
      rateLimit: WRITE_BUDGET,
      schema: { params: applicationIdParams, body: assignBody, response: applicantViewSchema },
      handler: (ctx) => http.submitHandler(deps, ctx, ctx.params.id, 'RESUBMIT'),
    }),

    defineRoute({
      method: 'get',
      path: '/admin/park/applications',
      scope: 'STAFF',
      permission: 'park.view',
      summary: 'Park hub applications awaiting a person, by SLA risk',
      paginated: 'page',
      rateLimit: READ_BUDGET,
      schema: { query: queueQuery, response: queueResponse },
      handler: ({ query }) => http.listHandler(deps, query),
    }),

    // Registered before `/:id`, so "count" is never read as an application id.
    defineRoute({
      method: 'get',
      path: '/admin/park/applications/count',
      scope: 'STAFF',
      permission: 'park.view',
      summary: 'How many Park hub applications await review',
      rateLimit: READ_BUDGET,
      schema: { response: countResponse },
      handler: () => http.countHandler(deps),
    }),

    defineRoute({
      method: 'get',
      path: '/admin/park/applications/:id',
      scope: 'STAFF',
      permission: 'park.view',
      summary: 'One Park hub application with its evidence matrix and advisory',
      rateLimit: READ_BUDGET,
      schema: { params: applicationIdParams, response: detailResponse },
      handler: (ctx) => http.detailHandler(deps, ctx.params.id),
    }),

    // The one place a KYC document is signed: on request, one at a time, and written to
    // `file_access_log`. Opening the application above signs nothing.
    defineRoute({
      method: 'get',
      path: '/admin/park/applications/:id/documents/:docType/:slot',
      scope: 'STAFF',
      permission: 'park.view',
      summary: 'Open one document of an application under review: a short-lived signed link, logged',
      rateLimit: READ_BUDGET,
      schema: { params: documentParams, response: documentViewResponse },
      handler: (ctx) => http.documentHandler(deps, ctx, ctx.params.id, ctx.params.docType, ctx.params.slot),
    }),

    defineRoute({
      method: 'post',
      path: '/admin/park/applications/:id/assign',
      scope: 'STAFF',
      permission: 'park.manage',
      summary: 'Take a Park hub application for review',
      retryable: true,
      rateLimit: WRITE_BUDGET,
      schema: { params: applicationIdParams, body: assignBody, response: assignResponse },
      handler: (ctx) => http.assignHandler(deps, ctx, ctx.params.id),
    }),

    defineRoute({
      method: 'post',
      path: '/admin/park/applications/:id/confirm-authority',
      scope: 'STAFF',
      permission: 'park.manage',
      summary: 'Confirm that the applicant’s proof of park authorization is genuine',
      retryable: true,
      rateLimit: WRITE_BUDGET,
      schema: { params: applicationIdParams, body: reasonBody, response: confirmAuthorityResponse },
      handler: (ctx) => http.confirmAuthorityHandler(deps, ctx, ctx.params.id, ctx.body),
    }),

    defineRoute({
      method: 'post',
      path: '/admin/park/applications/:id/approve',
      scope: 'STAFF',
      permission: 'park.manage',
      summary: 'Approve a Park hub application: activation in one transaction',
      retryable: true,
      rateLimit: WRITE_BUDGET,
      schema: { params: applicationIdParams, body: approveBody, response: decisionResponse },
      handler: (ctx) => http.approveHandler(deps, ctx, ctx.params.id, ctx.body),
    }),

    defineRoute({
      method: 'post',
      path: '/admin/park/applications/:id/request-changes',
      scope: 'STAFF',
      permission: 'park.manage',
      summary: 'Ask the applicant to change named documents or fields',
      retryable: true,
      rateLimit: WRITE_BUDGET,
      schema: { params: applicationIdParams, body: requestChangesBody, response: decisionResponse },
      handler: (ctx) => http.requestChangesHandler(deps, ctx, ctx.params.id, ctx.body),
    }),

    defineRoute({
      method: 'post',
      path: '/admin/park/applications/:id/reject',
      scope: 'STAFF',
      permission: 'park.manage',
      summary: 'Reject a Park hub application',
      retryable: true,
      rateLimit: WRITE_BUDGET,
      schema: { params: applicationIdParams, body: rejectBody, response: decisionResponse },
      handler: (ctx) => http.rejectHandler(deps, ctx, ctx.params.id, ctx.body),
    }),

    defineRoute({
      method: 'post',
      path: '/admin/park/registrations',
      scope: 'STAFF',
      permission: 'park.manage',
      summary: 'Start a TrustOps-led hub registration for an existing agent account',
      retryable: true,
      rateLimit: WRITE_BUDGET,
      schema: { body: registerBody, response: applicantViewSchema },
      handler: (ctx) => http.registerHandler(deps, ctx, ctx.body),
    }),

    defineRoute({
      method: 'put',
      path: '/admin/park/registrations/:id',
      scope: 'STAFF',
      permission: 'park.manage',
      summary: 'Fill in a TrustOps-led registration and attach its evidence',
      retryable: true,
      rateLimit: DRAFT_BUDGET,
      schema: { params: applicationIdParams, body: draftBody, response: applicantViewSchema },
      handler: (ctx) => http.saveRegistrationHandler(deps, ctx, ctx.params.id, ctx.body),
    }),

    defineRoute({
      method: 'post',
      path: '/admin/park/registrations/:id/submit',
      scope: 'STAFF',
      permission: 'park.manage',
      summary: 'Submit a TrustOps-led registration to the review queue',
      retryable: true,
      rateLimit: WRITE_BUDGET,
      schema: { params: applicationIdParams, body: assignBody, response: applicantViewSchema },
      handler: (ctx) => http.submitRegistrationHandler(deps, ctx, ctx.params.id),
    }),

    defineRoute({
      method: 'get',
      path: '/admin/park/hubs',
      scope: 'STAFF',
      permission: 'park.view',
      summary: 'All Park hubs, with state, city and status filters',
      paginated: 'page',
      rateLimit: READ_BUDGET,
      schema: { query: hubsQuery, response: hubsResponse },
      handler: ({ query }) => http.hubsHandler(deps, query),
    }),

    defineRoute({
      method: 'get',
      path: '/admin/park/hubs/:id',
      scope: 'STAFF',
      permission: 'park.view',
      summary: 'One Park hub with its agents and lifecycle history',
      rateLimit: READ_BUDGET,
      schema: { params: hubIdParams, response: hubDetailResponse },
      handler: (ctx) => http.hubDetailHandler(deps, ctx.params.id),
    }),

    lifecycle('suspend', 'Suspend a hub: custody rights stop, with a reason', http.suspendHandler),
    lifecycle('reinstate', 'Reinstate a suspended hub', http.reinstateHandler),
    lifecycle('close', 'Temporarily close a hub', http.closeHandler),
    lifecycle('reopen', 'Reopen a temporarily closed hub', http.reopenHandler),

    defineRoute({
      method: 'post',
      path: '/admin/park/hubs/:id/reverify',
      scope: 'STAFF',
      permission: 'park.manage',
      summary: 'Request re-verification: set the authorization review date',
      retryable: true,
      rateLimit: WRITE_BUDGET,
      schema: { params: hubIdParams, body: reverifyBody, response: lifecycleResponse },
      handler: (ctx) => http.reverifyHandler(deps, ctx, ctx.params.id, ctx.body),
    }),

    defineRoute({
      method: 'post',
      path: '/admin/park/hubs/:id/change-primary',
      scope: 'STAFF',
      permission: 'park.manage',
      summary: 'Change the hub’s primary agent',
      retryable: true,
      rateLimit: WRITE_BUDGET,
      schema: { params: hubIdParams, body: changePrimaryBody, response: lifecycleResponse },
      handler: (ctx) => http.changePrimaryHandler(deps, ctx, ctx.params.id, ctx.body),
    }),
  ];
}
