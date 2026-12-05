// The package routes over real HTTP (T-087): the scope the platform enforces, and the company
// isolation this module enforces, on **every** route the ticket adds rather than a sample of them.
//
// The service-level proof is in packages.int.test.ts. This file exists because the thing that
// actually stops a courier reading another company's parcel is the composition of three layers —
// the route's scope, the principal's re-resolved membership, and the WHERE in the query — and only
// a request through the real mount exercises all three.
//
// Skipped unless KOMTRU_INFRA_TESTS=1.
import { randomUUID } from 'node:crypto';
import type { Express } from 'express';
import type { Redis } from 'ioredis';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createDb, type Db } from '../../../src/db/index.js';
import { requestPackage } from '../../../src/modules/logistics/services/package.service.js';
import { infraEnabled } from '../../support/db-urls.js';
import { useTestDatabase } from '../../support/db.js';
import { createTestRedis, redisReady } from '../identity/support.js';
import {
  bodyOf,
  seedCatalogue,
  seedMember,
  staffSession,
  type Problem,
} from '../identity/http/staff.support.js';
import { tradeAt } from '../trades/services/fulfilment-support.js';
import {
  buildLogisticsApp,
  consumerSession,
  insertCompany,
  insertMember,
  logisticsSession,
} from './support.js';

interface PackageBody {
  id: string;
  status: string;
  companyId: string;
}

describe.runIf(infraEnabled)('the package routes (T-087)', () => {
  const t = useTestDatabase();
  let redis: Redis;
  let app: Express;

  beforeEach(async () => {
    redis ??= createTestRedis();
    await redisReady(redis);
    await seedCatalogue(t);
    app = buildLogisticsApp(t, redis).app;
  });
  afterAll(() => {
    redis?.disconnect();
  });

  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
  const db = (): Db => createDb(t.app());

  /** A company, a signed-in POC of it, and one REQUESTED package of that company's. */
  async function company(name: string) {
    const companyId = await insertCompany(t, name);
    const poc = await seedMember(t, app);
    await insertMember(t, { companyId, userId: poc.userId, role: 'OPERATOR' });
    const token = await logisticsSession(app, poc.email);
    const trade = await tradeAt(t, 'FUNDED');
    const created = await db().transaction((tx) =>
      requestPackage(tx, { tradeId: trade.tradeId, companyId, requestedByUserId: trade.seller }),
    );
    return { companyId, poc, token, trade, packageId: created.packageId };
  }

  /** Every route the ticket adds that names a package, as (method, path) pairs. */
  const routesFor = (id: string) =>
    [
      ['get', `/v1/logistics/packages/${id}`, undefined],
      ['post', `/v1/logistics/packages/${id}/accept`, {}],
      ['post', `/v1/logistics/packages/${id}/reject`, { reason: 'Not ours' }],
      ['post', `/v1/logistics/packages/${id}/advance`, { to: 'PICKED_UP' }],
      ['post', `/v1/logistics/packages/${id}/deliver`, {}],
      // F-066's reveal (owner decision, 2026-12-05). It is in this list and not beside it: the
      // route that answers a phone number is the last one that may be allowed to tell a company
      // whether another company's package exists.
      ['post', `/v1/logistics/packages/${id}/contact`, { step: 'PICKUP' }],
    ] as const;

  const send = (method: 'get' | 'post', path: string, body: unknown, token?: string) => {
    const call =
      method === 'get'
        ? request(app).get(path)
        : request(app)
            .post(path)
            .send(body ?? {});
    return token === undefined ? call : call.set(bearer(token));
  };

  it('refuses a consumer and an anonymous caller every package route with 401 or 403, never data', async () => {
    const mine = await company('Swift Couriers');
    const buyer = await seedMember(t, app);
    const consumer = await consumerSession(app, buyer.email);

    for (const [method, path, body] of [
      ...routesFor(mine.packageId),
      ['get', '/v1/logistics/packages', undefined] as const,
    ]) {
      // Scope is strict equality (platform/http/mount.ts): a CONSUMER cannot reach a LOGISTICS
      // route, and the answer is 403 rather than a widening.
      const asConsumer = await send(method, path, body, consumer);
      expect(asConsumer.status, `${method} ${path} as consumer`).toBe(403);
      const anonymous = await send(method, path, body);
      expect(anonymous.status, `${method} ${path} anonymous`).toBe(401);
    }
  });

  it('refuses a staff caller the portal routes, and a logistics caller the staff ones', async () => {
    const mine = await company('Swift Couriers');
    // OPERATIONS_ADMIN is one of the three roles m2 §5a grants `logistics.manage`.
    const staffMember = await seedMember(t, app, { roles: ['OPERATIONS_ADMIN'], mfa: true });
    const staffToken = await staffSession(app, staffMember);

    const asStaff = await request(app)
      .get(`/v1/logistics/packages/${mine.packageId}`)
      .set(bearer(staffToken));
    expect(asStaff.status).toBe(403);

    // ...and the staff view really does work for staff, so the 403 above is about scope, not a
    // missing route.
    const staffRead = await request(app)
      .get(`/v1/admin/logistics/packages/${mine.packageId}`)
      .set(bearer(staffToken));
    expect(staffRead.status).toBe(200);
    expect(bodyOf<PackageBody>(staffRead).id).toBe(mine.packageId);

    const asPoc = await request(app).get('/v1/admin/logistics/packages').set(bearer(mine.token));
    expect(asPoc.status).toBe(403);
  });

  it("answers 404 on every route for another company's package, exactly as for one that does not exist", async () => {
    const mine = await company('Swift Couriers');
    const theirs = await company('Kwik Delivery');
    const invented = randomUUID();

    for (const [method, path, body] of routesFor(theirs.packageId)) {
      const response = await send(method, path, body, mine.token);
      expect(response.status, `${method} ${path}`).toBe(404);
      expect(bodyOf<Problem>(response).code).toBe('NOT_FOUND');
    }
    // The same answer for an id that exists nowhere: the endpoint is not an existence oracle.
    for (const [method, path, body] of routesFor(invented)) {
      expect((await send(method, path, body, mine.token)).status, `${method} ${path}`).toBe(404);
    }

    // And nothing happened to it.
    const unchanged = await request(app)
      .get(`/v1/logistics/packages/${theirs.packageId}`)
      .set(bearer(theirs.token));
    expect(bodyOf<PackageBody>(unchanged).status).toBe('REQUESTED');
  });

  it('never lets a query or a body name a company: the list is the caller’s own, always', async () => {
    const mine = await company('Swift Couriers');
    const theirs = await company('Kwik Delivery');

    const spoofed = await request(app)
      .get(`/v1/logistics/packages?companyId=${theirs.companyId}`)
      .set(bearer(mine.token));
    expect(spoofed.status).toBe(200);
    expect(bodyOf<{ items: PackageBody[] }>(spoofed).items.map((item) => item.companyId)).toEqual([
      mine.companyId,
    ]);

    // A strict body refuses the field outright rather than ignoring it.
    const inBody = await request(app)
      .post(`/v1/logistics/packages/${mine.packageId}/reject`)
      .set(bearer(mine.token))
      .send({ reason: 'No', companyId: theirs.companyId });
    expect(inBody.status).toBe(422);
  });

  it('walks the pipeline over HTTP, and refuses the skip with a 409', async () => {
    const mine = await company('Swift Couriers');
    const as = (path: string, body: object = {}) =>
      request(app)
        .post(`/v1/logistics/packages/${mine.packageId}/${path}`)
        .set(bearer(mine.token))
        .send(body);

    const skipped = await as('advance', { to: 'SHIPPED', trackingNumber: 'SWD-1' });
    expect(skipped.status).toBe(409);
    expect(bodyOf<Problem>(skipped).code).toBe('INVALID_TRANSITION');

    expect((await as('accept')).status).toBe(200);
    expect((await as('advance', { to: 'PICKED_UP' })).status).toBe(200);
    expect((await as('advance', { to: 'PACKAGED' })).status).toBe(200);

    const noTracking = await as('advance', { to: 'SHIPPED' });
    expect(noTracking.status).toBe(422);
    expect(bodyOf<Problem>(noTracking).code).toBe('VALIDATION_FAILED');

    expect((await as('advance', { to: 'SHIPPED', trackingNumber: 'SWD-1' })).status).toBe(200);
    const delivered = await as('deliver');
    expect(delivered.status).toBe(200);
    expect(bodyOf<PackageBody>(delivered).status).toBe('DELIVERED');
  });

  it("lets a disabled company's POC read but not move a package (owner ruling, 2026-11-28)", async () => {
    const mine = await company('Swift Couriers');
    await t
      .owner()
      .query(`UPDATE logistics.logistics_companies SET status = 'DISABLED' WHERE id = $1`, [mine.companyId]);

    const read = await request(app).get(`/v1/logistics/packages/${mine.packageId}`).set(bearer(mine.token));
    expect(read.status).toBe(200);

    const moved = await request(app)
      .post(`/v1/logistics/packages/${mine.packageId}/accept`)
      .set(bearer(mine.token))
      .send({});
    expect(moved.status).toBe(403);
    expect(bodyOf<Problem>(moved).code).toBe('COMPANY_DISABLED');
  });

  it("lets an OPERATOR run the pipeline: it is the operator's job (m2 §1)", async () => {
    const mine = await company('Swift Couriers');
    const accepted = await request(app)
      .post(`/v1/logistics/packages/${mine.packageId}/accept`)
      .set(bearer(mine.token))
      .send({});
    expect(accepted.status).toBe(200);
    expect(bodyOf<PackageBody>(accepted).status).toBe('ACCEPTED');
  });

  it('replays a repeated write under the same idempotency key rather than refusing it', async () => {
    const mine = await company('Swift Couriers');
    const key = `pkg-${randomUUID()}`;
    const accept = () =>
      request(app)
        .post(`/v1/logistics/packages/${mine.packageId}/accept`)
        .set(bearer(mine.token))
        .set('Idempotency-Key', key)
        .send({});

    const first = await accept();
    const second = await accept();
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(bodyOf<PackageBody>(second).status).toBe('ACCEPTED');

    // A brand-new key for the same intent is answered by the service, not the gate, and is still
    // not a 409 — "every action idempotent" has to hold for a person who taps twice, not only for
    // a client that retries with the key it already minted.
    const freshKey = await request(app)
      .post(`/v1/logistics/packages/${mine.packageId}/accept`)
      .set(bearer(mine.token))
      .set('Idempotency-Key', `pkg-${randomUUID()}`)
      .send({});
    expect(freshKey.status).toBe(200);
    expect(bodyOf<PackageBody>(freshKey).status).toBe('ACCEPTED');
  });
});
