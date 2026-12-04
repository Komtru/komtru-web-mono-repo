// Coverage (T-093, design §7.8): which cities Park can actually carry a parcel for, and which hubs
// in a city a seller may choose.
//
// The rule itself is pure (`domain/coverage.ts`); this file is the query, the cache and the
// invalidation. Two callers, and they need different guarantees:
//
//  - **the ship step** asks about two cities and may read a cached answer — it is drawing a screen,
//    and a wrong "yes" costs a refusal at the next step, not a lost parcel;
//  - **parcel creation** asks again inside its own transaction and NEVER reads the cache, because
//    that answer is a promise about a physical item somebody is about to hand over.
import { and, eq, inArray, sql, type SQL } from 'drizzle-orm';
import type { Db } from '../../../db/index.js';
import type { Tx } from '../../../platform/events/publish.js';
import { isCovered } from '../domain/coverage.js';
import { parkHubAgents } from '../infrastructure/postgres/schema/agents.js';
import { parkHubs, type ParkHub } from '../infrastructure/postgres/schema/hubs.js';
import type { CoverageCache } from '../infrastructure/redis/coverage-cache.js';

type Reader = Pick<Tx, 'select'>;

/**
 * An ACTIVE assignment at this hub carrying `flag`.
 *
 * A correlated EXISTS rather than a join: a hub with twelve agents must not produce twelve rows, and
 * the two flags are asked about separately because §7.8 wants one of each and not one agent with
 * both (see `isCovered`).
 */
const hasAgentWith = (flag: 'canReceive' | 'canRelease') =>
  sql<boolean>`EXISTS (SELECT 1 FROM ${parkHubAgents} WHERE ${parkHubAgents.hubId} = ${parkHubs.id}
         AND ${parkHubAgents.status} = 'ACTIVE' AND ${parkHubAgents[flag]} = true)`;

/**
 * The same question about one hub, as a row rather than a predicate.
 *
 * `hasAgentWith` is an EXISTS inside a WHERE, which is the right shape for "all the hubs covering
 * these cities" and the wrong shape for reading a flag out: the same expression in a SELECT
 * projection came back falsy, and the first test to look at it caught that. So the single-hub path
 * asks with an ordinary query and hands the two answers to the pure `isCovered`, and the test
 * `both paths agree` keeps this and the EXISTS above in step — which is the only thing that can.
 */
async function agentExists(tx: Reader, hubId: string, flag: 'canReceive' | 'canRelease'): Promise<boolean> {
  const [row] = await tx
    .select({ id: parkHubAgents.id })
    .from(parkHubAgents)
    .where(
      and(eq(parkHubAgents.hubId, hubId), eq(parkHubAgents.status, 'ACTIVE'), eq(parkHubAgents[flag], true)),
    )
    .limit(1);
  return row !== undefined;
}

/**
 * §7.8 as a WHERE clause, narrowed by whatever the caller adds.
 *
 * One expression, three readers (the city set, the hub list, the city list), so a change to what
 * "covers" means cannot land in one of them and not the others.
 */
const covering = (extra?: SQL) =>
  and(
    eq(parkHubs.status, 'ACTIVE'),
    eq(parkHubs.operatingState, 'OPEN'),
    hasAgentWith('canReceive'),
    hasAgentWith('canRelease'),
    extra,
  );

const countOf = async (db: Db, where: SQL | undefined, column?: SQL): Promise<number> => {
  const [row] = await db
    .select({ n: column ?? sql<string>`count(*)` })
    .from(parkHubs)
    .where(where);
  return Number(row?.n ?? 0);
};

/** The hubs of these cities that cover them, with nothing cached. The one source of the truth. */
async function coveringHubs(tx: Reader, cityIds: readonly string[]): Promise<ParkHub[]> {
  if (cityIds.length === 0) return [];
  return tx
    .select()
    .from(parkHubs)
    .where(covering(inArray(parkHubs.cityId, [...cityIds])))
    .orderBy(parkHubs.code);
}

/**
 * Which of these cities Park serves, straight from the database.
 *
 * Used by parcel creation and by the cache's own refill. A city with no row in the result is not
 * serviceable, which is the answer the ship step shows with its reason (§7.8).
 */
export async function serviceableCityIdsFresh(tx: Reader, cityIds: readonly string[]): Promise<Set<string>> {
  const hubs = await coveringHubs(tx, cityIds);
  return new Set(hubs.map((hub) => hub.cityId));
}

export interface CoverageDeps {
  db: Db;
  cache: CoverageCache;
}

/**
 * The ship step's question, cached. Cities already in the cache are answered from it; the rest are
 * queried once and written back, both the yeses and the noes.
 */
export async function serviceableCityIds(
  deps: CoverageDeps,
  tx: Reader,
  cityIds: readonly string[],
): Promise<Set<string>> {
  const unique = [...new Set(cityIds)];
  if (unique.length === 0) return new Set();

  const cached = await deps.cache.read(unique);
  const missing = unique.filter((cityId) => !cached.has(cityId));
  const fresh = missing.length > 0 ? await serviceableCityIdsFresh(tx, missing) : new Set<string>();
  if (missing.length > 0) {
    await deps.cache.write(new Map(missing.map((cityId) => [cityId, fresh.has(cityId)])));
  }

  const serviceable = new Set<string>();
  for (const cityId of unique) {
    const answer = cached.get(cityId) ?? fresh.has(cityId);
    if (answer) serviceable.add(cityId);
  }
  return serviceable;
}

/** Forget a hub's city: its own state, or one of its assignments, has changed. */
export async function invalidateCity(deps: CoverageDeps, cityId: string): Promise<void> {
  await deps.cache.forget([cityId]);
}

/**
 * Forget the city of a hub whose assignments changed.
 *
 * The agent paths (T-091's staff invites and removals) know the hub, not the city, so the lookup is
 * here rather than being carried through every caller.
 */
export async function invalidateHub(deps: CoverageDeps, hubId: string): Promise<void> {
  const [hub] = await deps.db
    .select({ cityId: parkHubs.cityId })
    .from(parkHubs)
    .where(eq(parkHubs.id, hubId))
    .limit(1);
  if (hub) await deps.cache.forget([hub.cityId]);
}

export interface CoverageHubView {
  id: string;
  code: string;
  name: string;
  branch: string;
  cityId: string;
  addressLine: string;
  landmark: string | null;
  operatingHours: string | null;
}

const hubView = (hub: ParkHub): CoverageHubView => ({
  id: hub.id,
  code: hub.code,
  name: hub.name,
  branch: hub.branch,
  cityId: hub.cityId,
  addressLine: hub.addressLine,
  landmark: hub.landmark,
  operatingHours: hub.operatingHours,
});

/**
 * The hubs a seller may choose in one city (the ship step's second question), paginated.
 *
 * Never cached: it is a list, not a flag, and the seller is choosing the terminal they will carry a
 * parcel to. No money and no agent names — the parties learn the address and the hours, nothing
 * about the people (C23, and the parked question about naming anyone at a hub).
 */
export async function hubsServingCity(
  deps: CoverageDeps,
  cityId: string,
  page: { limit: number; offset: number },
): Promise<{ items: CoverageHubView[]; total: number }> {
  // LIMIT/OFFSET in the query, not a slice of every hub in the city: the page is what crosses the
  // wire and what the database should be asked for, however small a city's list is today.
  const where = covering(eq(parkHubs.cityId, cityId));
  const [hubs, total] = await Promise.all([
    deps.db.select().from(parkHubs).where(where).orderBy(parkHubs.code).limit(page.limit).offset(page.offset),
    countOf(deps.db, where),
  ]);
  return { items: hubs.map(hubView), total };
}

/**
 * Every city Park serves, paginated, for `GET /park/coverage`.
 *
 * One row per city with the number of hubs behind it; the city's own name is the caller's to resolve
 * through geo (the ports do it for the HTTP layer), because park stores a `city_id` and never a name.
 */
export async function serviceableCities(
  deps: CoverageDeps,
  page: { limit: number; offset: number },
): Promise<{ items: { cityId: string; hubCount: number }[]; total: number }> {
  const where = covering();
  const [rows, total] = await Promise.all([
    deps.db
      .select({ cityId: parkHubs.cityId, hubCount: sql<string>`count(*)` })
      .from(parkHubs)
      .where(where)
      .groupBy(parkHubs.cityId)
      .orderBy(parkHubs.cityId)
      .limit(page.limit)
      .offset(page.offset),
    // The groups, not the hubs: a city with four hubs is one row of this list.
    countOf(deps.db, where, sql<string>`count(DISTINCT ${parkHubs.cityId})`),
  ]);
  return {
    items: rows.map((row) => ({ cityId: row.cityId, hubCount: Number(row.hubCount) })),
    total,
  };
}

/**
 * One hub, as the parcel creation needs to judge it: does it exist, is it in the city it must be in,
 * and does it cover that city right now?
 *
 * Read with no cache and inside the caller's transaction, for the reason at the top of the file.
 */
export async function hubForParcel(
  tx: Reader,
  hubId: string,
): Promise<{ hub: ParkHub; covered: boolean } | undefined> {
  const [hub] = await tx.select().from(parkHubs).where(eq(parkHubs.id, hubId)).limit(1);
  if (!hub) return undefined;
  const [hasReceivingAgent, hasReleasingAgent] = await Promise.all([
    agentExists(tx, hubId, 'canReceive'),
    agentExists(tx, hubId, 'canRelease'),
  ]);
  const row = { hub, hasReceivingAgent, hasReleasingAgent };
  return {
    hub: row.hub,
    covered: isCovered({
      status: row.hub.status,
      operatingState: row.hub.operatingState,
      hasReceivingAgent: row.hasReceivingAgent,
      hasReleasingAgent: row.hasReleasingAgent,
    }),
  };
}
