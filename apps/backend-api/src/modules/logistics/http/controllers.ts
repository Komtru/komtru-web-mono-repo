// The logistics routes as HTTP (m2 §5a, §5b).
//
// The portal half has one rule, and every handler goes through `portalMember` to keep it: the company
// is the principal's, re-resolved from the database this request (identity's principal service), and
// never read from the path, the query or the body. A caller whose membership was removed a second ago
// has none, and is answered `403 NO_LOGISTICS_ACCESS`.
//
// The team routes add the company's own rules (owner rulings, 2026-11-28), read from the company row
// on every request and never from the session: Park's members get none of them
// (`403 PARK_TEAM_MANAGED_BY_STAFF`), and a disabled company's members may read but not change
// (`403 COMPANY_DISABLED`). `teamCompany` is the readable answer up front; the mutations decide again
// under the company lock (`requireActingAdmin`), which is the authority.
import { isIP } from 'node:net';
import { and, eq } from 'drizzle-orm';
import type { Request } from 'express';
import type { z } from 'zod';
import type { Db } from '../../../db/index.js';
import { ApiError } from '../../../platform/errors.js';
import type { Actor, CompanyMembership } from '../../../platform/http/principal.js';
import { requireUserId } from '../../../platform/http/principal.js';
import { parseInviteContact, type InviteContact } from '../domain/contact.js';
import { portalRefusal } from '../domain/company.js';
import { MEMBER_ROLES, canManageMembers, type MemberRole } from '../domain/membership.js';
import { logisticsCompanyMembers } from '../infrastructure/postgres/schema/index.js';
import type { Tx } from '../../../platform/events/publish.js';
import { listCompanies, listMembers, onboardCompany, updateCompany } from '../services/company.service.js';
import { cancelInvitation, listInvitations } from '../services/invitation.service.js';
import {
  acceptPackage,
  advancePackage,
  deliverPackage,
  listPackages,
  readPackageDetail,
  rejectPackage,
  revealPackageContact,
} from '../services/package.service.js';
import type { LogisticsActor } from '../services/audit.js';
import {
  inviteToCompany,
  refusalProblem,
  updateMember,
  type LogisticsCrypto,
} from '../services/member.service.js';
import { findCompany } from '../services/views.js';
import type {
  adminPackagesQuery,
  advancePackageBody,
  companiesQuery,
  invitationsQuery,
  inviteBody,
  membersQuery,
  onboardBody,
  portalPackagesQuery,
  rejectPackageBody,
  revealContactBody,
  updateCompanyBody,
  updateMemberBody,
} from './validations.js';

export interface LogisticsHttpDeps {
  db: () => Db;
  crypto: () => LogisticsCrypto;
}

export const noLogisticsAccess = (): ApiError =>
  new ApiError(
    403,
    'NO_LOGISTICS_ACCESS',
    "This account isn't attached to a logistics company",
    'Ask your company admin to add you, then sign in again',
  );

const adminOnly = (): ApiError =>
  new ApiError(403, 'FORBIDDEN', 'Admins only', 'Only a company admin can manage the team');

const invalidContact = (): ApiError =>
  new ApiError(422, 'VALIDATION_FAILED', 'Check the email or phone number', undefined, [
    { path: 'email', message: 'Enter a valid email address or phone number' },
  ]);

const isMemberRole = (value: string): value is MemberRole =>
  (MEMBER_ROLES as readonly string[]).includes(value);

export interface PortalMember extends CompanyMembership {
  userId: string;
  role: MemberRole;
}

/** The caller's company and role, from the principal and nowhere else. */
export function portalMember(actor: Actor): PortalMember {
  const userId = requireUserId(actor, 'Sign in to the logistics portal');
  const membership = actor.principal?.companyMembership;
  if (!membership || !isMemberRole(membership.role)) throw noLogisticsAccess();
  return { userId, companyId: membership.companyId, role: membership.role };
}

/**
 * The caller's company may be used for this team call: it still exists, it is not Park, and, for a
 * change, it is not disabled. Read for this request, so a company disabled a second ago already
 * refuses. Not the authority for a change, which is re-decided under the company lock.
 */
async function teamCompany(db: Db, member: PortalMember, mutates: boolean): Promise<void> {
  const company = await findCompany(db, member.companyId);
  if (!company) throw noLogisticsAccess();
  const refusal = portalRefusal(company, { team: true, mutates });
  if (refusal) throw refusalProblem(refusal);
}

/** Who is acting, for the audit row and the event, with the request's network facts. */
const actingAs = (
  kind: LogisticsActor['kind'],
  userId: string,
  actor: Actor,
  req: Request,
): LogisticsActor => ({
  kind,
  userId,
  sessionId: actor.principal?.sessionId,
  ip: req.ip !== undefined && isIP(req.ip) ? req.ip : null,
  userAgent: req.get('user-agent') ?? null,
});

const staffActor = (actor: Actor, req: Request, detail: string): LogisticsActor =>
  actingAs('STAFF', requireUserId(actor, detail), actor, req);

/**
 * A fast refusal for an operator, from the membership read when the request arrived. Not the
 * authority: every mutation re-reads the caller's row under the company lock (`requireActingAdmin`).
 */
const requireAdmin = (member: PortalMember): PortalMember => {
  if (!canManageMembers(member.role)) throw adminOnly();
  return member;
};

const contactOf = (input: { email?: string | undefined; phone?: string | undefined }): InviteContact => {
  const contact = parseInviteContact({
    ...(input.email !== undefined ? { email: input.email } : {}),
    ...(input.phone !== undefined ? { phone: input.phone } : {}),
  });
  if (!contact) throw invalidContact();
  return contact;
};

// ── Admin (STAFF + logistics.manage, enforced by the route table) ──────────────────────────────────

export const onboardHandler = (
  deps: LogisticsHttpDeps,
  actor: Actor,
  req: Request,
  body: z.output<typeof onboardBody>,
) =>
  onboardCompany(deps.db(), deps.crypto(), {
    name: body.name,
    initialPoc: contactOf(body.initialPoc),
    actor: staffActor(actor, req, 'Sign in to onboard a logistics company'),
  });

export const listCompaniesHandler = (deps: LogisticsHttpDeps, query: z.output<typeof companiesQuery>) =>
  listCompanies(deps.db(), {
    page: query.page,
    limit: query.limit,
    ...(query.status ? { status: query.status } : {}),
  });

export const updateCompanyHandler = (
  deps: LogisticsHttpDeps,
  actor: Actor,
  req: Request,
  companyId: string,
  body: z.output<typeof updateCompanyBody>,
) =>
  updateCompany(deps.db(), {
    companyId,
    actor: staffActor(actor, req, 'Sign in to update a logistics company'),
    ...(body.name !== undefined ? { name: body.name } : {}),
    ...(body.status !== undefined ? { status: body.status } : {}),
  });

export const adminMembersHandler = (
  deps: LogisticsHttpDeps,
  companyId: string,
  query: z.output<typeof membersQuery>,
) =>
  listMembers(deps.db(), {
    companyId,
    page: query.page,
    limit: query.limit,
    ...(query.status ? { statuses: [query.status] } : {}),
  });

// ── Portal (LOGISTICS, company from the principal) ─────────────────────────────────────────────────

export async function portalMeHandler(deps: LogisticsHttpDeps, actor: Actor) {
  const member = portalMember(actor);
  const db = deps.db();
  const company = await findCompany(db, member.companyId);
  const row = (
    await db
      .select({ id: logisticsCompanyMembers.id, role: logisticsCompanyMembers.role })
      .from(logisticsCompanyMembers)
      .where(
        and(
          eq(logisticsCompanyMembers.companyId, member.companyId),
          eq(logisticsCompanyMembers.userId, member.userId),
          eq(logisticsCompanyMembers.status, 'ACTIVE'),
        ),
      )
  )[0];
  if (!company || !row) throw noLogisticsAccess();
  return { company, member: row };
}

export function portalMembersHandler(
  deps: LogisticsHttpDeps,
  actor: Actor,
  query: z.output<typeof membersQuery>,
) {
  const member = portalMember(actor);
  const db = deps.db();
  return (async () => {
    await teamCompany(db, member, false);
    return listMembers(db, {
      companyId: member.companyId,
      page: query.page,
      limit: query.limit,
      ...(query.status ? { statuses: [query.status] } : {}),
    });
  })();
}

export function portalInviteHandler(
  deps: LogisticsHttpDeps,
  actor: Actor,
  req: Request,
  body: z.output<typeof inviteBody>,
) {
  const member = portalMember(actor);
  const contact = contactOf(body);
  const db = deps.db();
  return (async () => {
    // The company's refusal first: a Park or disabled company's operator is told that, not "admins only".
    await teamCompany(db, member, true);
    requireAdmin(member);
    return db.transaction((tx) =>
      inviteToCompany(tx, deps.crypto(), {
        companyId: member.companyId,
        role: body.role,
        contact,
        invitedByUserId: member.userId,
        actor: actingAs('MEMBER', member.userId, actor, req),
      }),
    );
  })();
}

export function portalUpdateMemberHandler(
  deps: LogisticsHttpDeps,
  actor: Actor,
  req: Request,
  memberId: string,
  body: z.output<typeof updateMemberBody>,
) {
  const member = portalMember(actor);
  const db = deps.db();
  return (async () => {
    await teamCompany(db, member, true);
    requireAdmin(member);
    return db.transaction((tx) =>
      updateMember(tx, {
        companyId: member.companyId,
        memberId,
        change: 'role' in body ? { kind: 'ROLE', role: body.role } : { kind: 'REMOVE' },
        actor: actingAs('MEMBER', member.userId, actor, req),
      }),
    );
  })();
}

export function portalInvitationsHandler(
  deps: LogisticsHttpDeps,
  actor: Actor,
  query: z.output<typeof invitationsQuery>,
) {
  const member = portalMember(actor);
  const db = deps.db();
  return (async () => {
    await teamCompany(db, member, false);
    return listInvitations(db, {
      companyId: member.companyId,
      page: query.page,
      limit: query.limit,
      ...(query.status ? { status: query.status } : {}),
    });
  })();
}

// ── Packages (T-087) ──────────────────────────────────────────────────────────────────────────────
//
// `teamCompany` is not used here: Park's own members DO handle packages (the restriction it carries
// is on the team roster, which Komtru staff manage), and a disabled company is refused by
// `packageCompany` below with the same `COMPANY_DISABLED` words for a change and read access kept.
//
// Role is not checked at all on these five: m2 §1 defines an OPERATOR as exactly "a POC who handles
// pickup requests, packaging, and tracking numbers", so the pipeline is an operator's job and an
// admin's alike. Only the team routes are ADMIN-only.

/** A disabled company's members may still read their packages, but may not move one. */
async function packageCompany(db: Db, member: PortalMember, mutates: boolean): Promise<void> {
  const company = await findCompany(db, member.companyId);
  if (!company) throw noLogisticsAccess();
  const refusal = portalRefusal(company, { team: false, mutates });
  if (refusal) throw refusalProblem(refusal);
}

export function portalPackagesHandler(
  deps: LogisticsHttpDeps,
  actor: Actor,
  query: z.output<typeof portalPackagesQuery>,
) {
  const member = portalMember(actor);
  const db = deps.db();
  return (async () => {
    await packageCompany(db, member, false);
    return listPackages(db, {
      companyId: member.companyId,
      page: query.page,
      limit: query.limit,
      ...(query.status ? { statuses: [query.status] } : {}),
    });
  })();
}

export function portalPackageHandler(deps: LogisticsHttpDeps, actor: Actor, packageId: string) {
  const member = portalMember(actor);
  const db = deps.db();
  return (async () => {
    await packageCompany(db, member, false);
    return readPackageDetail(db, { companyId: member.companyId, packageId });
  })();
}

/** The four writes, each in one transaction, each scoped to the caller's own company. */
const portalPackageWrite = <T>(
  deps: LogisticsHttpDeps,
  actor: Actor,
  run: (tx: Tx, portal: { companyId: string; userId: string }) => Promise<T>,
): Promise<T> => {
  const member = portalMember(actor);
  const db = deps.db();
  return (async () => {
    await packageCompany(db, member, true);
    return db.transaction((tx) => run(tx, { companyId: member.companyId, userId: member.userId }));
  })();
};

export const portalAcceptPackageHandler = (deps: LogisticsHttpDeps, actor: Actor, packageId: string) =>
  portalPackageWrite(deps, actor, (tx, portal) => acceptPackage(tx, portal, packageId));

export const portalRejectPackageHandler = (
  deps: LogisticsHttpDeps,
  actor: Actor,
  packageId: string,
  body: z.output<typeof rejectPackageBody>,
) =>
  portalPackageWrite(deps, actor, (tx, portal) =>
    rejectPackage(tx, portal, { packageId, reason: body.reason }),
  );

export const portalAdvancePackageHandler = (
  deps: LogisticsHttpDeps,
  actor: Actor,
  packageId: string,
  body: z.output<typeof advancePackageBody>,
) =>
  portalPackageWrite(deps, actor, (tx, portal) =>
    advancePackage(tx, portal, {
      packageId,
      to: body.to,
      ...(body.trackingNumber === undefined ? {} : { trackingNumber: body.trackingNumber }),
    }),
  );

export const portalDeliverPackageHandler = (deps: LogisticsHttpDeps, actor: Actor, packageId: string) =>
  portalPackageWrite(deps, actor, (tx, portal) => deliverPackage(tx, portal, packageId, new Date()));

/**
 * The party's number for the step the courier is on (owner decision, 2026-12-05).
 *
 * Checked as a **change** rather than as a read — `packageCompany(…, true)` — so a disabled
 * company is refused. That is deliberate: a disabled company cannot move the package either, so
 * there is no step for it to be on, and a company Komtru has turned off should not keep collecting
 * the numbers of people it can no longer serve. It also writes an audit row, which is a change by
 * any honest reading.
 */
export function portalRevealContactHandler(
  deps: LogisticsHttpDeps,
  actor: Actor,
  req: Request,
  packageId: string,
  body: z.output<typeof revealContactBody>,
) {
  const member = portalMember(actor);
  const db = deps.db();
  return (async () => {
    await packageCompany(db, member, true);
    return db.transaction((tx) =>
      revealPackageContact(
        tx,
        { companyId: member.companyId, userId: member.userId },
        { packageId, step: body.step, audit: actingAs('MEMBER', member.userId, actor, req) },
      ),
    );
  })();
}

// ── Packages, staff side (m2 §5a): every company, read only ───────────────────────────────────────

export const adminPackagesHandler = (deps: LogisticsHttpDeps, query: z.output<typeof adminPackagesQuery>) =>
  listPackages(deps.db(), {
    page: query.page,
    limit: query.limit,
    ...(query.status ? { statuses: [query.status] } : {}),
    ...(query.companyId ? { companyId: query.companyId } : {}),
    ...(query.requestedFrom ? { requestedFrom: new Date(query.requestedFrom) } : {}),
    ...(query.requestedTo ? { requestedTo: new Date(query.requestedTo) } : {}),
  });

/** No company filter: TrustOps sees every package, which is the whole point of the view (m2 §9). */
export const adminPackageHandler = (deps: LogisticsHttpDeps, packageId: string) =>
  readPackageDetail(deps.db(), { packageId });

export function portalCancelInvitationHandler(
  deps: LogisticsHttpDeps,
  actor: Actor,
  req: Request,
  invitationId: string,
) {
  const member = portalMember(actor);
  const db = deps.db();
  return (async () => {
    await teamCompany(db, member, true);
    requireAdmin(member);
    return db.transaction((tx) =>
      cancelInvitation(tx, {
        companyId: member.companyId,
        invitationId,
        actor: actingAs('MEMBER', member.userId, actor, req),
      }),
    );
  })();
}
