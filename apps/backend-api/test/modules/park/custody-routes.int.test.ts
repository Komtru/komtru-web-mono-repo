// T-092's routes through the platform's own mounting, with the REAL idempotency gate and the REAL
// Redis PIN budget.
//
// The replay criteria are the reason this file exists. "Retryable with `Idempotency-Key`" is a claim
// about the middleware plus the handler together, and a stubbed gate — which every other park suite
// uses — cannot test it: it would replay nothing and prove nothing. So here the gate is the one
// production runs, backed by this test's own Postgres and Redis.
import { randomUUID } from 'node:crypto';
import express from 'express';
import type { Redis } from 'ioredis';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDb, type Db } from '../../../src/db/index.js';
import { createIdentityAuth } from '../../../src/modules/identity/index.js';
import { PIN_BUDGETS, createPinBudget } from '../../../src/modules/park/infrastructure/redis/pin-budget.js';
import { parkRoutes } from '../../../src/modules/park/http/routes.js';
import { NO_COVERAGE_CACHE } from '../../../src/modules/park/infrastructure/redis/coverage-cache.js';
import { issuePin } from '../../../src/modules/park/services/pin.service.js';
import { errorHandler, notFound } from '../../../src/platform/errors.js';
import { createIdempotencyGate } from '../../../src/platform/http/idempotency.js';
import { mountRoutes } from '../../../src/platform/http/mount.js';
import { actorFor, type Actor } from '../../../src/platform/http/principal.js';
import { testPrincipal } from '../../support/actors.js';
import { infraEnabled } from '../../support/db-urls.js';
import { useTestDatabase } from '../../support/db.js';
import { createTestRedis, redisReady, seedUser, testConfig, testLogger } from '../identity/support.js';
import { custodyDeps, seedHubWithAgent, seedParcel, stubPorts, type Row, type StubPorts } from './support.js';

interface Body {
  [key: string]: unknown;
}
const json = (res: request.Response) => res.body as Body;

/**
 * Every key anywhere in a response, nested included.
 *
 * A PIN is four digits, so `JSON.stringify(body).not.toContain(pin)` passes by luck as often as by
 * design — and fails by luck too, the day those digits land inside a uuid. The honest question is
 * structural: does the response carry a field that holds a PIN at all?
 */
const keysDeep = (value: unknown): string[] =>
  value === null || typeof value !== 'object'
    ? []
    : Array.isArray(value)
      ? value.flatMap(keysDeep)
      : Object.entries(value as Record<string, unknown>).flatMap(([key, inner]) => [key, ...keysDeep(inner)]);

describe.runIf(infraEnabled)('the park agent routes (T-092)', () => {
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

  /** The app as production mounts it: real idempotency, real PIN budget, no route limiter. */
  const appFor = (actor: Actor, keyPrefix: string) => {
    const app = express();
    app.use(express.json());
    const router = express.Router();
    const custody = custodyDeps(db(), ports, createPinBudget({ redis, logger: testLogger, keyPrefix }));
    mountRoutes(
      parkRoutes({
        db,
        ports: () => ports,
        logger: () => testLogger,
        custody: () => custody,
        // T-093's coverage reads share the mount; these suites never call them.
        coverage: () => ({ db: db(), cache: NO_COVERAGE_CACHE }),
      }),
      {
        logger: testLogger,
        onDenied: createIdentityAuth({ db: db(), redis, config: testConfig(), logger: testLogger })
          .onAccessDenied,
        resolveActor: () => Promise.resolve(actor),
        rateLimit: () => Promise.resolve(),
        idempotency: createIdempotencyGate({ db: db(), redis, logger: testLogger }),
      },
    )(router);
    app.use('/v1', router);
    app.use(notFound);
    app.use(errorHandler(testLogger, () => undefined));
    return app;
  };

  const scene = async (status = 'AWAITING_SOURCE_DROPOFF') => {
    ports = stubPorts();
    const user = await seedUser(t.app());
    const hub = await seedHubWithAgent(t.owner(), user.userId);
    const tradeId = randomUUID();
    const tradeCode = `KMT-${String(1_000_000 + Math.floor(Math.random() * 8_999_999))}-NG`;
    ports.trades.set(tradeCode, tradeId);
    const parcelId = await seedParcel(t.owner(), {
      tradeId,
      originHubId: hub.hubId,
      destinationHubId: hub.hubId,
      status,
    });
    const actor = actorFor(testPrincipal(user.userId, { scope: 'LOGISTICS' }));
    return {
      hub,
      parcelId,
      tradeCode,
      agent: appFor(actor, `test:${randomUUID()}`),
      userId: user.userId,
    };
  };

  const pinFor = async (parcelId: string, leg: 'DROPOFF' | 'PICKUP') => {
    const custody = custodyDeps(db(), ports);
    return (await custody.db.transaction((tx) => issuePin(tx, custody, { parcelId, leg }))).pin;
  };

  const kinds = async (parcelId: string) =>
    (
      await t.owner().query<Row>(
        // The same order the timeline reads in: `recordCustody` writes a per-statement clock, so
        // two events from one transaction are ordered by when they were written (M1).
        `SELECT kind FROM park.park_custody_events WHERE parcel_id = $1 ORDER BY occurred_at, id`,
        [parcelId],
      )
    ).rows.map((row) => row.kind);

  // `platform.outbox` has no `id`: its primary key is `seq` (bigserial, so publication order
  // survives clock skew) and the event's own identifier is `event_id`.
  const outbox = async (type: string) =>
    (
      await t
        .owner()
        .query<Row>(`SELECT seq, event_id FROM platform.outbox WHERE event_type = $1 ORDER BY seq`, [type])
    ).rows;

  const attempts = async (parcelId: string, leg: string) =>
    (
      await t.owner().query<Row>(
        `SELECT attempts_count, locked_at FROM park.park_handover_pins
         WHERE parcel_id = $1 AND leg = $2 AND superseded_at IS NULL`,
        [parcelId, leg],
      )
    ).rows[0];

  describe('the scope', () => {
    it('refuses a consumer session on an agent route', async () => {
      ports = stubPorts();
      const user = await seedUser(t.app());
      const app = appFor(actorFor(testPrincipal(user.userId, { scope: 'CONSUMER' })), 'test:scope');
      await request(app).get('/v1/park/agent/me').expect(403);
    });

    it('answers an agent with no Park assignment an empty hub list, not an error', async () => {
      ports = stubPorts();
      const user = await seedUser(t.app());
      const app = appFor(actorFor(testPrincipal(user.userId, { scope: 'LOGISTICS' })), 'test:none');
      const res = await request(app).get('/v1/park/agent/me').expect(200);
      expect(json(res)).toMatchObject({ items: [], total: 0 });
    });
  });

  describe('Idempotency-Key', () => {
    it('replays an arrival instead of logging a second one', async () => {
      const { agent, parcelId, tradeCode } = await scene();
      const pin = await pinFor(parcelId, 'DROPOFF');
      const key = randomUUID();

      const first = await request(agent)
        .post('/v1/park/agent/arrivals')
        .set('Idempotency-Key', key)
        .send({ reference: tradeCode, pin, sealState: 'INTACT' })
        .expect(200);
      const second = await request(agent)
        .post('/v1/park/agent/arrivals')
        .set('Idempotency-Key', key)
        .send({ reference: tradeCode, pin, sealState: 'INTACT' })
        .expect(200);

      expect(second.headers['idempotent-replayed']).toBe('true');
      expect(json(second)).toEqual(json(first));
      expect(await kinds(parcelId)).toEqual(['PIN_ATTEMPT', 'DROPOFF_RECEIVED']);
      expect(await outbox('park.parcel.received')).toHaveLength(1);
      expect((await attempts(parcelId, 'DROPOFF'))?.attempts_count).toBe(1);
    });

    it('replays a SUCCESSFUL release: one attempt, one release, one event', async () => {
      const { agent, parcelId } = await scene('AT_DESTINATION_HUB');
      const pin = await pinFor(parcelId, 'PICKUP');
      const key = randomUUID();

      const first = await request(agent)
        .post(`/v1/park/agent/parcels/${parcelId}/release`)
        .set('Idempotency-Key', key)
        .send({ pin })
        .expect(200);
      const second = await request(agent)
        .post(`/v1/park/agent/parcels/${parcelId}/release`)
        .set('Idempotency-Key', key)
        .send({ pin })
        .expect(200);

      expect(json(second)).toEqual(json(first));
      expect(await outbox('park.parcel.released')).toHaveLength(1);
      expect((await kinds(parcelId)).filter((kind) => kind === 'RELEASED')).toHaveLength(1);
      expect((await attempts(parcelId, 'PICKUP'))?.attempts_count).toBe(1);
    });

    it('replays a FAILED PIN without charging a second attempt', async () => {
      const { agent, parcelId } = await scene('AT_DESTINATION_HUB');
      const pin = await pinFor(parcelId, 'PICKUP');
      const wrong = pin === '0000' ? '1111' : '0000';
      const key = randomUUID();

      await request(agent)
        .post(`/v1/park/agent/parcels/${parcelId}/release`)
        .set('Idempotency-Key', key)
        .send({ pin: wrong })
        .expect(422);
      await request(agent)
        .post(`/v1/park/agent/parcels/${parcelId}/release`)
        .set('Idempotency-Key', key)
        .send({ pin: wrong })
        .expect(422);

      expect((await attempts(parcelId, 'PICKUP'))?.attempts_count).toBe(1);
    });

    it('replays an inspection instead of recording a second one', async () => {
      const { agent, parcelId, hub } = await scene('AT_SOURCE_HUB');
      const photoFileId = randomUUID();
      ports.custodyPhotos.set(photoFileId, { hubId: hub.hubId, ready: true });
      const key = randomUUID();

      for (let i = 0; i < 2; i += 1) {
        await request(agent)
          .post(`/v1/park/agent/parcels/${parcelId}/inspections`)
          .set('Idempotency-Key', key)
          .send({ sealState: 'INTACT', photoFileId })
          .expect(200);
      }

      expect(await kinds(parcelId)).toEqual(['INSPECTED']);
      expect(await outbox('park.parcel.inspected')).toHaveLength(1);
    });

    it('replays an exception instead of opening a second case', async () => {
      const { agent, parcelId } = await scene('AT_DESTINATION_HUB');
      const key = randomUUID();
      for (let i = 0; i < 2; i += 1) {
        await request(agent)
          .post(`/v1/park/agent/parcels/${parcelId}/exceptions`)
          .set('Idempotency-Key', key)
          .send({ note: 'The box is open' })
          .expect(200);
      }
      expect(await kinds(parcelId)).toEqual(['EXCEPTION_RAISED']);
      expect(await outbox('park.parcel.exception')).toHaveLength(1);
    });
  });

  describe('the PIN refusals the agent app branches on', () => {
    it('returns PARK_PIN_INVALID with attemptsRemaining, then PARK_PIN_LOCKED', async () => {
      const { agent, parcelId } = await scene('AT_DESTINATION_HUB');
      const pin = await pinFor(parcelId, 'PICKUP');
      const wrong = pin === '0000' ? '1111' : '0000';

      const first = await request(agent)
        .post(`/v1/park/agent/parcels/${parcelId}/release`)
        .send({ pin: wrong })
        .expect(422);
      expect(json(first)).toMatchObject({ code: 'PARK_PIN_INVALID', attemptsRemaining: 2 });

      await request(agent)
        .post(`/v1/park/agent/parcels/${parcelId}/release`)
        .send({ pin: wrong })
        .expect(422);
      const third = await request(agent)
        .post(`/v1/park/agent/parcels/${parcelId}/release`)
        .send({ pin: wrong })
        .expect(409);
      expect(json(third)).toMatchObject({ code: 'PARK_PIN_LOCKED' });

      // The right PIN is refused from now on, and the parcel stays at the hub.
      const after = await request(agent)
        .post(`/v1/park/agent/parcels/${parcelId}/release`)
        .send({ pin })
        .expect(409);
      expect(json(after)).toMatchObject({ code: 'PARK_PIN_LOCKED' });
    });

    it('refuses a PIN that is not four digits before any attempt is charged', async () => {
      const { agent, parcelId } = await scene('AT_DESTINATION_HUB');
      await pinFor(parcelId, 'PICKUP');
      await request(agent)
        .post(`/v1/park/agent/parcels/${parcelId}/release`)
        .send({ pin: '12a4' })
        .expect(422);
      expect((await attempts(parcelId, 'PICKUP'))?.attempts_count).toBe(0);
    });
  });

  describe('the Redis budgets, on top of the attempt cap', () => {
    it('stops a parcel being hammered once its per-parcel budget is spent', async () => {
      const { agent, parcelId } = await scene('AT_DESTINATION_HUB');
      const perParcel = PIN_BUDGETS.find((window) => window.name === 'parcel');
      expect(perParcel).toBeDefined();
      const pin = await pinFor(parcelId, 'PICKUP');
      const wrong = pin === '0001' ? '0002' : '0001';

      // The attempt cap locks the PIN after three; the budget keeps refusing past that, which is
      // what stops a client grinding the endpoint after a lock.
      const statuses: number[] = [];
      for (let i = 0; i < (perParcel?.points ?? 6) + 1; i += 1) {
        const res = await request(agent)
          .post(`/v1/park/agent/parcels/${parcelId}/release`)
          .send({ pin: wrong });
        statuses.push(res.status);
      }
      expect(statuses.at(-1)).toBe(429);
      expect((await attempts(parcelId, 'PICKUP'))?.locked_at).not.toBeNull();
    });
  });

  describe('the reads', () => {
    it('shows a parcel with each leg’s PIN state and no PIN', async () => {
      const { agent, parcelId } = await scene('AT_DESTINATION_HUB');
      await pinFor(parcelId, 'PICKUP');
      const res = await request(agent).get(`/v1/park/agent/parcels/${parcelId}`).expect(200);
      const body = json(res);
      expect(body).toMatchObject({
        id: parcelId,
        status: 'AT_DESTINATION_HUB',
        pins: {
          DROPOFF: { issued: false },
          PICKUP: { issued: true, verified: false, locked: false, attemptsRemaining: 3 },
        },
      });
      for (const key of ['pin', 'pinHash', 'pinEnc', 'pin_hash', 'pin_enc']) {
        expect(keysDeep(body), key).not.toContain(key);
      }
      // The PIN state is exactly the four facts the app branches on, and nothing beside them.
      expect(Object.keys((body.pins as Record<string, Body>).PICKUP as Body).sort()).toEqual([
        'attemptsRemaining',
        'issued',
        'locked',
        'verified',
      ]);
    });

    it('takes an agent’s evidence ticket and their finalize of it, in one LOGISTICS session', async () => {
      // The route pair the agent app walks: ticket, upload to the provider, finalize. The second
      // half has no equivalent an agent can reach in M20 (`POST /files/:id/finalize` is CONSUMER),
      // which is the whole reason this route exists.
      const { agent, parcelId } = await scene('AT_SOURCE_HUB');
      const ticket = await request(agent)
        .post(`/v1/park/agent/parcels/${parcelId}/evidence`)
        .send({ contentType: 'image/jpeg' })
        .expect(200);
      const fileId = json(ticket).fileId as string;

      const finalized = await request(agent)
        .post(`/v1/park/agent/parcels/${parcelId}/evidence/${fileId}/finalize`)
        .expect(202);
      expect(json(finalized)).toMatchObject({ fileId, uploadState: 'READY' });

      // And the photo is usable where it was always meant to be used.
      await request(agent)
        .post(`/v1/park/agent/parcels/${parcelId}/inspections`)
        .send({ sealState: 'INTACT', photoFileId: fileId })
        .expect(200);
    });

    it('keeps the caller’s own key and the PIN row id off the timeline it hands back', async () => {
      const { agent, parcelId } = await scene('AT_DESTINATION_HUB');
      const pin = await pinFor(parcelId, 'PICKUP');
      const key = randomUUID();
      await request(agent)
        .post(`/v1/park/agent/parcels/${parcelId}/release`)
        .set('Idempotency-Key', key)
        .send({ pin: pin === '0000' ? '1111' : '0000' })
        .expect(422);

      const res = await request(agent).get(`/v1/park/agent/parcels/${parcelId}/events`).expect(200);
      const [attempt] = json(res).items as { kind: string; detail: Body }[];
      expect(attempt?.kind).toBe('PIN_ATTEMPT');
      // What the agent is shown: the leg and the verdict. Not the key, which belongs to whoever
      // sent it, and not the PIN row id, which is bookkeeping.
      expect(attempt?.detail).toMatchObject({ leg: 'PICKUP', matched: false });
      expect(Object.keys(attempt?.detail ?? {})).not.toContain('idempotencyKey');
      expect(Object.keys(attempt?.detail ?? {})).not.toContain('pinId');
      expect(JSON.stringify(json(res))).not.toContain(key);

      // It is still on the row, because that is what makes a retry cost nothing.
      const [row] = (
        await t
          .owner()
          .query<Row>(`SELECT detail FROM park.park_custody_events WHERE parcel_id = $1`, [parcelId])
      ).rows;
      expect(row?.detail).toMatchObject({ idempotencyKey: key });
    });

    it('paginates the custody timeline', async () => {
      const { agent, parcelId } = await scene('AT_DESTINATION_HUB');
      const pin = await pinFor(parcelId, 'PICKUP');
      await request(agent).post(`/v1/park/agent/parcels/${parcelId}/release`).send({ pin }).expect(200);

      const res = await request(agent).get(`/v1/park/agent/parcels/${parcelId}/events?limit=1`).expect(200);
      expect(json(res)).toMatchObject({ limit: 1, total: 2 });
      expect((json(res).items as unknown[]).length).toBe(1);
    });
  });
});
