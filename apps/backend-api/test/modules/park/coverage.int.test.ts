// Coverage (T-093, design §7.8) against a real database: which cities Park can carry a parcel for,
// and what changes that.
//
// The four cases T-093 names are the first four tests, in the order the ticket writes them: Jos with
// no hub rejects Park; a Jos hub still in onboarding rejects it; activating it with a release-capable
// agent allows it; suspending that agent removes it again.
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createDb, type Db } from '../../../src/db/index.js';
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
import { createTestRedis, redisReady, seedUser } from '../identity/support.js';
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
});
