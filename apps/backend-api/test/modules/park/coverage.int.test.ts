// Coverage (T-093, design §7.8) against a real database: which cities Park can carry a parcel for,
// and what changes that.
//
// The four cases T-093 names are the first four tests, in the order the ticket writes them: Jos with
// no hub rejects Park; a Jos hub still in onboarding rejects it; activating it with a release-capable
// agent allows it; suspending that agent removes it again.
import { randomUUID } from 'node:crypto';
import type { Redis } from 'ioredis';
import { describe, expect, it } from 'vitest';
import { createDb, type Db } from '../../../src/db/index.js';
import { PARK_COMPANY_ID } from '../../../src/modules/logistics/domain/company.js';
import { logisticsMemberActivated } from '../../../src/modules/logistics/index.js';
import { createParkModule } from '../../../src/modules/park/module.js';
import type { AfterCommit, EventBus, EventSubscription } from '../../../src/platform/events/bus.js';
import { createCoverageCache } from '../../../src/modules/park/infrastructure/redis/coverage-cache.js';
import { NO_COVERAGE_CACHE } from '../../../src/modules/park/infrastructure/redis/coverage-cache.js';
import {
  hubForParcel,
  hubsServingCity,
  invalidateCity,
  invalidateHub,
  serviceableCities,
  serviceableCityIds,
  serviceableCityIdsFresh,
  type CoverageDeps,
} from '../../../src/modules/park/services/coverage.service.js';
import { infraEnabled } from '../../support/db-urls.js';
import { useTestDatabase } from '../../support/db.js';
import { createTestRedis, redisReady, seedUser, testConfig } from '../identity/support.js';
import { CITY_ID, OTHER_CITY_ID, logger as parkLogger, seedHubWithAgent } from './support.js';

describe.runIf(infraEnabled)('park coverage (T-093)', () => {
  const t = useTestDatabase();
  const db = (): Db => createDb(t.app());
  const deps = (): CoverageDeps => ({ db: db(), cache: NO_COVERAGE_CACHE });

  const serves = async (cityId: string): Promise<boolean> =>
    (await serviceableCityIdsFresh(db(), [cityId])).has(cityId);

  it('refuses a city with no hub at all', async () => {
    expect(await serves(OTHER_CITY_ID)).toBe(false);
  });

  it('refuses a city whose only hub is still in onboarding', async () => {
    const user = (await seedUser(t.app())).userId;
    await seedHubWithAgent(t.owner(), user, { cityId: OTHER_CITY_ID, hubStatus: 'PENDING' });
    expect(await serves(OTHER_CITY_ID)).toBe(false);
  });

  it('serves a city once a hub is active and open with a release-capable agent', async () => {
    const user = (await seedUser(t.app())).userId;
    await seedHubWithAgent(t.owner(), user, { cityId: OTHER_CITY_ID });
    expect(await serves(OTHER_CITY_ID)).toBe(true);
  });

  it('stops serving the city when that agent is suspended', async () => {
    const user = (await seedUser(t.app())).userId;
    const hub = await seedHubWithAgent(t.owner(), user, { cityId: OTHER_CITY_ID });
    expect(await serves(OTHER_CITY_ID)).toBe(true);

    await t
      .owner()
      .query(`UPDATE park.park_hub_agents SET status = 'SUSPENDED' WHERE hub_id = $1`, [hub.hubId]);
    expect(await serves(OTHER_CITY_ID)).toBe(false);
  });

  it('needs BOTH a receiving and a releasing agent, which may be two people', async () => {
    const receiver = (await seedUser(t.app())).userId;
    const hub = await seedHubWithAgent(t.owner(), receiver, {
      cityId: OTHER_CITY_ID,
      canReceive: true,
      canRelease: false,
    });
    // A hub that can take a parcel in but has nobody who may hand it over is not coverage: the buyer
    // would arrive at a counter nobody can release from.
    expect(await serves(OTHER_CITY_ID)).toBe(false);

    const releaser = (await seedUser(t.app())).userId;
    const member = (
      await t.owner().query<{ id: string }>(
        `INSERT INTO logistics.logistics_company_members (company_id, user_id, role, status)
         SELECT company_id, $1, 'OPERATOR', 'ACTIVE' FROM logistics.logistics_company_members WHERE id = $2
         RETURNING id`,
        [releaser, hub.memberId],
      )
    ).rows[0]?.id;
    await t.owner().query(
      `INSERT INTO park.park_hub_agents
         (hub_id, member_id, user_id, role_label, status, can_receive, can_inspect, can_release, can_add_staff, release_approved_by)
       VALUES ($1, $2, $3, 'STAFF', 'ACTIVE', false, false, true, false, $4)`,
      [hub.hubId, member, releaser, randomUUID()],
    );
    expect(await serves(OTHER_CITY_ID)).toBe(true);
  });

  it('drops a hub that is active but closed for parcels', async () => {
    const user = (await seedUser(t.app())).userId;
    await seedHubWithAgent(t.owner(), user, { cityId: OTHER_CITY_ID, operatingState: 'FULL' });
    expect(await serves(OTHER_CITY_ID)).toBe(false);
  });

  it('lists the hubs serving a city, paginated, with no agent named', async () => {
    const user = (await seedUser(t.app())).userId;
    await seedHubWithAgent(t.owner(), user, { cityId: CITY_ID });
    const page = await hubsServingCity(deps(), CITY_ID, { limit: 10, offset: 0 });
    expect(page.total).toBe(1);
    expect(page.items[0]?.addressLine).toContain('Ikorodu Road');
    expect(JSON.stringify(page.items)).not.toContain(user);
  });

  it('counts the hubs behind each serviceable city', async () => {
    const one = (await seedUser(t.app())).userId;
    const two = (await seedUser(t.app())).userId;
    await seedHubWithAgent(t.owner(), one, { cityId: CITY_ID });
    await seedHubWithAgent(t.owner(), two, { cityId: CITY_ID });
    const page = await serviceableCities(deps(), { limit: 10, offset: 0 });
    expect(page.items).toEqual([{ cityId: CITY_ID, hubCount: 2 }]);
  });

  it('pages both lists in the query, and still counts the whole thing', async () => {
    const one = (await seedUser(t.app())).userId;
    const two = (await seedUser(t.app())).userId;
    await seedHubWithAgent(t.owner(), one, { cityId: CITY_ID });
    await seedHubWithAgent(t.owner(), two, { cityId: CITY_ID });
    await seedHubWithAgent(t.owner(), (await seedUser(t.app())).userId, { cityId: OTHER_CITY_ID });

    const first = await hubsServingCity(deps(), CITY_ID, { limit: 1, offset: 0 });
    const second = await hubsServingCity(deps(), CITY_ID, { limit: 1, offset: 1 });
    expect([first.items, second.items].map((items) => items.length)).toEqual([1, 1]);
    expect(first.items[0]?.id).not.toBe(second.items[0]?.id);
    expect([first.total, second.total]).toEqual([2, 2]);
    expect(await hubsServingCity(deps(), CITY_ID, { limit: 1, offset: 2 })).toEqual({ items: [], total: 2 });

    // The city list counts cities, not the hubs behind them: two cities, one row per page.
    const cities = await serviceableCities(deps(), { limit: 1, offset: 0 });
    expect(cities.items).toHaveLength(1);
    expect(cities.total).toBe(2);
    const rest = await serviceableCities(deps(), { limit: 1, offset: 1 });
    expect(rest.items.map((row) => row.cityId)).not.toEqual(cities.items.map((row) => row.cityId));
  });

  it('judges one hub for a parcel: it exists, and whether it covers its city today', async () => {
    const user = (await seedUser(t.app())).userId;
    const hub = await seedHubWithAgent(t.owner(), user, { cityId: CITY_ID });
    const found = await hubForParcel(db(), hub.hubId);
    expect(found?.covered).toBe(true);
    expect(found?.hub.cityId).toBe(CITY_ID);
    expect(await hubForParcel(db(), randomUUID())).toBeUndefined();
  });

  it('both paths agree: the city set and the single-hub judgement', async () => {
    const user = (await seedUser(t.app())).userId;
    const hub = await seedHubWithAgent(t.owner(), user, { cityId: CITY_ID });
    const states: ('ACTIVE' | 'SUSPENDED')[] = ['ACTIVE', 'SUSPENDED'];
    for (const state of states) {
      await t.owner().query(`UPDATE park.park_hubs SET status = $2 WHERE id = $1`, [hub.hubId, state]);
      // The EXISTS in `coveringHubs`' WHERE and the two reads behind `isCovered` are two expressions
      // of one rule in two shapes; nothing but this keeps them saying the same thing.
      const inSet = (await serviceableCityIdsFresh(db(), [CITY_ID])).has(CITY_ID);
      const judged = (await hubForParcel(db(), hub.hubId))?.covered;
      expect(judged).toBe(inSet);
    }
  });

  describe('the Redis cache', () => {
    it('answers from the cache, and forgets a city when its hub changes', async () => {
      const redis = createTestRedis();
      await redisReady(redis);
      try {
        const keyPrefix = `park:test:${randomUUID()}`;
        const cached: CoverageDeps = {
          db: db(),
          cache: createCoverageCache({ redis, logger: parkLogger, keyPrefix }),
        };
        const user = (await seedUser(t.app())).userId;
        const hub = await seedHubWithAgent(t.owner(), user, { cityId: CITY_ID });

        expect([...(await serviceableCityIds(cached, db(), [CITY_ID]))]).toEqual([CITY_ID]);

        // Suspend the hub behind the city's back: the cache still says yes, which is exactly why the
        // parcel creation re-reads the database and never this.
        await t.owner().query(`UPDATE park.park_hubs SET status = 'SUSPENDED' WHERE id = $1`, [hub.hubId]);
        expect([...(await serviceableCityIds(cached, db(), [CITY_ID]))]).toEqual([CITY_ID]);
        expect(await serviceableCityIdsFresh(db(), [CITY_ID])).toEqual(new Set());

        await invalidateCity(cached, CITY_ID);
        expect([...(await serviceableCityIds(cached, db(), [CITY_ID]))]).toEqual([]);
      } finally {
        await redis.quit();
      }
    });

    it('caches a "no" as firmly as a "yes", so a miss is not a query every time', async () => {
      const redis = createTestRedis();
      await redisReady(redis);
      try {
        const keyPrefix = `park:test:${randomUUID()}`;
        const cached: CoverageDeps = {
          db: db(),
          cache: createCoverageCache({ redis, logger: parkLogger, keyPrefix }),
        };
        expect([...(await serviceableCityIds(cached, db(), [OTHER_CITY_ID]))]).toEqual([]);

        // Now make it true in the database and ask again: the cached "no" answers.
        const user = (await seedUser(t.app())).userId;
        const hub = await seedHubWithAgent(t.owner(), user, { cityId: OTHER_CITY_ID });
        expect([...(await serviceableCityIds(cached, db(), [OTHER_CITY_ID]))]).toEqual([]);

        // And the agent-side invalidation, which knows a hub rather than a city, clears it.
        await invalidateHub(cached, hub.hubId);
        expect([...(await serviceableCityIds(cached, db(), [OTHER_CITY_ID]))]).toEqual([OTHER_CITY_ID]);
      } finally {
        await redis.quit();
      }
    });
  });

  // --- the agent path, through the module's own subscriber -------------------------------------
  //
  // §7.8 counts ACTIVE assignments, and an agent's assignment becomes ACTIVE on their first logistics
  // sign-in — inside an event handler, nowhere near the ship step that cached "Park does not serve
  // this city". These run the module's REAL subscription (the one `start()` registers) over the real
  // event, because the bug this guards against is not in `invalidateHub`: it is in nobody calling it.
  describe('a hub that becomes serviceable when its agent signs in', () => {
    interface Delivery {
      /** The work the handler deferred until its own transaction had committed, if any. */
      after: AfterCommit | undefined;
    }

    /** Delivers `logistics.member.activated` to park's subscriber exactly as the bus would. */
    const deliverMemberActivated = async (
      redis: Redis,
      memberId: string,
      userId: string,
    ): Promise<Delivery> => {
      const subscriptions: EventSubscription[] = [];
      const recorder = {
        subscribe: (subscription: EventSubscription) => subscriptions.push(subscription),
      } as unknown as EventBus;
      const module = createParkModule();
      await module.start?.({
        db: db(),
        redis,
        config: testConfig(),
        logger: parkLogger,
        events: recorder,
        emitter: {} as never,
        queues: {} as never,
      });
      const listening = subscriptions.filter(
        (subscription) => subscription.event.eventType === logisticsMemberActivated.eventType,
      );
      // If this ever reads `[]`, the module stopped listening and every assertion below would pass
      // against a cache nothing had touched.
      expect(listening.map((subscription) => subscription.name)).toEqual(['park.on-member-activated']);
      const payload = logisticsMemberActivated.payload.parse({
        memberId,
        companyId: PARK_COMPANY_ID,
        userId,
      });
      const subscription = listening[0];
      if (!subscription) throw new Error('park: nothing listens to logistics.member.activated');
      const after = await db().transaction((tx) =>
        subscription.handler(
          { eventId: randomUUID(), eventType: logisticsMemberActivated.eventType, payload } as never,
          tx,
        ),
      );
      await module.stop?.();
      return { after: after ?? undefined };
    };

    const invited = async (cityId: string) => {
      const userId = (await seedUser(t.app())).userId;
      return {
        userId,
        hub: await seedHubWithAgent(t.owner(), userId, {
          cityId,
          status: 'INVITED',
          memberStatus: 'INVITED',
        }),
      };
    };

    it('forgets the cached "no" when the event activates its only release-capable agent', async () => {
      const redis = createTestRedis();
      await redisReady(redis);
      try {
        const cityId = randomUUID();
        const { hub, userId } = await invited(cityId);
        // The module's own cache, so this reads what the subscriber writes to.
        const cached: CoverageDeps = { db: db(), cache: createCoverageCache({ redis, logger: parkLogger }) };

        // A seller asks before the agent has ever signed in: not serviceable, and that "no" is cached.
        expect([...(await serviceableCityIds(cached, db(), [cityId]))]).toEqual([]);
        expect(await serviceableCityIdsFresh(db(), [cityId])).toEqual(new Set());

        const { after } = await deliverMemberActivated(redis, hub.memberId, userId);
        // The database says yes the moment the handler's transaction commits...
        expect(await serviceableCityIdsFresh(db(), [cityId])).toEqual(new Set([cityId]));
        // ...and the forget is after-commit work, not done inside that transaction, so until it runs
        // the stale "no" is still there. Doing it inline would let the next reader refill it.
        expect([...(await serviceableCityIds(cached, db(), [cityId]))]).toEqual([]);

        expect(after).toBeTypeOf('function');
        await after?.();
        expect([...(await serviceableCityIds(cached, db(), [cityId]))]).toEqual([cityId]);
      } finally {
        await redis.quit();
      }
    });

    it('defers nothing when the event activated no assignment, so a redelivery is not a flush', async () => {
      const redis = createTestRedis();
      await redisReady(redis);
      try {
        const cityId = randomUUID();
        const { hub, userId } = await invited(cityId);
        const first = await deliverMemberActivated(redis, hub.memberId, userId);
        expect(first.after).toBeTypeOf('function');
        const again = await deliverMemberActivated(redis, hub.memberId, userId);
        expect(again.after).toBeUndefined();
      } finally {
        await redis.quit();
      }
    });
  });
});
