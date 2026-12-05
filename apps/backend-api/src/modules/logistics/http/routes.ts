// m2 §5: two audiences, two route groups, each scoped by construction.
//
// Admin routes are STAFF with `logistics.manage` on every one, so the platform's route table refuses a
// consumer, a logistics session or a staff member without the permission before a handler runs.
// Portal routes are LOGISTICS on every one; ADMIN-vs-OPERATOR is this module's own check in the
// controller, because a POC role is not a staff permission (m2 §2).
import { defineRoute, type RouteDefinition } from '../../../platform/http/route.js';
import * as http from './controllers.js';
import {
  adminPackagesQuery,
  advancePackageBody,
  companiesQuery,
  companiesResponse,
  companySchema,
  idParams,
  invitationSchema,
  invitationsQuery,
  invitationsResponse,
  inviteBody,
  inviteOutcomeSchema,
  memberSchema,
  membersQuery,
  membersResponse,
  onboardBody,
  onboardResponse,
  packageContactResponse,
  packageDetailSchema,
  packagesResponse,
  portalMeResponse,
  portalPackagesQuery,
  rejectPackageBody,
  revealContactBody,
  updateCompanyBody,
  updateMemberBody,
} from './validations.js';

const READ_BUDGET = { points: 120, durationSeconds: 60, by: ['user' as const, 'ip' as const] };
const WRITE_BUDGET = { points: 30, durationSeconds: 60, by: ['user' as const, 'ip' as const] };

export const LOGISTICS_MANAGE = 'logistics.manage';

export function logisticsRoutes(deps: http.LogisticsHttpDeps): RouteDefinition[] {
  return [
    // ── Admin (operations-app) ───────────────────────────────────────────────────────────────────
    defineRoute({
      method: 'post',
      path: '/admin/logistics/companies',
      scope: 'STAFF',
      adminAction: {
        name: 'ADMIN_LOGISTICS_COMPANIES_SET',
        reason: 'NONE',
        because: 'predates T-103; the console does not collect one on this route yet',
      },
      permission: LOGISTICS_MANAGE,
      summary: 'Onboard a logistics company with its first POC, linked or pending their signup',
      // A retried onboarding must not create the company twice.
      retryable: true,
      status: 201,
      rateLimit: WRITE_BUDGET,
      schema: { body: onboardBody, response: onboardResponse },
      handler: (ctx) => http.onboardHandler(deps, ctx.actor, ctx.req, ctx.body),
    }),

    defineRoute({
      method: 'get',
      path: '/admin/logistics/companies',
      scope: 'STAFF',
      adminAction: { name: 'ADMIN_LOGISTICS_COMPANIES_READ', reason: 'NONE' },
      permission: LOGISTICS_MANAGE,
      summary: 'Logistics companies, Park first, by status',
      paginated: 'page',
      rateLimit: READ_BUDGET,
      schema: { query: companiesQuery, response: companiesResponse },
      handler: (ctx) => http.listCompaniesHandler(deps, ctx.query),
    }),

    defineRoute({
      method: 'patch',
      path: '/admin/logistics/companies/:id',
      scope: 'STAFF',
      adminAction: {
        name: 'ADMIN_LOGISTICS_COMPANIES_SET',
        reason: 'NONE',
        because: 'predates T-103; the console does not collect one on this route yet',
      },
      permission: LOGISTICS_MANAGE,
      summary: 'Rename a logistics company, or enable or disable it for new packages',
      // Setting a name or a status twice leaves the same row.
      retryable: false,
      rateLimit: WRITE_BUDGET,
      schema: { params: idParams, body: updateCompanyBody, response: companySchema },
      handler: (ctx) => http.updateCompanyHandler(deps, ctx.actor, ctx.req, ctx.params.id, ctx.body),
    }),

    defineRoute({
      method: 'get',
      path: '/admin/logistics/companies/:id/members',
      scope: 'STAFF',
      adminAction: { name: 'ADMIN_LOGISTICS_COMPANIES_MEMBERS_READ', reason: 'NONE' },
      permission: LOGISTICS_MANAGE,
      summary: "A logistics company's POCs and their status, for support",
      paginated: 'page',
      rateLimit: READ_BUDGET,
      schema: { params: idParams, query: membersQuery, response: membersResponse },
      handler: (ctx) => http.adminMembersHandler(deps, ctx.params.id, ctx.query),
    }),

    // ── Portal (logistics-ops); the company is always the caller's ───────────────────────────────
    defineRoute({
      method: 'get',
      path: '/logistics/me',
      scope: 'LOGISTICS',
      summary: 'Your logistics company and your role in it',
      rateLimit: READ_BUDGET,
      schema: { response: portalMeResponse },
      handler: (ctx) => http.portalMeHandler(deps, ctx.actor),
    }),

    defineRoute({
      method: 'post',
      path: '/logistics/members',
      scope: 'LOGISTICS',
      summary: 'Invite a POC to your company: added at once, or pending their signup',
      retryable: true,
      status: 201,
      rateLimit: WRITE_BUDGET,
      schema: { body: inviteBody, response: inviteOutcomeSchema },
      handler: (ctx) => http.portalInviteHandler(deps, ctx.actor, ctx.req, ctx.body),
    }),

    defineRoute({
      method: 'get',
      path: '/logistics/members',
      scope: 'LOGISTICS',
      summary: "Your company's POCs, by status",
      paginated: 'page',
      rateLimit: READ_BUDGET,
      schema: { query: membersQuery, response: membersResponse },
      handler: (ctx) => http.portalMembersHandler(deps, ctx.actor, ctx.query),
    }),

    defineRoute({
      method: 'patch',
      path: '/logistics/members/:id',
      scope: 'LOGISTICS',
      summary: "Change a POC's role, or remove them from your company",
      // A role set twice is the same role; a second removal is a 409 that changes nothing.
      retryable: false,
      rateLimit: WRITE_BUDGET,
      schema: { params: idParams, body: updateMemberBody, response: memberSchema },
      handler: (ctx) => http.portalUpdateMemberHandler(deps, ctx.actor, ctx.req, ctx.params.id, ctx.body),
    }),

    defineRoute({
      method: 'get',
      path: '/logistics/invitations',
      scope: 'LOGISTICS',
      summary: "Your company's invitations to people who have not signed up yet",
      paginated: 'page',
      rateLimit: READ_BUDGET,
      schema: { query: invitationsQuery, response: invitationsResponse },
      handler: (ctx) => http.portalInvitationsHandler(deps, ctx.actor, ctx.query),
    }),

    defineRoute({
      method: 'delete',
      path: '/logistics/invitations/:id',
      scope: 'LOGISTICS',
      summary: 'Withdraw a pending invitation',
      // A second cancel is a 404 that changes nothing.
      retryable: false,
      rateLimit: WRITE_BUDGET,
      schema: { params: idParams, response: invitationSchema },
      handler: (ctx) => http.portalCancelInvitationHandler(deps, ctx.actor, ctx.req, ctx.params.id),
    }),

    // ── Packages, staff side (T-087, m2 §5a): read-only, across every company ───────────────────
    defineRoute({
      method: 'get',
      path: '/admin/logistics/packages',
      scope: 'STAFF',
      adminAction: { name: 'ADMIN_LOGISTICS_PACKAGES_READ', reason: 'NONE' },
      permission: LOGISTICS_MANAGE,
      summary: 'Every in-flight package, by status, company and request date',
      paginated: 'page',
      rateLimit: READ_BUDGET,
      schema: { query: adminPackagesQuery, response: packagesResponse },
      handler: (ctx) => http.adminPackagesHandler(deps, ctx.query),
    }),

    defineRoute({
      method: 'get',
      path: '/admin/logistics/packages/:id',
      scope: 'STAFF',
      adminAction: { name: 'ADMIN_LOGISTICS_PACKAGES_READ', reason: 'NONE' },
      permission: LOGISTICS_MANAGE,
      summary: 'One package and its whole status history',
      rateLimit: READ_BUDGET,
      schema: { params: idParams, response: packageDetailSchema },
      handler: (ctx) => http.adminPackageHandler(deps, ctx.params.id),
    }),

    // ── Packages, portal side (T-087, m2 §5b): the caller's own company, always ──────────────────
    //
    // Every one of the four writes is `retryable: true`. Two different things make them safe to
    // repeat and both are wanted: the idempotency gate replays an answer for the same key, and the
    // service itself returns the package untouched when it is already where the call asks for — so
    // a double tap on a flaky connection neither double-writes nor shows the person a 409 they
    // cannot act on.
    defineRoute({
      method: 'get',
      path: '/logistics/packages',
      scope: 'LOGISTICS',
      summary: "Your company's packages, by status, the waiting ones first",
      paginated: 'page',
      rateLimit: READ_BUDGET,
      schema: { query: portalPackagesQuery, response: packagesResponse },
      handler: (ctx) => http.portalPackagesHandler(deps, ctx.actor, ctx.query),
    }),

    defineRoute({
      method: 'get',
      path: '/logistics/packages/:id',
      scope: 'LOGISTICS',
      summary: 'One of your packages, with its pipeline so far',
      rateLimit: READ_BUDGET,
      schema: { params: idParams, response: packageDetailSchema },
      handler: (ctx) => http.portalPackageHandler(deps, ctx.actor, ctx.params.id),
    }),

    defineRoute({
      method: 'post',
      path: '/logistics/packages/:id/accept',
      scope: 'LOGISTICS',
      summary: 'Take on a requested package; it becomes yours to move',
      retryable: true,
      rateLimit: WRITE_BUDGET,
      schema: { params: idParams, response: packageDetailSchema },
      handler: (ctx) => http.portalAcceptPackageHandler(deps, ctx.actor, ctx.params.id),
    }),

    defineRoute({
      method: 'post',
      path: '/logistics/packages/:id/reject',
      scope: 'LOGISTICS',
      summary: 'Decline a requested package, with the reason the seller will read',
      retryable: true,
      rateLimit: WRITE_BUDGET,
      schema: { params: idParams, body: rejectPackageBody, response: packageDetailSchema },
      handler: (ctx) => http.portalRejectPackageHandler(deps, ctx.actor, ctx.params.id, ctx.body),
    }),

    defineRoute({
      method: 'post',
      path: '/logistics/packages/:id/advance',
      scope: 'LOGISTICS',
      summary: 'Move a package to the next stage; a tracking number is required at SHIPPED',
      retryable: true,
      rateLimit: WRITE_BUDGET,
      schema: { params: idParams, body: advancePackageBody, response: packageDetailSchema },
      handler: (ctx) => http.portalAdvancePackageHandler(deps, ctx.actor, ctx.params.id, ctx.body),
    }),

    defineRoute({
      method: 'post',
      path: '/logistics/packages/:id/deliver',
      scope: 'LOGISTICS',
      summary: 'The buyer has it: a delivery signal the trade weighs for itself',
      retryable: true,
      rateLimit: WRITE_BUDGET,
      schema: { params: idParams, response: packageDetailSchema },
      handler: (ctx) => http.portalDeliverPackageHandler(deps, ctx.actor, ctx.params.id),
    }),

    /**
     * The one route that answers a phone number, and only at the step it belongs to (owner
     * decision, 2026-12-05).
     *
     * `retryable: false`, unlike the four writes above, and for two reasons that point the same
     * way. The idempotency gate stores the response body to replay it, and a stored phone number
     * is a copy of somebody's number in a second table for no gain. And a repeat here *should*
     * do the whole thing again: a second look at a number is a second disclosure, and the Trust
     * Trail should say so rather than replaying the first one silently. Nothing is written that a
     * repeat could duplicate wrongly — the package does not move.
     */
    defineRoute({
      method: 'post',
      path: '/logistics/packages/:id/contact',
      scope: 'LOGISTICS',
      summary: "The party's number for the step you are on: pickup while ACCEPTED, delivery while SHIPPED",
      retryable: false,
      rateLimit: WRITE_BUDGET,
      schema: { params: idParams, body: revealContactBody, response: packageContactResponse },
      handler: (ctx) => http.portalRevealContactHandler(deps, ctx.actor, ctx.req, ctx.params.id, ctx.body),
    }),
  ];
}
