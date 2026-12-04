// T-091's routes through the platform's route mounting, against a real database: scopes, the two
// permissions, the reason rule (body or X-Admin-Reason), the policy citation, strict bodies, pagination,
// and one full journey over HTTP from a saved draft to an active hub and its suspension.
import express from 'express';
import type { Redis } from 'ioredis';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDb, type Db } from '../../../src/db/index.js';
import { createIdentityAuth } from '../../../src/modules/identity/index.js';
import { parkRoutes } from '../../../src/modules/park/http/routes.js';
import { NO_COVERAGE_CACHE } from '../../../src/modules/park/infrastructure/redis/coverage-cache.js';
import { errorHandler, notFound } from '../../../src/platform/errors.js';
import { mountRoutes } from '../../../src/platform/http/mount.js';
import { actorFor, type Actor } from '../../../src/platform/http/principal.js';
import { testPrincipal } from '../../support/actors.js';
import { infraEnabled } from '../../support/db-urls.js';
import { useTestDatabase } from '../../support/db.js';
import { createTestRedis, redisReady, seedUser, testConfig, testLogger } from '../identity/support.js';
import {
  completeDraft,
  custodyDeps,
  ensureParkCompany,
  stubPorts,
  verifyIdentity,
  type StubPorts,
} from './support.js';

interface Body {
  [key: string]: unknown;
}
const json = (res: request.Response) => res.body as Body;

describe.runIf(infraEnabled)('the park routes (T-091)', () => {
  const t = useTestDatabase();
  const db = (): Db => createDb(t.app());
  let redis: Redis;
  let ports: StubPorts;
  beforeAll(async () => {
    redis = createTestRedis();
    await redisReady(redis);
  });
  afterAll(async () => {
    await redis.quit();
  });

  const applicant = async () => {
    const { userId } = await seedUser(t.app());
    return { userId, actor: actorFor(testPrincipal(userId, { scope: 'CONSUMER' })) };
  };
  const staff = async (permissions: string[]) => {
    const { userId } = await seedUser(t.app());
    return {
      userId,
      actor: actorFor(
        testPrincipal(userId, {
          scope: 'STAFF',
          roles: ['PARK_OPERATIONS'],
          permissions: new Set(permissions),
        }),
      ),
    };
  };
  const appFor = (actor: Actor) => {
    const app = express();
    app.use(express.json());
    const router = express.Router();
    mountRoutes(
      parkRoutes({
        db,
        ports: () => ports,
        logger: () => testLogger,
        custody: () => custodyDeps(db(), ports),
        // T-093's coverage reads share the mount; this suite never calls them.
        coverage: () => ({ db: db(), cache: NO_COVERAGE_CACHE }),
      }),
      {
        logger: testLogger,
        onDenied: createIdentityAuth({ db: db(), redis, config: testConfig(), logger: testLogger })
          .onAccessDenied,
        resolveActor: () => Promise.resolve(actor),
        rateLimit: () => Promise.resolve(),
        idempotency: (_input, run) => run(),
      },
    )(router);
    app.use('/v1', router);
    app.use(notFound);
    app.use(errorHandler(testLogger, () => undefined));
    return app;
  };

  const VIEW = 'park.view';
  const MANAGE = 'park.manage';

  const submitAs = async (me: Awaited<ReturnType<typeof applicant>>) => {
    await ensureParkCompany(t.owner());
    const saved = json(
      await request(appFor(me.actor)).put('/v1/park/applications/me').send(completeDraft(ports, me.userId)),
    );
    const res = await request(appFor(me.actor))
      .post(`/v1/park/applications/${String(saved.id)}/submit`)
      .send({});
    expect(res.status).toBe(200);
    return String(saved.id);
  };

  describe('the applicant', () => {
    it('reads null before starting, saves a draft, and reads it back', async () => {
      ports = stubPorts();
      const me = await applicant();
      const before = await request(appFor(me.actor)).get('/v1/park/applications/me');
      expect(before.status).toBe(200);
      expect(before.body).toBeNull();

      const saved = await request(appFor(me.actor))
        .put('/v1/park/applications/me')
        .send({ operatorName: 'God is Good Motors', contactPhone: '0803 123 4567' });
      expect(saved.status).toBe(200);
      expect(json(saved)).toMatchObject({
        status: 'DRAFT',
        canEdit: true,
        form: { operatorName: 'God is Good Motors' },
      });
      expect(json(await request(appFor(me.actor)).get('/v1/park/applications/me'))).toMatchObject({
        id: json(saved).id,
      });
    });

    it('answers 422 on submit without the authorization evidence, naming it', async () => {
      ports = stubPorts();
      const me = await applicant();
      const draft = completeDraft(ports, me.userId);
      const saved = json(
        await request(appFor(me.actor))
          .put('/v1/park/applications/me')
          .send({ ...draft, documents: [draft.documents[0]] }),
      );
      const res = await request(appFor(me.actor))
        .post(`/v1/park/applications/${String(saved.id)}/submit`)
        .send({});
      expect(res.status).toBe(422);
      expect(json(res)).toMatchObject({
        code: 'VALIDATION_FAILED',
        title: 'Evidence is required before you can submit',
      });
      expect(JSON.stringify(res.body)).toContain('documents.AUTHORIZATION_EVIDENCE');
    });

    it('refuses a bank field, an unknown member, a bad phone number, a bad slot, and a malformed id', async () => {
      ports = stubPorts();
      const me = await applicant();
      const put = (body: Body) => request(appFor(me.actor)).put('/v1/park/applications/me').send(body);
      expect((await put({ bankName: 'GTBank' })).status).toBe(422);
      expect((await put({ payoutAccountId: '7a3c0f00-0000-4000-8000-000000000001' })).status).toBe(422);
      expect((await put({ contactPhone: 'call me' })).status).toBe(422);
      expect(
        (
          await put({
            documents: [
              { docType: 'IDENTITY_DOCUMENT', slot: 2, fileId: '7a3c0f00-0000-4000-8000-000000000001' },
            ],
          })
        ).status,
      ).toBe(422);
      expect(
        (await request(appFor(me.actor)).post('/v1/park/applications/not-a-uuid/submit').send({})).status,
      ).toBe(422);
    });

    it('keeps the applicant routes to the CONSUMER scope', async () => {
      ports = stubPorts();
      const reviewer = await staff([VIEW, MANAGE]);
      expect((await request(appFor(reviewer.actor)).get('/v1/park/applications/me')).status).toBe(403);
    });
  });

  describe('the permissions', () => {
    it('answers 403 to a consumer on every admin route and to staff without the permission', async () => {
      ports = stubPorts();
      const me = await applicant();
      const viewer = await staff([VIEW]);
      const nobody = await staff([]);
      const id = '7a3c0f00-0000-4000-8000-000000000001';
      for (const path of [
        '/v1/admin/park/applications',
        '/v1/admin/park/applications/count',
        '/v1/admin/park/hubs',
        `/v1/admin/park/hubs/${id}`,
      ]) {
        expect((await request(appFor(me.actor)).get(path)).status, path).toBe(403);
        expect((await request(appFor(nobody.actor)).get(path)).status, path).toBe(403);
        expect((await request(appFor(viewer.actor)).get(path)).status, path).not.toBe(403);
      }
      for (const action of ['suspend', 'reinstate', 'close', 'reopen']) {
        const res = await request(appFor(viewer.actor))
          .post(`/v1/admin/park/hubs/${id}/${action}`)
          .send({ reason: 'x' });
        expect(res.status, action).toBe(403);
      }
      expect(
        (await request(appFor(viewer.actor)).post('/v1/admin/park/registrations').send({ agentUserId: id }))
          .status,
      ).toBe(403);
    });
  });

  describe('the review journey', () => {
    it('takes an application, refuses an approval until the checks are resolved, then activates a hub, and then manages it', async () => {
      ports = stubPorts();
      const me = await applicant();
      const reviewer = await staff([VIEW, MANAGE]);
      const as = appFor(reviewer.actor);
      const id = await submitAs(me);

      const queue = await request(as).get('/v1/admin/park/applications');
      expect(queue.status).toBe(200);
      expect(json(queue)).toMatchObject({ page: 1, total: 1 });
      expect(json(await request(as).get('/v1/admin/park/applications/count'))).toEqual({ awaitingReview: 1 });
      const detail = json(await request(as).get(`/v1/admin/park/applications/${id}`));
      expect(detail).toMatchObject({ unresolved: ['IDENTITY', 'AUTHORITY'] });
      expect(JSON.stringify(detail)).not.toContain('files.test');

      expect((await request(as).post(`/v1/admin/park/applications/${id}/assign`).send({})).status).toBe(200);
      const refused = await request(as)
        .post(`/v1/admin/park/applications/${id}/approve`)
        .send({ reason: 'Looks right', policyCitation: 'PARK-POL-1' });
      expect(refused.status).toBe(409);
      expect(json(refused)).toMatchObject({ unresolved: ['IDENTITY', 'AUTHORITY'] });

      // The reason rule: 400 without one, in the body or the header.
      expect(
        (await request(as).post(`/v1/admin/park/applications/${id}/confirm-authority`).send({})).status,
      ).toBe(400);
      expect(
        (
          await request(as)
            .post(`/v1/admin/park/applications/${id}/confirm-authority`)
            .set('X-Admin-Reason', 'Letter read')
            .send({})
        ).status,
      ).toBe(200);
      await verifyIdentity(t.owner(), me.userId);

      // The citation rule: 422 without one.
      expect(
        (await request(as).post(`/v1/admin/park/applications/${id}/approve`).send({ reason: 'Fine' })).status,
      ).toBe(422);
      const signed = await request(as).get(
        `/v1/admin/park/applications/${id}/documents/AUTHORIZATION_EVIDENCE/1`,
      );
      expect(signed.status).toBe(200);
      expect(json(signed)).toMatchObject({ docType: 'AUTHORIZATION_EVIDENCE', slot: 1 });

      const approved = await request(as)
        .post(`/v1/admin/park/applications/${id}/approve`)
        .send({ reason: 'Authorization confirmed', policyCitation: 'PARK-POL-1' });
      expect(approved.status).toBe(200);
      const { hubId, hubCode } = json(approved) as { hubId: string; hubCode: string };
      expect(hubCode).toMatch(/^H-JIB-\d{3}$/);

      const mine = json(await request(appFor(me.actor)).get('/v1/park/applications/me'));
      expect(mine).toMatchObject({ status: 'APPROVED', hub: { code: hubCode } });

      const hubs = json(
        await request(as).get('/v1/admin/park/hubs?stateId=' + completeDraft(ports, 'x').stateId),
      );
      expect(hubs).toMatchObject({
        total: 1,
        items: [{ id: hubId, status: 'ACTIVE', primaryAgent: { userId: me.userId } }],
      });
      expect((await request(as).get('/v1/admin/park/hubs?limit=0')).status).toBe(422);

      const suspended = await request(as).post(`/v1/admin/park/hubs/${hubId}/suspend`).send({});
      expect(suspended.status).toBe(400);
      const ok = await request(as)
        .post(`/v1/admin/park/hubs/${hubId}/suspend`)
        .set('X-Admin-Reason', 'Audit')
        .send({});
      expect(ok.status).toBe(200);
      expect(json(ok)).toMatchObject({ status: 'SUSPENDED', hubId });
      expect(json(await request(as).get(`/v1/admin/park/hubs/${hubId}`))).toMatchObject({
        status: 'SUSPENDED',
        history: [{ action: 'SUSPENDED', reason: 'Audit' }, { action: 'ACTIVATED' }],
      });
      expect(
        (
          await request(as)
            .post(`/v1/admin/park/hubs/${hubId}/suspend`)
            .set('X-Admin-Reason', 'Again')
            .send({})
        ).status,
      ).toBe(409);
    });

    it('answers 404 for an application that does not exist, and 403 for the applicant reviewing their own', async () => {
      ports = stubPorts();
      const reviewer = await staff([VIEW, MANAGE]);
      expect(
        (
          await request(appFor(reviewer.actor)).get(
            '/v1/admin/park/applications/7a3c0f00-0000-4000-8000-000000000001',
          )
        ).status,
      ).toBe(404);

      const me = await applicant();
      const id = await submitAs(me);
      // A staff member who is also the applicant cannot take their own application.
      const asSelf = appFor(
        actorFor(
          testPrincipal(me.userId, {
            scope: 'STAFF',
            roles: ['PARK_OPERATIONS'],
            permissions: new Set([VIEW, MANAGE]),
          }),
        ),
      );
      expect((await request(asSelf).post(`/v1/admin/park/applications/${id}/assign`).send({})).status).toBe(
        403,
      );
    });

    it('registers a hub for an agent through staff routes, as a separate draft, then submits it', async () => {
      ports = stubPorts();
      await ensureParkCompany(t.owner());
      const registrar = await staff([VIEW, MANAGE]);
      const agent = await seedUser(t.app());
      const as = appFor(registrar.actor);
      const { documents, ...fields } = completeDraft(ports, registrar.userId);

      const started = await request(as)
        .post('/v1/admin/park/registrations')
        .send({ agentUserId: agent.userId, operatorName: 'Park Co' });
      expect(started.status).toBe(200);
      expect(json(started)).toMatchObject({ origin: 'TRUSTOPS_REGISTERED', status: 'DRAFT' });
      const rid = String(json(started).id);
      expect((await request(as).post(`/v1/admin/park/registrations/${rid}/submit`).send({})).status).toBe(
        422,
      );
      expect(
        (
          await request(as)
            .put(`/v1/admin/park/registrations/${rid}`)
            .send({ ...fields, documents })
        ).status,
      ).toBe(200);
      expect((await request(as).post(`/v1/admin/park/registrations/${rid}/submit`).send({})).status).toBe(
        200,
      );
      expect(json(await request(as).get('/v1/admin/park/applications'))).toMatchObject({
        total: 1,
        items: [{ origin: 'TRUSTOPS_REGISTERED' }],
      });
      // A bank field is not a thing a registration has either.
      expect(
        (await request(as).put(`/v1/admin/park/registrations/${rid}`).send({ accountNumber: '0123456789' }))
          .status,
      ).toBe(422);
    });
  });
});
