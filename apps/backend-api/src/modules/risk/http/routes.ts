// The console's risk routes (T-101 §7, with what OP-17, OP-18, OP-44 and OP-45 draw). All STAFF scope, every list
// paginated, every write needing a reason and written to the audit log:
//
//   GET  /admin/risk/cases                          OP-17   the fraud review queue, ranked      risk.view
//   POST /admin/risk/cases                                  open a review on a person           risk.resolve
//   GET  /admin/risk/cases/:id                      OP-18   one review and its evidence         risk.view
//   POST /admin/risk/cases/:id/take                         take it                             risk.resolve
//   POST /admin/risk/cases/:id/restrictions                 pause trades or payouts, freeze     risk.resolve
//   POST /admin/risk/cases/:id/resolve                      cleared, confirmed fraud, escalated risk.resolve
//   POST /admin/risk/restrictions/:id/approve|reject        the second person                   risk.resolve
//   POST /admin/risk/restrictions/:id/lift                  lift one early                      risk.resolve
//   GET  /admin/risk/watchlist                      OP-45   entries of one kind                 risk.view
//   POST /admin/risk/watchlist                              add one                             risk.resolve
//   POST /admin/risk/watchlist/:id/approve|reject|remove                                        risk.resolve
//   GET  /admin/risk/compliance                     OP-44   screening hits                      compliance.view
//
// M13 §7 names `GET /internal/risk/users/:id/active-restrictions` for the modules that gate on it. In this
// monolith they call the same read in process (`isTradeRestricted`, `activeRestrictions`), so there is no
// internal HTTP route to leave open.
import { defineRoute, type RouteDefinition } from '../../../platform/http/route.js';
import * as http from './controllers.js';
import type { RiskHttpDeps } from './controllers.js';
import {
  addEntryBody,
  complianceQuery,
  complianceResponse,
  entryResponse,
  idParams,
  openReviewBody,
  reasonBody,
  resolveBody,
  resolvedResponse,
  restrictBody,
  restrictionResponse,
  reviewDetailResponse,
  reviewListResponse,
  reviewOpenedResponse,
  reviewQuery,
  watchlistQuery,
  watchlistResponse,
} from './validations.js';

const READ = { points: 120, durationSeconds: 60, by: ['user' as const, 'ip' as const] };
const WRITE = { points: 30, durationSeconds: 60, by: ['user' as const, 'ip' as const] };

export function riskRoutes(deps: RiskHttpDeps): RouteDefinition[] {
  return [
    defineRoute({
      method: 'get',
      path: '/admin/risk/cases',
      scope: 'STAFF',
      adminAction: { name: 'ADMIN_RISK_CASES_READ', reason: 'NONE' },
      permission: 'risk.view',
      summary: 'The fraud review queue, ranked by the clock and by what is at risk',
      paginated: 'page',
      rateLimit: READ,
      schema: { query: reviewQuery, response: reviewListResponse },
      handler: (ctx) => http.listReviewsHandler(deps, ctx.query),
    }),
    defineRoute({
      method: 'post',
      path: '/admin/risk/cases',
      scope: 'STAFF',
      adminAction: {
        name: 'ADMIN_RISK_CASES_SET',
        reason: 'NONE',
        because: 'predates T-103; the console does not collect one on this route yet',
      },
      permission: 'risk.resolve',
      summary: 'Open a fraud review on a person',
      retryable: true,
      status: 201,
      rateLimit: WRITE,
      schema: { body: openReviewBody, response: reviewOpenedResponse },
      handler: (ctx) => http.openReviewHandler(deps, ctx, ctx.body),
    }),
    defineRoute({
      method: 'get',
      path: '/admin/risk/cases/:id',
      scope: 'STAFF',
      adminAction: { name: 'ADMIN_RISK_CASES_READ', reason: 'NONE' },
      permission: 'risk.view',
      summary: 'One fraud review: what happened, the evidence and the restrictions',
      rateLimit: READ,
      schema: { params: idParams, response: reviewDetailResponse },
      handler: (ctx) => http.getReviewHandler(deps, ctx, ctx.params.id),
    }),
    defineRoute({
      method: 'post',
      path: '/admin/risk/cases/:id/take',
      scope: 'STAFF',
      adminAction: { name: 'ADMIN_RISK_CASES_TAKE_SET', reason: 'REQUIRED' },
      permission: 'risk.resolve',
      summary: 'Take a fraud review',
      retryable: true,
      rateLimit: WRITE,
      schema: { params: idParams, body: reasonBody, response: resolvedResponse },
      handler: (ctx) => http.takeReviewHandler(deps, ctx, ctx.params.id),
    }),
    defineRoute({
      method: 'post',
      path: '/admin/risk/cases/:id/restrictions',
      scope: 'STAFF',
      adminAction: {
        name: 'ADMIN_RISK_CASES_RESTRICTIONS_SET',
        reason: 'NONE',
        because: 'predates T-103; the console does not collect one on this route yet',
      },
      permission: 'risk.resolve',
      summary:
        'Pause a person’s trades or payouts, or freeze the account; above a limit a second person approves',
      retryable: true,
      status: 201,
      rateLimit: WRITE,
      schema: { params: idParams, body: restrictBody, response: restrictionResponse },
      handler: (ctx) => http.restrictHandler(deps, ctx, ctx.params.id, ctx.body),
    }),
    defineRoute({
      method: 'post',
      path: '/admin/risk/cases/:id/resolve',
      scope: 'STAFF',
      adminAction: {
        name: 'ADMIN_RISK_CASES_RESOLVE_SET',
        reason: 'NONE',
        because: 'predates T-103; the console does not collect one on this route yet',
      },
      permission: 'risk.resolve',
      summary: 'Resolve a fraud review: cleared, confirmed fraud or escalated',
      retryable: true,
      rateLimit: WRITE,
      schema: { params: idParams, body: resolveBody, response: resolvedResponse },
      handler: (ctx) => http.resolveReviewHandler(deps, ctx, ctx.params.id, ctx.body),
    }),
    defineRoute({
      method: 'post',
      path: '/admin/risk/restrictions/:id/approve',
      scope: 'STAFF',
      adminAction: { name: 'ADMIN_RISK_RESTRICTIONS_APPROVE_SET', reason: 'REQUIRED' },
      permission: 'risk.resolve',
      summary: 'Approve a restriction another reviewer asked for',
      retryable: true,
      rateLimit: WRITE,
      schema: { params: idParams, body: reasonBody, response: restrictionResponse },
      handler: (ctx) => http.approveRestrictionHandler(deps, ctx, ctx.params.id, ctx.body),
    }),
    defineRoute({
      method: 'post',
      path: '/admin/risk/restrictions/:id/reject',
      scope: 'STAFF',
      adminAction: { name: 'ADMIN_RISK_RESTRICTIONS_REJECT_SET', reason: 'REQUIRED' },
      permission: 'risk.resolve',
      summary: 'Refuse a restriction another reviewer asked for',
      retryable: true,
      rateLimit: WRITE,
      schema: { params: idParams, body: reasonBody, response: restrictionResponse },
      handler: (ctx) => http.rejectRestrictionHandler(deps, ctx, ctx.params.id, ctx.body),
    }),
    defineRoute({
      method: 'post',
      path: '/admin/risk/restrictions/:id/lift',
      scope: 'STAFF',
      adminAction: { name: 'ADMIN_RISK_RESTRICTIONS_LIFT_SET', reason: 'REQUIRED' },
      permission: 'risk.resolve',
      summary: 'Lift a restriction early',
      retryable: true,
      rateLimit: WRITE,
      schema: { params: idParams, body: reasonBody, response: restrictionResponse },
      handler: (ctx) => http.liftRestrictionHandler(deps, ctx, ctx.params.id, ctx.body),
    }),
    defineRoute({
      method: 'get',
      path: '/admin/risk/watchlist',
      scope: 'STAFF',
      adminAction: { name: 'ADMIN_RISK_WATCHLIST_READ', reason: 'NONE' },
      permission: 'risk.view',
      summary: 'Watchlist and blocklist entries of one kind, with their hits in the last 30 days',
      paginated: 'page',
      rateLimit: READ,
      schema: { query: watchlistQuery, response: watchlistResponse },
      handler: (ctx) => http.listWatchlistHandler(deps, ctx, ctx.query),
    }),
    defineRoute({
      method: 'post',
      path: '/admin/risk/watchlist',
      scope: 'STAFF',
      adminAction: {
        name: 'ADMIN_RISK_WATCHLIST_SET',
        reason: 'NONE',
        because: 'predates T-103; the console does not collect one on this route yet',
      },
      permission: 'risk.resolve',
      summary: 'Add an entry, with a reason and an end date; a block waits for a second person',
      retryable: true,
      status: 201,
      rateLimit: WRITE,
      schema: { body: addEntryBody, response: entryResponse },
      handler: (ctx) => http.addEntryHandler(deps, ctx, ctx.body),
    }),
    ...(['approve', 'reject', 'remove'] as const).map((action) =>
      defineRoute({
        method: 'post',
        path: `/admin/risk/watchlist/:id/${action}`,
        scope: 'STAFF',
        adminAction: { name: `ADMIN_RISK_WATCHLIST_${action.toUpperCase()}`, reason: 'REQUIRED' },
        permission: 'risk.resolve',
        summary: {
          approve: 'Approve a block another reviewer added',
          reject: 'Refuse a block another reviewer added',
          remove: 'Take an entry off the list',
        }[action],
        retryable: true,
        rateLimit: WRITE,
        schema: { params: idParams, body: reasonBody, response: entryResponse },
        handler: (ctx) => http.decideEntryHandler(deps, ctx, ctx.params.id, action, ctx.body),
      }),
    ),
    defineRoute({
      method: 'get',
      path: '/admin/risk/compliance',
      scope: 'STAFF',
      adminAction: { name: 'ADMIN_RISK_COMPLIANCE_READ', reason: 'NONE' },
      permission: 'compliance.view',
      summary: 'Screening hits, in a restricted view for the people named to see them',
      paginated: 'page',
      rateLimit: READ,
      schema: { query: complianceQuery, response: complianceResponse },
      handler: (ctx) => http.complianceHandler(deps, ctx.query),
    }),
  ];
}
