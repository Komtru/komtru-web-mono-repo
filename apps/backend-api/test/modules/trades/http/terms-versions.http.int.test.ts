/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call -- supertest bodies are untyped in assertions */
// `GET /trades/:id/terms/versions` (O2) through the platform's real route mounting, against a real database
// and the real rate-limit gate. Skipped unless KOMTRU_INFRA_TESTS=1.
//
// The scope test is the reason this file exists rather than only the service's own. `mount.ts` compares
// `principal.scope` to `route.scope` with strict equality, so a route whose scope is declared but never
// asserted is one edit away from handing a party's superseded amounts to anybody holding a trade uuid, with
// the suite still green. That near-miss has happened in this repo once already. Both doors are pinned here:
// the session's scope, and being a party to the trade.
import { randomUUID } from 'node:crypto';
import type { Redis } from 'ioredis';
import express from 'express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { tradeTermsVersionsResponseSchema } from '@komtru/shared-types';
import { tradeRoutes } from '../../../../src/modules/trades/http/trade.routes.js';
import {
  postgresCounterpartyDisplays,
  type TradeDeps,
} from '../../../../src/modules/trades/services/ports.js';
import { errorHandler, notFound } from '../../../../src/platform/errors.js';
import { mountRoutes } from '../../../../src/platform/http/mount.js';
import { createRateLimitGate } from '../../../../src/platform/http/rateLimit.js';
import { actorFor, type Principal } from '../../../../src/platform/http/principal.js';
import { ANONYMOUS_ACTOR, testPrincipal } from '../../../support/actors.js';
import { infraEnabled } from '../../../support/db-urls.js';
import { useTestDatabase } from '../../../support/db.js';
import { createTestRedis, redisReady, testLogger } from '../../identity/support.js';
import { person } from '../services/fulfilment-support.js';
import { driveTo, insertTermsVersion, insertTrade } from '../support.js';

describe.runIf(infraEnabled)('the terms versions read (O2)', () => {
  const t = useTestDatabase();
  let redis: Redis;
  beforeAll(async () => {
    redis = createTestRedis();
    await redisReady(redis);
  });
  afterAll(async () => {
    await redis.quit();
  });

  const deps = (): TradeDeps =>
    ({
      db: t.db(),
      displays: postgresCounterpartyDisplays(() => Promise.resolve(new Map<string, string | null>())),
    }) as unknown as TradeDeps;

  const appFor = (userId: string, overrides: Partial<Principal> = {}) => {
    const app = express();
    app.use(express.json());
    const router = express.Router();
    mountRoutes(tradeRoutes(deps), {
      logger: testLogger,
      resolveActor: () => Promise.resolve(actorFor(testPrincipal(userId, overrides))),
      rateLimit: createRateLimitGate({ redis, logger: testLogger, keyPrefix: `ver-${randomUUID()}` }),
      idempotency: (_input, run) => run(),
    })(router);
    app.use('/v1', router);
    app.use(notFound);
    app.use(errorHandler(testLogger, () => undefined));
    return request(app);
  };

  const versions = (userId: string, tradeId: string, overrides: Partial<Principal> = {}) =>
    appFor(userId, overrides).get(`/v1/trades/${tradeId}/terms/versions`);

  /** A sent proposal the buyer countered: two versions, one of each side's, the second current. */
  const countered = async () => {
    const buyer = await person(t);
    const seller = await person(t);
    const tradeId = await insertTrade(t.owner(), { buyer, seller, role: 'SELLER' });
    await driveTo(t.owner(), tradeId, 'AWAITING_ACCEPTANCE');
    const first = await insertTermsVersion(t.owner(), tradeId, seller, {
      version_number: 1,
      proposed_by_role: 'SELLER',
      item_amount_minor: '45000000',
      superseded_at: new Date().toISOString(),
    });
    const second = await insertTermsVersion(t.owner(), tradeId, buyer, {
      version_number: 2,
      proposed_by_role: 'BUYER',
      item_amount_minor: '46000000',
    });
    await t
      .owner()
      .query(`UPDATE trade.trades SET current_terms_version_id = $2 WHERE id = $1`, [tradeId, second]);
    return { tradeId, buyer, seller, first, second };
  };

  it('gives a party every version in the shared contract, newest first', async () => {
    const f = await countered();
    const answer = await versions(f.seller, f.tradeId);
    expect(answer.status).toBe(200);
    const parsed = tradeTermsVersionsResponseSchema.safeParse(answer.body);
    expect(parsed.error?.issues ?? []).toEqual([]);
    expect(answer.body.items.map((v: { versionNumber: number }) => v.versionNumber)).toEqual([2, 1]);
    expect(answer.body.items.map((v: { itemAmountMinor: string }) => v.itemAmountMinor)).toEqual([
      '46000000',
      '45000000',
    ]);
    // The seller wrote version 1 and the buyer version 2: "Your proposal" is the reader's own, per reader.
    expect(answer.body.items.map((v: { proposedByYou: boolean }) => v.proposedByYou)).toEqual([false, true]);
    expect(
      (await versions(f.buyer, f.tradeId)).body.items.map((v: { proposedByYou: boolean }) => v.proposedByYou),
    ).toEqual([true, false]);
  });

  /**
   * THE SCOPE DOOR. A STAFF session is a valid, signed-in principal; it is simply not the scope this route
   * declares, and `mount.ts` answers 403 rather than widening. If someone edits `scope: 'CONSUMER'` to
   * anything else, this fails.
   */
  it('refuses a session of any other scope with 403, not a widened read', async () => {
    const f = await countered();
    const asStaff = await versions(f.seller, f.tradeId, { scope: 'STAFF' });
    expect(asStaff.status).toBe(403);
    expect(asStaff.body.code).toBe('FORBIDDEN');
    // Same person, same trade, consumer session: the only difference is the scope.
    expect((await versions(f.seller, f.tradeId)).status).toBe(200);
  });

  it('answers a stranger exactly as it answers a trade that does not exist', async () => {
    const f = await countered();
    const stranger = await person(t);
    const notYours = await versions(stranger, f.tradeId);
    const missing = await versions(stranger, randomUUID());
    expect(notYours.status).toBe(404);
    expect({ ...notYours.body, instance: undefined, requestId: undefined }).toEqual({
      ...missing.body,
      instance: undefined,
      requestId: undefined,
    });
  });

  it('is not open to a signed-out caller', async () => {
    const f = await countered();
    const app = express();
    const router = express.Router();
    mountRoutes(tradeRoutes(deps), {
      logger: testLogger,
      resolveActor: () => Promise.resolve(ANONYMOUS_ACTOR),
      rateLimit: createRateLimitGate({ redis, logger: testLogger, keyPrefix: `anon-${randomUUID()}` }),
      idempotency: (_input, run) => run(),
    })(router);
    app.use('/v1', router);
    app.use(notFound);
    app.use(errorHandler(testLogger, () => undefined));
    const answer = await request(app).get(`/v1/trades/${f.tradeId}/terms/versions`);
    expect(answer.status).toBe(401);
  });

  it('pages newest first and refuses a cursor from another trade', async () => {
    const f = await countered();
    const first = await versions(f.buyer, f.tradeId).query({ limit: 1 });
    expect(first.body.items.map((v: { versionNumber: number }) => v.versionNumber)).toEqual([2]);
    expect(first.body.nextCursor).not.toBeNull();
    const next = await versions(f.buyer, f.tradeId).query({ limit: 1, cursor: first.body.nextCursor });
    expect(next.body.items.map((v: { versionNumber: number }) => v.versionNumber)).toEqual([1]);

    const other = await countered();
    const wrongTrade = await versions(other.buyer, other.tradeId).query({
      limit: 1,
      cursor: first.body.nextCursor,
    });
    expect(wrongTrade.status).toBe(422);
  });
});
