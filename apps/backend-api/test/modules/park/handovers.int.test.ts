// T-094's handover log (PE1) and cash-fee read, through the platform's own mounting, against a real database.
//
// What matters: the counts are right at the period edges, the list is only ever the caller's own hubs, and
// nothing in the response is money (C23) — asserted on KEYS, not on a regex over the values.
import { randomUUID } from 'node:crypto';
import express from 'express';
import type { Redis } from 'ioredis';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDb, type Db } from '../../../src/db/index.js';
import { createIdentityAuth } from '../../../src/modules/identity/index.js';
import { parkRoutes } from '../../../src/modules/park/http/routes.js';
import { NO_COVERAGE_CACHE } from '../../../src/modules/park/infrastructure/redis/coverage-cache.js';
import { cashHandlingFeeView } from '../../../src/modules/park/services/cashFee.js';
import { errorHandler, notFound } from '../../../src/platform/errors.js';
import { mountRoutes } from '../../../src/platform/http/mount.js';
import { actorFor, type Actor } from '../../../src/platform/http/principal.js';
import { testPrincipal } from '../../support/actors.js';
import { infraEnabled } from '../../support/db-urls.js';
import { useTestDatabase } from '../../support/db.js';
import { createTestRedis, redisReady, seedUser, testConfig, testLogger } from '../identity/support.js';
import {
  custodyDeps,
  keyPaths,
  moneyKeys,
  seedHubWithAgent,
  seedParcel,
  stubPorts,
  type StubPorts,
} from './support.js';

interface Body {
  [key: string]: unknown;
}
const json = (res: request.Response) => res.body as Body;

describe.runIf(infraEnabled)('the handover log (T-094, PE1)', () => {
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

  const agentActor = (userId: string) => actorFor(testPrincipal(userId, { scope: 'LOGISTICS' }));

  /** A RELEASED custody event `ago` ago, on a fresh parcel with a trade code the port can resolve. */
  const released = async (
    hubId: string,
    agentId: string,
    ago: string,
  ): Promise<{ code: string; parcelId: string }> => {
    const tradeId = randomUUID();
    const code = `KMT-${String(1_000_000 + Math.floor(Math.random() * 8_999_999))}-NG`;
    ports.trades.set(code, tradeId);
    const parcelId = await seedParcel(t.owner(), {
      tradeId,
      originHubId: hubId,
      destinationHubId: hubId,
      status: 'RELEASED',
    });
    await t.owner().query(
      `INSERT INTO park.park_custody_events (parcel_id, hub_id, actor_agent_id, kind, occurred_at)
       VALUES ($1, $2, $3, 'RELEASED', now() - $4::interval)`,
      [parcelId, hubId, agentId, ago],
    );
    return { code, parcelId };
  };

  const scene = async () => {
    ports = stubPorts();
    const user = await seedUser(t.app());
    const hub = await seedHubWithAgent(t.owner(), user.userId);
    return { user, hub, app: appFor(agentActor(user.userId)) };
  };

  it('counts releases per period and lists the newest first, with no money in any key', async () => {
    const s = await scene();
    await released(s.hub.hubId, s.hub.agentId, '10 minutes');
    await released(s.hub.hubId, s.hub.agentId, '3 days');
    await released(s.hub.hubId, s.hub.agentId, '20 days');
    await released(s.hub.hubId, s.hub.agentId, '90 days');

    const res = await request(s.app).get('/v1/park/agent/handovers');
    expect(res.status).toBe(200);
    const body = json(res);
    expect(body.counts).toEqual({ today: 1, last7Days: 2, last30Days: 3, allTime: 4 });
    expect(body.total).toBe(4);
    const items = body.items as { releasedAt: string; tradeCode: string }[];
    expect(items).toHaveLength(4);
    const times = items.map((item) => Date.parse(item.releasedAt));
    expect(times).toEqual([...times].sort((a, b) => b - a));
    expect(items[0]?.tradeCode).toMatch(/^KMT-/);
    // C23: not a single key that could carry money, anywhere in the document.
    // `total` is the paginator's count of rows, which the shared money pattern also matches.
    expect(moneyKeys(body).filter((key) => key !== 'total')).toEqual([]);
    expect(keyPaths(body).filter((k) => /earn|balance|withdraw|commission|payout/i.test(k))).toEqual([]);
  });

  it('paginates the recent releases, and the counts do not change with the page', async () => {
    const s = await scene();
    for (const ago of ['1 hour', '2 days', '4 days']) await released(s.hub.hubId, s.hub.agentId, ago);
    const page2 = json(await request(s.app).get('/v1/park/agent/handovers?page=2&limit=2'));
    expect((page2.items as unknown[]).length).toBe(1);
    expect(page2.page).toBe(2);
    expect(page2.total).toBe(3);
    expect((page2.counts as Body).allTime).toBe(3);
  });

  it("shows only the caller's own hubs, and 404s a hub they are not at", async () => {
    const s = await scene();
    const otherUser = await seedUser(t.app());
    const other = await seedHubWithAgent(t.owner(), otherUser.userId);
    await released(s.hub.hubId, s.hub.agentId, '1 hour');
    await released(other.hubId, other.agentId, '1 hour');

    const mine = json(await request(s.app).get('/v1/park/agent/handovers'));
    expect(mine.total).toBe(1);

    const stranger = await request(s.app).get(`/v1/park/agent/handovers?hubId=${other.hubId}`);
    expect(stranger.status).toBe(404);
    const own = await request(s.app).get(`/v1/park/agent/handovers?hubId=${s.hub.hubId}`);
    expect(own.status).toBe(200);
    expect((json(own).hub as Body).id).toBe(s.hub.hubId);
  });

  it('is empty, not an error, for a hub with no releases yet', async () => {
    const s = await scene();
    const body = json(await request(s.app).get('/v1/park/agent/handovers'));
    expect(body.items).toEqual([]);
    expect(body.counts).toEqual({ today: 0, last7Days: 0, last30Days: 0, allTime: 0 });
  });

  it('is for a Park agent only: a consumer is refused', async () => {
    ports = stubPorts();
    const { userId } = await seedUser(t.app());
    const res = await request(appFor(actorFor(testPrincipal(userId, { scope: 'CONSUMER' })))).get(
      '/v1/park/agent/handovers',
    );
    expect([401, 403]).toContain(res.status);
  });

  it('keeps the cash handling fee and every money key out of every agent response (C23)', async () => {
    const s = await scene();
    const { parcelId } = await released(s.hub.hubId, s.hub.agentId, '1 hour');
    const live = await seedParcel(t.owner(), {
      tradeId: randomUUID(),
      originHubId: s.hub.hubId,
      destinationHubId: s.hub.hubId,
      status: 'AT_DESTINATION_HUB',
    });
    const paths = [
      '/v1/park/agent/me',
      '/v1/park/agent/parcels',
      `/v1/park/agent/parcels/${parcelId}`,
      `/v1/park/agent/parcels/${live}`,
      `/v1/park/agent/parcels/${parcelId}/events`,
      `/v1/park/agent/parcels/${live}/events`,
      '/v1/park/agent/handovers',
    ];
    for (const path of paths) {
      const res = await request(s.app).get(path);
      expect(res.status, path).toBe(200);
      expect(JSON.stringify(res.body), path).not.toMatch(/cashHandlingFee|cash handling/i);
      // `total` is the paginator's row count, which the shared money pattern also matches.
      expect(
        moneyKeys(res.body).filter((key) => key !== 'total'),
        path,
      ).toEqual([]);
    }
  });

  it('serves the cash handling fee notice to a consumer, straight from the fee file', async () => {
    ports = stubPorts();
    const { userId } = await seedUser(t.app());
    const res = await request(appFor(actorFor(testPrincipal(userId, { scope: 'CONSUMER' })))).get(
      '/v1/park/fees/cash-handling',
    );
    expect(res.status).toBe(200);
    expect(json(res)).toEqual(cashHandlingFeeView());
  });
});
