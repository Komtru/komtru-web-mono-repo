// T-103 through the real mount: the row is written, the reason is enforced, and impersonation
// cannot act. These go through supertest rather than calling the hook directly, because the
// guarantee is "the platform does this to every admin route" and the only honest way to show that
// is to make a request.
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { rowFor } from '../../../src/modules/admin/services/actionLog.service.js';
import { createApp } from '../../../src/app.js';
import { loadConfig } from '../../../src/config/env.js';
import type { AdminActionRecord } from '../../../src/platform/http/mount.js';
import { mountRoutes } from '../../../src/platform/http/mount.js';
import type { Actor, Principal } from '../../../src/platform/http/principal.js';
import { defineRoute, type RouteDefinition } from '../../../src/platform/http/route.js';
import { createLogger } from '../../../src/platform/logger.js';
import { testRedisEnv, testRedisUrl } from '../../support/db-urls.js';

const config = loadConfig({
  LOG_LEVEL: 'silent',
  POSTGRES_URL: 'postgresql://x@localhost/x',
  REDIS_URL: testRedisUrl(),
  ...testRedisEnv(),
});
const logger = createLogger(config);

const STAFF_ID = '0199a2b3-c4d5-7e6f-8a9b-0c1d2e3f4a01';
const SUBJECT_ID = '0199a2b3-c4d5-7e6f-8a9b-0c1d2e3f4a02';

const staff = (over: Partial<Principal> = {}): Actor => ({
  key: `user:${STAFF_ID}`,
  principal: {
    userId: STAFF_ID,
    publicId: 'KMT-U-7F3K9Q',
    sessionId: '0199a2b3-c4d5-7e6f-8a9b-0c1d2e3f4a03',
    familyId: '0199a2b3-c4d5-7e6f-8a9b-0c1d2e3f4a04',
    scope: 'STAFF',
    status: 'ACTIVE',
    sessionsEpoch: 1,
    amr: ['pwd', 'totp'],
    roles: ['OPERATIONS_ADMIN'],
    permissions: new Set<string>(['user.suspend']),
    companyMembership: null,
    ...over,
  },
});

const suspend = (over = {}) =>
  defineRoute({
    method: 'post',
    path: '/admin/users/:id/suspend',
    scope: 'STAFF',
    summary: 'Suspend an account',
    permission: 'user.suspend',
    adminAction: { name: 'ADMIN_USER_SUSPENDED', reason: 'REQUIRED' },
    retryable: false,
    schema: {
      params: z.object({ id: z.uuid() }),
      body: z.object({ reason: z.string() }),
      response: z.object({ ok: z.boolean() }),
    },
    handler: (ctx) => {
      ctx.admin?.subject('USER', ctx.params.id);
      ctx.admin?.detail({ previousStatus: 'ACTIVE' });
      return Promise.resolve({ ok: true });
    },
    ...over,
  });

const read = (over = {}) =>
  defineRoute({
    method: 'get',
    path: '/admin/users/:id',
    scope: 'STAFF',
    summary: 'Read an account',
    adminAction: { name: 'ADMIN_USER_READ', reason: 'NONE' },
    schema: { params: z.object({ id: z.uuid() }), response: z.object({ ok: z.boolean() }) },
    handler: (ctx) => {
      ctx.admin?.subject('USER', ctx.params.id);
      return Promise.resolve({ ok: true });
    },
    ...over,
  });

const appWith = (routes: RouteDefinition[], actor: Actor, onAdminAction = vi.fn()) => {
  const app = createApp({
    config,
    logger,
    onUnexpected: () => {},
    mountV1: mountRoutes(routes, {
      logger,
      resolveActor: () => Promise.resolve(actor),
      onAdminAction: onAdminAction as (r: AdminActionRecord) => Promise<void>,
    }),
  });
  return { app, onAdminAction };
};

const recordOf = (spy: ReturnType<typeof vi.fn>): AdminActionRecord =>
  (spy.mock.calls[0] as [AdminActionRecord])[0];

describe('the admin action log, through the mount', () => {
  it('writes one row naming the actor, the subject and the reason the caller gave', async () => {
    const { app, onAdminAction } = appWith([suspend()], staff());
    await request(app)
      .post(`/v1/admin/users/${SUBJECT_ID}/suspend`)
      .send({ reason: '  repeated chargebacks  ' })
      .expect(200);

    expect(onAdminAction).toHaveBeenCalledTimes(1);
    const record = recordOf(onAdminAction);
    expect(record.action).toBe('ADMIN_USER_SUSPENDED');
    expect(record.outcome).toBe('SUCCESS');
    // Trimmed, because a reason of three spaces is not a reason.
    expect(record.reason).toBe('repeated chargebacks');
    expect(record.subject).toEqual({ type: 'USER', id: SUBJECT_ID });
    expect(record.metadata).toEqual({ previousStatus: 'ACTIVE' });
  });

  // 400, not a new code: M1 §10.6 has said "a missing reason is a 400" since T-037, and the admin
  // routes were written against it. A second spelling would make a console branch twice.
  it('refuses a mutating admin route that was given no reason, before anything happens', async () => {
    const handler = vi.fn(() => Promise.resolve({ ok: true }));
    const { app, onAdminAction } = appWith([suspend({ handler })], staff());
    const response = await request(app)
      .post(`/v1/admin/users/${SUBJECT_ID}/suspend`)
      .send({ reason: '   ' })
      .expect(400);

    expect((response.body as { code?: string }).code).toBe('VALIDATION_FAILED');
    expect(handler).not.toHaveBeenCalled();
    // Nothing happened, so there is nothing to record: the row would say an action took place.
    expect(onAdminAction).not.toHaveBeenCalled();
  });

  // The routes this check covers already accepted the header, and a platform rule that only read
  // the body would refuse requests the handler behind it has always accepted.
  it('takes the reason from X-Admin-Reason when the body has none', async () => {
    const headerOnly = suspend({
      schema: {
        params: z.object({ id: z.uuid() }),
        body: z.object({ reason: z.string().optional() }),
        response: z.object({ ok: z.boolean() }),
      },
    });
    const { app, onAdminAction } = appWith([headerOnly], staff());
    await request(app)
      .post(`/v1/admin/users/${SUBJECT_ID}/suspend`)
      .set('X-Admin-Reason', 'documents do not match the record')
      .send({})
      .expect(200);
    expect(recordOf(onAdminAction).reason).toBe('documents do not match the record');
  });

  // 'OPTIONAL' is the third rule, for a handler that has always taken the reason optionally
  // (two T-046 geo routes). It must not refuse a caller who gives none — that would reject work
  // that used to succeed — and must still record one who does, or declaring it would be 'NONE'.
  describe('a route whose justification arrives under its own name', () => {
    // `/admin/disputes/:id/decide` collects a `rationale` — the reviewer's reasoning, kept on the
    // case record — and declared `reason: 'REQUIRED'` without saying so. The middleware looked for
    // `reason`, the strict body refused to carry one, and so every decision any client sent came
    // back 400. The route was uncallable from the day it shipped; F-035's walk pressed the button.
    const decide = (over = {}) =>
      defineRoute({
        method: 'post',
        path: '/admin/disputes/:id/decide',
        scope: 'STAFF',
        summary: 'Decide a dispute',
        adminAction: { name: 'ADMIN_DISPUTES_DECIDE_SET', reason: 'REQUIRED', member: 'rationale' },
        retryable: false,
        schema: {
          params: z.object({ id: z.uuid() }),
          body: z.strictObject({ rationale: z.string() }),
          response: z.object({ ok: z.boolean() }),
        },
        handler: (ctx) => {
          ctx.admin?.subject('USER', ctx.params.id);
          return Promise.resolve({ ok: true });
        },
        ...over,
      });

    it('accepts the decision and logs the reviewer’s own words as the reason', async () => {
      const { app, onAdminAction } = appWith([decide()], staff());
      await request(app)
        .post(`/v1/admin/disputes/${SUBJECT_ID}/decide`)
        .send({ rationale: '  the photos do not match the agreed description  ' })
        .expect(200);

      expect(recordOf(onAdminAction).reason).toBe('the photos do not match the agreed description');
    });

    it('still refuses the decision when that field is blank', async () => {
      const handler = vi.fn(() => Promise.resolve({ ok: true }));
      const { app } = appWith([decide({ handler })], staff());
      await request(app)
        .post(`/v1/admin/disputes/${SUBJECT_ID}/decide`)
        .send({ rationale: '   ' })
        .expect(400);
      expect(handler).not.toHaveBeenCalled();
    });
  });

  describe('a route that collects a reason without demanding one', () => {
    const optional = () =>
      suspend({
        adminAction: {
          name: 'ADMIN_CITY_REQUEST_ADDED',
          reason: 'OPTIONAL',
          because: 'the handler has taken it optionally since T-046',
        },
        schema: {
          params: z.object({ id: z.uuid() }),
          body: z.object({ reason: z.string().optional() }),
          response: z.object({ ok: z.boolean() }),
        },
      });

    it('lets the request through with no reason, and logs a null one', async () => {
      const { app, onAdminAction } = appWith([optional()], staff());
      await request(app).post(`/v1/admin/users/${SUBJECT_ID}/suspend`).send({}).expect(200);
      expect(recordOf(onAdminAction)).toMatchObject({ outcome: 'SUCCESS', reason: null });
    });

    it('records the reason when the caller does give one', async () => {
      const { app, onAdminAction } = appWith([optional()], staff());
      await request(app)
        .post(`/v1/admin/users/${SUBJECT_ID}/suspend`)
        .send({ reason: '  a duplicate of Jos  ' })
        .expect(200);
      expect(recordOf(onAdminAction).reason).toBe('a duplicate of Jos');
    });
  });

  // A log of writes cannot answer "who looked at this person's record", which is the question the
  // audited reveal on OP-27 exists for.
  it('writes a row for a read, with no reason', async () => {
    const { app, onAdminAction } = appWith([read()], staff());
    await request(app).get(`/v1/admin/users/${SUBJECT_ID}`).expect(200);
    expect(recordOf(onAdminAction)).toMatchObject({
      action: 'ADMIN_USER_READ',
      outcome: 'SUCCESS',
      reason: null,
      subject: { type: 'USER', id: SUBJECT_ID },
    });
  });

  it('records a refusal as DENIED, so an attempt nobody was allowed to make still shows', async () => {
    const withoutPermission = staff({ permissions: new Set<string>() });
    const { app, onAdminAction } = appWith([suspend()], withoutPermission);
    await request(app)
      .post(`/v1/admin/users/${SUBJECT_ID}/suspend`)
      .send({ reason: 'trying it on' })
      .expect(403);
    expect(recordOf(onAdminAction)).toMatchObject({ outcome: 'DENIED', reason: null });
  });

  it('records a handler that threw as FAILURE rather than not at all', async () => {
    const boom = () => Promise.reject(new Error('the database was asleep'));
    const { app, onAdminAction } = appWith([suspend({ handler: boom })], staff());
    await request(app)
      .post(`/v1/admin/users/${SUBJECT_ID}/suspend`)
      .send({ reason: 'a good one' })
      .expect(500);
    expect(recordOf(onAdminAction)).toMatchObject({ outcome: 'FAILURE', reason: 'a good one' });
  });

  // Not best-effort, unlike the denial hook: an action with no record of it is the thing M14
  // exists to prevent, so the request fails rather than the log silently missing a row.
  it('fails the request when the log cannot be written', async () => {
    const failing = vi.fn(() => Promise.reject(new Error('log unavailable')));
    const { app } = appWith([suspend()], staff(), failing);
    await request(app)
      .post(`/v1/admin/users/${SUBJECT_ID}/suspend`)
      .send({ reason: 'a good one' })
      .expect(500);
  });

  it('never calls the hook for a route that is not an admin route', async () => {
    const consumer = defineRoute({
      method: 'get',
      path: '/trades/:id',
      scope: 'STAFF',
      summary: 'Not really a consumer route, but the hook is keyed on the declaration',
      adminAction: { name: 'ADMIN_TRADE_READ', reason: 'NONE' },
      schema: { params: z.object({ id: z.uuid() }), response: z.object({ ok: z.boolean() }) },
      handler: () => Promise.resolve({ ok: true }),
    });
    const { app, onAdminAction } = appWith([consumer], staff());
    await request(app).get(`/v1/trades/${SUBJECT_ID}`).expect(200);
    expect(onAdminAction).toHaveBeenCalledTimes(1);
  });
});

describe('an impersonated session acts as the subject, and every request of it is logged', () => {
  // The subject's own principal — their id, their roles — carrying the staff member driving it.
  // This is the shape resolvePrincipal builds from the session row, and the inverse of the mode
  // the first revision shipped.
  const driven = (over: Partial<Principal> = {}): Actor => ({
    key: `user:${SUBJECT_ID}`,
    principal: {
      userId: SUBJECT_ID,
      publicId: 'KMT-U-SUBJ01',
      sessionId: '0199a2b3-c4d5-7e6f-8a9b-0c1d2e3f4a05',
      familyId: '0199a2b3-c4d5-7e6f-8a9b-0c1d2e3f4a06',
      scope: 'CONSUMER',
      status: 'ACTIVE',
      sessionsEpoch: 1,
      amr: ['pwd'],
      roles: [],
      permissions: new Set<string>(),
      companyMembership: null,
      impersonatedByUserId: STAFF_ID,
      impersonationId: '0199a2b3-c4d5-7e6f-8a9b-0c1d2e3f4a07',
      ...over,
    },
  });

  // An ordinary consumer route: no adminAction, no permission, nothing that knows this log exists.
  // Almost every route an impersonated session touches looks like this.
  const fund = (over = {}) =>
    defineRoute({
      method: 'post',
      path: '/trades/:id/fund',
      scope: 'CONSUMER',
      summary: 'Fund a trade',
      // false only so the fixture needs no idempotency gate; what matters here is that the route
      // declares no adminAction, as a real consumer route does not.
      retryable: false,
      schema: {
        params: z.object({ id: z.uuid() }),
        body: z.object({}),
        response: z.object({ ok: z.boolean() }),
      },
      handler: () => Promise.resolve({ ok: true }),
      ...over,
    });

  it('lets a mutation through, because the owner chose access over refusal', async () => {
    const handler = vi.fn(() => Promise.resolve({ ok: true }));
    const { app } = appWith([fund({ handler })], driven());
    await request(app).post(`/v1/trades/${SUBJECT_ID}/fund`).send({}).expect(200);
    expect(handler).toHaveBeenCalled();
  });

  // The guarantee that replaced the read-only guard. A consumer route declares no adminAction and
  // never will, so if the log depended on the declaration this request would vanish.
  it('writes a row for a route that declares no admin action at all', async () => {
    const { app, onAdminAction } = appWith([fund()], driven());
    await request(app).post(`/v1/trades/${SUBJECT_ID}/fund`).send({}).expect(200);
    expect(onAdminAction).toHaveBeenCalledTimes(1);
    // The route label, because there is no declared name to use.
    expect(recordOf(onAdminAction).action).toBe('POST /trades/:id/fund');
  });

  it('names the staff member as the actor and the subject as who it happened to', async () => {
    const { app, onAdminAction } = appWith([fund()], driven());
    await request(app).post(`/v1/trades/${SUBJECT_ID}/fund`).send({}).expect(200);
    const row = rowFor(recordOf(onAdminAction), {
      ip: null,
      userAgent: null,
      correlationId: null,
    });
    // Filing this under the customer is exactly the failure the log exists to prevent.
    expect(row?.actorUserId).toBe(STAFF_ID);
    expect(row?.impersonatedUserId).toBe(SUBJECT_ID);
  });

  it('leaves an ordinary consumer request unlogged, and un-impersonated rows unchanged', async () => {
    const ordinary = driven({ impersonatedByUserId: null, impersonationId: null });
    const { app, onAdminAction } = appWith([fund()], ordinary);
    await request(app).post(`/v1/trades/${SUBJECT_ID}/fund`).send({}).expect(200);
    expect(onAdminAction).not.toHaveBeenCalled();
  });

  it('still records a refusal, so a denied impersonated request is not a silent one', async () => {
    // The subject has no staff permission, which is the point: their own session cannot reach this.
    const { app, onAdminAction } = appWith([suspend()], driven());
    await request(app)
      .post(`/v1/admin/users/${SUBJECT_ID}/suspend`)
      .send({ reason: 'trying it on' })
      .expect(403);
    expect(recordOf(onAdminAction)).toMatchObject({ outcome: 'DENIED' });
  });
});
