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
//   GET  /park/coverage                                  the cities Park serves today (X2, §7.8)
//   GET  /park/coverage/cities/:cityId/hubs              the hubs a seller may choose in one city
//   GET  /park/fees/cash-handling                        the cash handling fee notice, display only (§7.7)
//
//   GET  /park/agent/me                                  the caller's hubs and permission flags (U1)
//   GET  /park/agent/parcels                             parcels at the caller's hubs
//   GET  /park/agent/handovers                           the handover log: counts per period, recent releases (PE1)
//   GET  /park/agent/parcels/:id                         one parcel, with each leg's PIN state (never a PIN)
//   GET  /park/agent/parcels/:id/events                  the custody timeline
//   POST /park/agent/arrivals                            log an arrival by trade code or waybill (U2)
//   POST /park/agent/parcels/:id/inspections             seal state and photo (U3)
//   POST /park/agent/parcels/:id/dispatch                hand to the onward carrier
//   POST /park/agent/parcels/:id/release                 the buyer's pickup PIN, then release (U4)
//   POST /park/agent/parcels/:id/exceptions              an incident report (PA10, U6)
//   POST /park/agent/parcels/:id/evidence                an upload ticket for a custody photo
//
//   GET  /admin/park/hubs                                all hubs, with state, city and status filters (OP-09)
//   GET  /admin/park/hubs/:id                            one hub, its agents and its history
//   POST /admin/park/hubs/:id/{suspend,reinstate,reverify,change-primary,close,reopen}
//   POST /admin/park/parcels/:id/clear-exception        lift a custody hold, which lifts the trade's (TO-PA5)
import { pageRequestSchema } from '@komtru/shared-types';
import { defineRoute, type RouteDefinition } from '../../../platform/http/route.js';
import * as agent from './agent.controller.js';
import type { AgentHttpDeps } from './agent.controller.js';
import * as fees from './fees.controller.js';
import * as handovers from './handovers.controller.js';
import * as coverage from './public.controller.js';
import type { CoverageHttpDeps } from './public.controller.js';
import * as http from './controllers.js';
import type { ParkHttpDeps } from './controllers.js';
import {
  applicantViewSchema,
  cashHandlingFeeResponse,
  handoversQuery,
  handoversResponse,
  arrivalBody,
  clearExceptionBody,
  clearExceptionResponse,
  cityHubsParams,
  cityHubsResponse,
  coverageQuery,
  coverageResponse,
  arrivalResponse,
  evidenceFinalizeParams,
  evidenceFinalizeResponse,
  custodyActionResponse,
  custodyEventsQuery,
  custodyEventsResponse,
  dispatchBody,
  evidenceTicketBody,
  evidenceTicketResponse,
  incidentBody,
  inspectionBody,
  myHubsResponse,
  parcelDetailResponse,
  parcelIdParams,
  parcelsQuery,
  parcelsResponse,
  releaseBody,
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
/**
 * A custody action is one scan or one handover at a counter, so the minute budget is small. The real
 * cap on guessing a PIN is the three attempts on the PIN row plus the per-parcel, per-agent and
 * per-hub Redis budgets in `pin-budget.ts` — the hub is resolved server-side and cannot be a route
 * key, which is why those three do not live here.
 */
const PIN_BUDGET = { points: 12, durationSeconds: 60, by: ['user' as const, 'ip' as const] };
const AGENT_WRITE_BUDGET = { points: 40, durationSeconds: 60, by: ['user' as const, 'ip' as const] };

export function parkRoutes(deps: ParkHttpDeps & AgentHttpDeps & CoverageHttpDeps): RouteDefinition[] {
  const lifecycle = (
    action: string,
    summary: string,
    handler: (typeof http)['suspendHandler'],
  ): RouteDefinition =>
    defineRoute({
      method: 'post',
      path: `/admin/park/hubs/:id/${action}`,
      scope: 'STAFF',
      adminAction: { name: `ADMIN_PARK_HUB_${action.toUpperCase()}`, reason: 'REQUIRED' },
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

    // --- coverage (T-093, design §7.8) ----------------------------------------------------------
    //
    // CONSUMER scope: the seller at the ship step is the reader. Both are paginated and neither
    // names a person at a hub.

    defineRoute({
      method: 'get',
      path: '/park/coverage',
      scope: 'CONSUMER',
      summary: 'The cities Park can carry a parcel for today',
      paginated: 'page',
      rateLimit: READ_BUDGET,
      schema: { query: coverageQuery, response: coverageResponse },
      handler: (ctx) => coverage.coverageHandler(deps, ctx.query),
    }),

    defineRoute({
      method: 'get',
      path: '/park/fees/cash-handling',
      scope: 'CONSUMER',
      summary: 'The Park cash handling fee: paid in cash to the agent at pickup, not through Komtru',
      rateLimit: READ_BUDGET,
      schema: { response: cashHandlingFeeResponse },
      handler: () => fees.cashHandlingFeeHandler(),
    }),

    defineRoute({
      method: 'get',
      path: '/park/coverage/cities/:cityId/hubs',
      scope: 'CONSUMER',
      summary: 'The Park hubs serving one city',
      paginated: 'page',
      rateLimit: READ_BUDGET,
      schema: { params: cityHubsParams, query: coverageQuery, response: cityHubsResponse },
      handler: (ctx) => coverage.cityHubsHandler(deps, ctx.params, ctx.query),
    }),

    // --- the park agent app (T-092, screens U1-U6 and PA10) ------------------------------------
    //
    // `LOGISTICS` scope and no RBAC permission: design §7.3 adds no fourth scope, and what a Park
    // agent may do is their hub assignment's flags, re-read from the database on every request, not
    // a staff permission from the catalogue.

    defineRoute({
      method: 'get',
      path: '/park/agent/me',
      scope: 'LOGISTICS',
      summary: 'The hubs you are an agent at, and what you may do at each',
      paginated: 'page',
      rateLimit: READ_BUDGET,
      schema: { query: pageRequestSchema, response: myHubsResponse },
      handler: (ctx) => agent.myHubsHandler(deps, ctx, ctx.query),
    }),

    defineRoute({
      method: 'get',
      path: '/park/agent/parcels',
      scope: 'LOGISTICS',
      summary: 'Parcels at the hubs you are an agent at',
      paginated: 'page',
      rateLimit: READ_BUDGET,
      schema: { query: parcelsQuery, response: parcelsResponse },
      handler: (ctx) => agent.parcelsHandler(deps, ctx, ctx.query),
    }),

    defineRoute({
      method: 'get',
      path: '/park/agent/handovers',
      scope: 'LOGISTICS',
      summary: 'Handovers at your hubs: counts per period and the most recent releases',
      paginated: 'page',
      rateLimit: READ_BUDGET,
      schema: { query: handoversQuery, response: handoversResponse },
      handler: (ctx) => handovers.handoversHandler(deps, ctx, ctx.query),
    }),

    // Registered before `/:id`, so "arrivals" is never read as a parcel id.
    defineRoute({
      method: 'post',
      path: '/park/agent/arrivals',
      scope: 'LOGISTICS',
      summary: 'Log a parcel arriving, by trade code or waybill',
      retryable: true,
      rateLimit: PIN_BUDGET,
      schema: { body: arrivalBody, response: arrivalResponse },
      handler: (ctx) => agent.arrivalHandler(deps, ctx, ctx.body),
    }),

    defineRoute({
      method: 'get',
      path: '/park/agent/parcels/:id',
      scope: 'LOGISTICS',
      summary: 'One parcel your hub holds',
      rateLimit: READ_BUDGET,
      schema: { params: parcelIdParams, response: parcelDetailResponse },
      handler: (ctx) => agent.parcelDetailHandler(deps, ctx, ctx.params.id),
    }),

    defineRoute({
      method: 'get',
      path: '/park/agent/parcels/:id/events',
      scope: 'LOGISTICS',
      summary: 'The custody timeline of a parcel your hub holds',
      paginated: 'page',
      rateLimit: READ_BUDGET,
      schema: { params: parcelIdParams, query: custodyEventsQuery, response: custodyEventsResponse },
      handler: (ctx) => agent.custodyEventsHandler(deps, ctx, ctx.params.id, ctx.query),
    }),

    defineRoute({
      method: 'post',
      path: '/park/agent/parcels/:id/inspections',
      scope: 'LOGISTICS',
      summary: 'Record the seal state and a photo of a parcel in custody',
      retryable: true,
      rateLimit: AGENT_WRITE_BUDGET,
      schema: { params: parcelIdParams, body: inspectionBody, response: custodyActionResponse },
      handler: (ctx) => agent.inspectionHandler(deps, ctx, ctx.params.id, ctx.body),
    }),

    defineRoute({
      method: 'post',
      path: '/park/agent/parcels/:id/dispatch',
      scope: 'LOGISTICS',
      summary: 'Hand a parcel to the onward carrier',
      retryable: true,
      rateLimit: AGENT_WRITE_BUDGET,
      schema: { params: parcelIdParams, body: dispatchBody, response: custodyActionResponse },
      handler: (ctx) => agent.dispatchHandler(deps, ctx, ctx.params.id, ctx.body),
    }),

    defineRoute({
      method: 'post',
      path: '/park/agent/parcels/:id/release',
      scope: 'LOGISTICS',
      summary: 'Check the buyer’s pickup PIN and release the parcel',
      retryable: true,
      rateLimit: PIN_BUDGET,
      schema: { params: parcelIdParams, body: releaseBody, response: custodyActionResponse },
      handler: (ctx) => agent.releaseHandler(deps, ctx, ctx.params.id, ctx.body),
    }),

    defineRoute({
      method: 'post',
      path: '/park/agent/parcels/:id/exceptions',
      scope: 'LOGISTICS',
      summary: 'Report an incident on a parcel in custody',
      retryable: true,
      rateLimit: AGENT_WRITE_BUDGET,
      schema: { params: parcelIdParams, body: incidentBody, response: custodyActionResponse },
      handler: (ctx) => agent.incidentHandler(deps, ctx, ctx.params.id, ctx.body),
    }),

    defineRoute({
      method: 'post',
      path: '/park/agent/parcels/:id/evidence',
      scope: 'LOGISTICS',
      summary: 'Get an upload ticket for a custody photo, stamped with your hub',
      retryable: true,
      rateLimit: AGENT_WRITE_BUDGET,
      schema: { params: parcelIdParams, body: evidenceTicketBody, response: evidenceTicketResponse },
      handler: (ctx) => agent.evidenceTicketHandler(deps, ctx, ctx.params.id, ctx.body),
    }),

    defineRoute({
      method: 'post',
      path: '/park/agent/parcels/:id/evidence/:fileId/finalize',
      scope: 'LOGISTICS',
      summary: 'Tell the server the custody photo landed; a job confirms it with the provider',
      /**
       * Retryable, where the consumer finalize route is not.
       *
       * Both are idempotent by construction — a READY row comes back unchanged and the job id is the
       * file id, so a repeat cannot queue a second reconciliation. The difference is the client: the
       * agent app replays this from an offline queue on a motor park's connection, and every other
       * write on that surface is gate-backed.
       */
      retryable: true,
      status: 202,
      rateLimit: AGENT_WRITE_BUDGET,
      schema: { params: evidenceFinalizeParams, response: evidenceFinalizeResponse },
      handler: (ctx) => agent.evidenceFinalizeHandler(deps, ctx, ctx.params.id, ctx.params.fileId),
    }),

    defineRoute({
      method: 'get',
      path: '/admin/park/applications',
      scope: 'STAFF',
      adminAction: { name: 'ADMIN_PARK_APPLICATIONS_READ', reason: 'NONE' },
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
      adminAction: { name: 'ADMIN_PARK_APPLICATIONS_COUNT_READ', reason: 'NONE' },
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
      adminAction: { name: 'ADMIN_PARK_APPLICATIONS_READ', reason: 'NONE' },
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
      adminAction: { name: 'ADMIN_PARK_APPLICATIONS_DOCUMENTS_READ', reason: 'NONE' },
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
      adminAction: {
        name: 'ADMIN_PARK_APPLICATIONS_ASSIGN_SET',
        reason: 'NONE',
        because: 'predates T-103; the console does not collect one on this route yet',
      },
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
      adminAction: { name: 'ADMIN_PARK_APPLICATIONS_CONFIRM_AUTHORITY_SET', reason: 'REQUIRED' },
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
      adminAction: { name: 'ADMIN_PARK_APPLICATIONS_APPROVE_SET', reason: 'REQUIRED' },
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
      adminAction: { name: 'ADMIN_PARK_APPLICATIONS_REQUEST_CHANGES_SET', reason: 'REQUIRED' },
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
      adminAction: { name: 'ADMIN_PARK_APPLICATIONS_REJECT_SET', reason: 'REQUIRED' },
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
      adminAction: {
        name: 'ADMIN_PARK_REGISTRATIONS_SET',
        reason: 'NONE',
        because: 'predates T-103; the console does not collect one on this route yet',
      },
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
      adminAction: {
        name: 'ADMIN_PARK_REGISTRATIONS_SET',
        reason: 'NONE',
        because: 'predates T-103; the console does not collect one on this route yet',
      },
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
      adminAction: {
        name: 'ADMIN_PARK_REGISTRATIONS_SUBMIT_SET',
        reason: 'NONE',
        because: 'predates T-103; the console does not collect one on this route yet',
      },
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
      adminAction: { name: 'ADMIN_PARK_HUBS_READ', reason: 'NONE' },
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
      adminAction: { name: 'ADMIN_PARK_HUBS_READ', reason: 'NONE' },
      permission: 'park.view',
      summary: 'One Park hub with its agents and lifecycle history',
      rateLimit: READ_BUDGET,
      schema: { params: hubIdParams, response: hubDetailResponse },
      handler: (ctx) => http.hubDetailHandler(deps, ctx.params.id),
    }),

    // F-062: the exit from a custody hold. Retryable and safe to repeat — a parcel that is no longer
    // frozen answers `cleared: false` and writes nothing.
    defineRoute({
      method: 'post',
      path: '/admin/park/parcels/:id/clear-exception',
      scope: 'STAFF',
      adminAction: { name: 'ADMIN_PARK_PARCELS_CLEAR_EXCEPTION_SET', reason: 'REQUIRED' },
      permission: 'park.manage',
      summary: 'Lift a parcel’s custody hold, which lifts the trade’s PARK_EXCEPTION hold (TO-PA5)',
      retryable: true,
      rateLimit: WRITE_BUDGET,
      schema: { params: parcelIdParams, body: clearExceptionBody, response: clearExceptionResponse },
      handler: (ctx) => http.clearParcelExceptionHandler(deps, ctx, ctx.params.id, ctx.body),
    }),

    lifecycle('suspend', 'Suspend a hub: custody rights stop, with a reason', http.suspendHandler),
    lifecycle('reinstate', 'Reinstate a suspended hub', http.reinstateHandler),
    lifecycle('close', 'Temporarily close a hub', http.closeHandler),
    lifecycle('reopen', 'Reopen a temporarily closed hub', http.reopenHandler),

    defineRoute({
      method: 'post',
      path: '/admin/park/hubs/:id/reverify',
      scope: 'STAFF',
      adminAction: { name: 'ADMIN_PARK_HUBS_REVERIFY_SET', reason: 'REQUIRED' },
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
      adminAction: { name: 'ADMIN_PARK_HUBS_CHANGE_PRIMARY_SET', reason: 'REQUIRED' },
      permission: 'park.manage',
      summary: 'Change the hub’s primary agent',
      retryable: true,
      rateLimit: WRITE_BUDGET,
      schema: { params: hubIdParams, body: changePrimaryBody, response: lifecycleResponse },
      handler: (ctx) => http.changePrimaryHandler(deps, ctx, ctx.params.id, ctx.body),
    }),
  ];
}
