// The Redis cache behind `GET /park/coverage` and the ship step's two city questions (T-093,
// design §7.8).
//
// A cache and not a budget, so the failure policy is the opposite of `pin-budget.ts`: if Redis
// cannot answer, the service asks Postgres and carries on. Coverage is a read; refusing the ship
// step because a cache is down would take Park off the menu for every seller on the platform, and
// the database answer is always available and always correct. A PIN budget fails closed because
// failing open is a brute-force window; a coverage cache has no such secret to protect.
import type { Redis } from 'ioredis';
import {
  COVERAGE_KEY_PREFIX,
  COVERAGE_TTL_SECONDS,
  coverageKey,
  decodeCoverage,
  encodeCoverage,
} from '../../domain/coverage.js';
import type { Logger } from '../../../../platform/logger.js';

export interface CoverageCache {
  /** Cached answers only. A city that is absent is simply not in the map. */
  read(cityIds: readonly string[]): Promise<Map<string, boolean>>;
  write(answers: ReadonlyMap<string, boolean>): Promise<void>;
  /** Forget these cities: a hub or an assignment at one of them changed. */
  forget(cityIds: readonly string[]): Promise<void>;
}

/** For unit tests and any process without Redis: every read is a miss, every write a no-op. */
export const NO_COVERAGE_CACHE: CoverageCache = {
  read: () => Promise.resolve(new Map()),
  write: () => Promise.resolve(),
  forget: () => Promise.resolve(),
};

export interface CoverageCacheOptions {
  redis: Redis;
  logger: Logger;
  /** Namespaces the keys, so one test run does not read what the last one left behind. */
  keyPrefix?: string;
  ttlSeconds?: number;
}

export function createCoverageCache({
  redis,
  logger,
  keyPrefix = COVERAGE_KEY_PREFIX,
  ttlSeconds = COVERAGE_TTL_SECONDS,
}: CoverageCacheOptions): CoverageCache {
  const key = (cityId: string): string => coverageKey(keyPrefix, cityId);

  return {
    async read(cityIds) {
      const answers = new Map<string, boolean>();
      if (cityIds.length === 0) return answers;
      try {
        const values = await redis.mget(cityIds.map(key));
        cityIds.forEach((cityId, index) => {
          const decoded = decodeCoverage(values[index] ?? null);
          if (decoded !== undefined) answers.set(cityId, decoded);
        });
      } catch (error) {
        logger.warn({ err: error }, 'park: coverage cache unreadable, falling back to the database');
      }
      return answers;
    },

    async write(answers) {
      if (answers.size === 0) return;
      try {
        const pipeline = redis.pipeline();
        for (const [cityId, covered] of answers) {
          pipeline.set(key(cityId), encodeCoverage(covered), 'EX', ttlSeconds);
        }
        await pipeline.exec();
      } catch (error) {
        logger.warn({ err: error }, 'park: coverage cache unwritable');
      }
    },

    async forget(cityIds) {
      if (cityIds.length === 0) return;
      try {
        await redis.del(...cityIds.map(key));
      } catch (error) {
        // A stale entry expires on its own within the TTL, and the parcel creation re-checks against
        // the database regardless, so this is worth a line in the log and nothing more.
        logger.warn({ err: error }, 'park: coverage cache could not be invalidated');
      }
    },
  };
}
