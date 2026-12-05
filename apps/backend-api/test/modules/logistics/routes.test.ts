// T-086's route table and the portal's authorization, without a database: every check here runs before
// a handler could reach for one. The scope of every route is the platform's to enforce (mount.ts); the
// company and the ADMIN-vs-OPERATOR rule are this module's, in its controllers.
import { randomUUID } from 'node:crypto';
import type { Request } from 'express';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import type { Db } from '../../../src/db/index.js';
import * as http from '../../../src/modules/logistics/http/controllers.js';
import { logisticsRoutes } from '../../../src/modules/logistics/http/routes.js';
import {
  adminPackagesQuery,
  advancePackageBody,
  inviteBody,
  invitationsQuery,
  membersQuery,
  packageDetailSchema,
  portalPackagesQuery,
  rejectPackageBody,
  revealContactBody,
  updateMemberBody,
} from '../../../src/modules/logistics/http/validations.js';
import type { LogisticsCrypto } from '../../../src/modules/logistics/services/member.service.js';
import { assertRouteInvariants, routeLabel } from '../../../src/platform/http/route.js';
import { ANONYMOUS_ACTOR, testActor } from '../../support/actors.js';
import { testModule, testModules } from '../../support/modules.js';

/** A database that fails the test if anything reaches it. */
const untouchable = new Proxy(
  {},
  {
    get: () => {
      throw new Error('the database was reached before authorization refused the call');
    },
  },
) as Db;
const deps: http.LogisticsHttpDeps = { db: () => untouchable, crypto: () => ({}) as LogisticsCrypto };
const routes = logisticsRoutes(deps);
const req = { ip: '127.0.0.1', get: () => undefined } as unknown as Request;
const route = (label: string) => routes.find((candidate) => routeLabel(candidate) === label);

const ADMIN_ROUTES = [
  'GET /admin/logistics/companies',
  'GET /admin/logistics/companies/:id/members',
  'PATCH /admin/logistics/companies/:id',
  'POST /admin/logistics/companies',
  // T-087 (m2 §5a): cross-company package visibility, read-only.
  'GET /admin/logistics/packages',
  'GET /admin/logistics/packages/:id',
];
const PORTAL_ROUTES = [
  'DELETE /logistics/invitations/:id',
  'GET /logistics/invitations',
  'GET /logistics/me',
  'GET /logistics/members',
  'PATCH /logistics/members/:id',
  'POST /logistics/members',
  // T-087 (m2 §5b): the package pipeline.
  'GET /logistics/packages',
  'GET /logistics/packages/:id',
  'POST /logistics/packages/:id/accept',
  'POST /logistics/packages/:id/advance',
  'POST /logistics/packages/:id/deliver',
  'POST /logistics/packages/:id/reject',
  // F-066 (owner decision, 2026-12-05): the party's number for the step the courier is on.
  'POST /logistics/packages/:id/contact',
];

/** The four writes of the pipeline. Every one of them must be safe to send twice. */
const PACKAGE_WRITES = [
  'POST /logistics/packages/:id/accept',
  'POST /logistics/packages/:id/advance',
  'POST /logistics/packages/:id/deliver',
  'POST /logistics/packages/:id/reject',
];

const logisticsActor = (role: string | null, companyId = randomUUID()) =>
  testActor(randomUUID(), {
    scope: 'LOGISTICS',
    companyMembership: role === null ? null : { companyId, role },
  });

describe('logistics routes (T-086, m2 §5)', () => {
  it('declares exactly the admin and portal routes, and passes the registry invariants', () => {
    expect(routes.map(routeLabel).sort()).toEqual([...ADMIN_ROUTES, ...PORTAL_ROUTES].sort());
    expect(() => {
      assertRouteInvariants(routes);
    }).not.toThrow();
  });

  it('puts every admin route behind STAFF and logistics.manage', () => {
    for (const label of ADMIN_ROUTES) {
      expect(route(label)?.scope, label).toBe('STAFF');
      expect(route(label)?.permission, label).toBe('logistics.manage');
    }
  });

  it('puts every portal route behind LOGISTICS, and none of them is public', () => {
    for (const label of PORTAL_ROUTES) expect(route(label)?.scope, label).toBe('LOGISTICS');
    expect(routes.some((candidate) => candidate.scope === 'PUBLIC')).toBe(false);
  });

  it('accepts no companyId from a portal request: strict bodies refuse it, queries never read it', () => {
    const companyId = randomUUID();
    expect(inviteBody.safeParse({ email: 'a@example.com', role: 'OPERATOR', companyId }).success).toBe(false);
    expect(updateMemberBody.safeParse({ role: 'ADMIN', companyId }).success).toBe(false);
    expect(membersQuery.parse({ companyId })).not.toHaveProperty('companyId');
    expect(invitationsQuery.parse({ companyId })).not.toHaveProperty('companyId');
    for (const label of PORTAL_ROUTES) {
      const params = route(label)?.schema.params;
      if (params) expect(params.safeParse({ id: randomUUID(), companyId }).success, label).toBe(false);
    }
  });

  it('mints an idempotency key for every package write (T-162: every action idempotent)', () => {
    for (const label of PACKAGE_WRITES) expect(route(label)?.retryable, label).toBe(true);
  });

  it('accepts no companyId on a portal package call, and only on the staff list', () => {
    const companyId = randomUUID();
    expect(portalPackagesQuery.parse({ companyId })).not.toHaveProperty('companyId');
    expect(rejectPackageBody.safeParse({ reason: 'Out of range', companyId }).success).toBe(false);
    expect(advancePackageBody.safeParse({ to: 'PICKED_UP', companyId }).success).toBe(false);
    // m2 §5a is the one place a company may be named: the staff view spans all of them.
    expect(adminPackagesQuery.parse({ companyId })).toHaveProperty('companyId', companyId);
  });

  it('requires a reason to reject, and refuses an empty or whitespace one', () => {
    expect(rejectPackageBody.safeParse({ reason: 'Outside our coverage' }).success).toBe(true);
    expect(rejectPackageBody.safeParse({}).success).toBe(false);
    expect(rejectPackageBody.safeParse({ reason: '' }).success).toBe(false);
    expect(rejectPackageBody.safeParse({ reason: '   ' }).success).toBe(false);
  });

  it('lets advance name only the three pipeline stages, never accept, reject or deliver', () => {
    for (const to of ['PICKED_UP', 'PACKAGED', 'SHIPPED']) {
      expect(advancePackageBody.safeParse({ to }).success, to).toBe(true);
    }
    for (const to of ['REQUESTED', 'ACCEPTED', 'REJECTED', 'DELIVERED']) {
      expect(advancePackageBody.safeParse({ to }).success, to).toBe(false);
    }
  });

  it('names the step a number is asked for, and takes no other word for it', () => {
    expect(revealContactBody.safeParse({ step: 'PICKUP' }).success).toBe(true);
    expect(revealContactBody.safeParse({ step: 'DELIVERY' }).success).toBe(true);
    for (const step of ['BOTH', 'ACCEPTED', '', undefined]) {
      expect(revealContactBody.safeParse({ step }).success, String(step)).toBe(false);
    }
    expect(revealContactBody.safeParse({ step: 'PICKUP', companyId: randomUUID() }).success).toBe(false);
  });

  it('does not mint an idempotency key for the reveal: a second look is a second disclosure', () => {
    // The other four writes replay. This one must not — the gate would store a phone number to
    // replay it, and the Trust Trail should record both times a person looked.
    expect(route('POST /logistics/packages/:id/contact')?.retryable).toBe(false);
  });

  it('declares no phone field on any package response, at any level', () => {
    // The mount validates every response against its schema and `packagePlaceSchema` is strict, so
    // this is the wall behind the projection: a number that reached a package view fails the
    // response rather than reaching a courier.
    const shape = JSON.stringify(z.toJSONSchema(packageDetailSchema));
    expect(shape).not.toContain('phone');
    expect(shape).not.toContain('recipient');
    for (const place of ['pickup', 'delivery']) expect(shape).toContain(place);
  });

  it('takes exactly one of an email and a phone to invite', () => {
    expect(inviteBody.safeParse({ email: 'a@example.com', role: 'OPERATOR' }).success).toBe(true);
    expect(inviteBody.safeParse({ phone: '08031234567', role: 'ADMIN' }).success).toBe(true);
    expect(inviteBody.safeParse({ role: 'ADMIN' }).success).toBe(false);
    expect(
      inviteBody.safeParse({ email: 'a@example.com', phone: '08031234567', role: 'ADMIN' }).success,
    ).toBe(false);
  });

  it('takes one change at a time: a role, or removal', () => {
    expect(updateMemberBody.safeParse({ role: 'OPERATOR' }).success).toBe(true);
    expect(updateMemberBody.safeParse({ status: 'REMOVED' }).success).toBe(true);
    expect(updateMemberBody.safeParse({ status: 'ACTIVE' }).success).toBe(false);
    expect(updateMemberBody.safeParse({ role: 'OPERATOR', status: 'REMOVED' }).success).toBe(false);
  });
});

describe('the portal derives the company from the principal (m2 §5b)', () => {
  it('reads company and role off the re-resolved membership', () => {
    const companyId = randomUUID();
    const member = http.portalMember(logisticsActor('OPERATOR', companyId));
    expect(member).toMatchObject({ companyId, role: 'OPERATOR' });
  });

  it('answers 403 NO_LOGISTICS_ACCESS for a LOGISTICS session whose membership is gone', () => {
    expect(() => http.portalMember(logisticsActor(null))).toThrow(
      expect.objectContaining({ status: 403, code: 'NO_LOGISTICS_ACCESS' }),
    );
    expect(() => http.portalMember(logisticsActor('SOMETHING_ELSE'))).toThrow(
      expect.objectContaining({ code: 'NO_LOGISTICS_ACCESS' }),
    );
  });

  it('answers 401 for no caller at all', () => {
    expect(() => http.portalMember(ANONYMOUS_ACTOR)).toThrow(expect.objectContaining({ status: 401 }));
  });

  it('refuses an invalid contact as a 422 before touching the database', () => {
    expect(() =>
      http.portalInviteHandler(deps, logisticsActor('ADMIN'), req, {
        email: 'not-an-email',
        role: 'OPERATOR',
      }),
    ).toThrow(expect.objectContaining({ status: 422, code: 'VALIDATION_FAILED' }));
  });
});

describe('the team routes read the company for every call (owner rulings, 2026-11-28)', () => {
  /** A database that answers the one company read and fails the test on anything else. */
  const companyDb = (company: { status: 'ENABLED' | 'DISABLED'; isDefault: boolean }) =>
    ({
      select: () => ({
        from: () => ({
          where: () =>
            Promise.resolve([{ id: randomUUID(), name: 'Swift', createdAt: new Date(), ...company }]),
        }),
      }),
      transaction: () => {
        throw new Error('a transaction was opened for a call the company refuses');
      },
    }) as unknown as Db;
  const withCompany = (company: { status: 'ENABLED' | 'DISABLED'; isDefault: boolean }) => ({
    db: () => companyDb(company),
    crypto: () => ({}) as LogisticsCrypto,
  });
  const admin = () => logisticsActor('ADMIN');
  const park = withCompany({ status: 'ENABLED', isDefault: true });
  const disabled = withCompany({ status: 'DISABLED', isDefault: false });

  it('refuses a Park admin every team call, reads included, with 403 PARK_TEAM_MANAGED_BY_STAFF', async () => {
    const refused: unknown = expect.objectContaining({ status: 403, code: 'PARK_TEAM_MANAGED_BY_STAFF' });
    await expect(http.portalMembersHandler(park, admin(), { page: 1, limit: 20 })).rejects.toEqual(refused);
    await expect(http.portalInvitationsHandler(park, admin(), { page: 1, limit: 20 })).rejects.toEqual(
      refused,
    );
    await expect(
      http.portalInviteHandler(park, admin(), req, { email: 'a@example.com', role: 'OPERATOR' }),
    ).rejects.toEqual(refused);
    await expect(
      http.portalUpdateMemberHandler(park, admin(), req, randomUUID(), { role: 'ADMIN' }),
    ).rejects.toEqual(refused);
    await expect(http.portalCancelInvitationHandler(park, admin(), req, randomUUID())).rejects.toEqual(
      refused,
    );
  });

  it('refuses a disabled company admin every change with 403 COMPANY_DISABLED, before any transaction', async () => {
    const refused: unknown = expect.objectContaining({ status: 403, code: 'COMPANY_DISABLED' });
    await expect(
      http.portalInviteHandler(disabled, admin(), req, { phone: '08031234567', role: 'OPERATOR' }),
    ).rejects.toEqual(refused);
    await expect(
      http.portalUpdateMemberHandler(disabled, admin(), req, randomUUID(), { status: 'REMOVED' }),
    ).rejects.toEqual(refused);
    await expect(http.portalCancelInvitationHandler(disabled, admin(), req, randomUUID())).rejects.toEqual(
      refused,
    );
  });

  it("gives a Park or disabled company's operator the company's reason, not the admin-only one", async () => {
    const operator = () => logisticsActor('OPERATOR');
    const parkRefused: unknown = expect.objectContaining({ status: 403, code: 'PARK_TEAM_MANAGED_BY_STAFF' });
    await expect(
      http.portalInviteHandler(park, operator(), req, { email: 'a@example.com', role: 'OPERATOR' }),
    ).rejects.toEqual(parkRefused);
    await expect(
      http.portalUpdateMemberHandler(park, operator(), req, randomUUID(), { role: 'ADMIN' }),
    ).rejects.toEqual(parkRefused);
    await expect(http.portalCancelInvitationHandler(park, operator(), req, randomUUID())).rejects.toEqual(
      parkRefused,
    );
    const disabledRefused: unknown = expect.objectContaining({ status: 403, code: 'COMPANY_DISABLED' });
    await expect(
      http.portalInviteHandler(disabled, operator(), req, { email: 'a@example.com', role: 'OPERATOR' }),
    ).rejects.toEqual(disabledRefused);
    await expect(http.portalCancelInvitationHandler(disabled, operator(), req, randomUUID())).rejects.toEqual(
      disabledRefused,
    );
  });

  // The company is read first so its reason wins (above); the role is still decided before any
  // transaction opens, and `companyDb` fails the test if one does.
  it("refuses an enabled courier's OPERATOR every roster change, before any transaction", async () => {
    const courier = withCompany({ status: 'ENABLED', isDefault: false });
    const operator = logisticsActor('OPERATOR');
    const refused: unknown = expect.objectContaining({ status: 403, code: 'FORBIDDEN' });
    await expect(
      http.portalInviteHandler(courier, operator, req, { email: 'a@example.com', role: 'OPERATOR' }),
    ).rejects.toEqual(refused);
    await expect(
      http.portalUpdateMemberHandler(courier, operator, req, randomUUID(), { status: 'REMOVED' }),
    ).rejects.toEqual(refused);
    await expect(http.portalCancelInvitationHandler(courier, operator, req, randomUUID())).rejects.toEqual(
      refused,
    );
  });

  it('answers NO_LOGISTICS_ACCESS when the company row is gone', async () => {
    const gone = {
      db: () => ({ select: () => ({ from: () => ({ where: () => Promise.resolve([]) }) }) }) as unknown as Db,
      crypto: () => ({}) as LogisticsCrypto,
    };
    await expect(http.portalMembersHandler(gone, admin(), { page: 1, limit: 20 })).rejects.toEqual(
      expect.objectContaining({ status: 403, code: 'NO_LOGISTICS_ACCESS' }),
    );
  });
});

describe('the logistics module in the registry', () => {
  it('is registered once, after identity and before notify, which tells invitees', () => {
    const names = testModules().map((module) => module.name);
    expect(names.filter((name) => name === 'logistics')).toHaveLength(1);
    expect(names.indexOf('identity')).toBeLessThan(names.indexOf('logistics'));
    expect(names.indexOf('logistics')).toBeLessThan(names.indexOf('notify'));
  });

  it('refuses a request that arrives before start()', async () => {
    const me = testModule('logistics').routes?.find((r) => r.path === '/logistics/me');
    const ctx = { actor: logisticsActor('ADMIN') } as never;
    await expect((async () => me?.handler(ctx))()).rejects.toThrow(/before start\(\)/);
  });
});
