// What a courier is actually told, through the real tables and the real mount (owner decision,
// 2026-12-05).
//
// The pure rule is pinned in disclosure.test.ts. This file pins the two levels a client can reach:
// the service's projection against real trade terms, and the route's answer through the mount —
// which also runs the response schema, so a phone number that reached the projection would be a
// 500 rather than a leak.
//
// The property the whole file is written around: **no package read, at any stage, by any caller,
// ever carries a phone number.** It is asserted against the serialised body rather than against a
// named field, because a leak that mattered would be the field nobody thought to name.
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
  type Page,
  type Problem,
} from '../identity/http/staff.support.js';
import { person, standard } from '../trades/services/fulfilment-support.js';
import { driveTo, insertTermsVersion, insertTrade } from '../trades/support.js';
import { buildLogisticsApp, insertCompany, insertMember, logisticsSession } from './support.js';

const LAGOS = { id: '0199c000-0000-4000-8000-00000000a001', code: 'LA', name: 'Lagos' };
const PLATEAU = { id: '0199c000-0000-4000-8000-00000000a002', code: 'PL', name: 'Plateau' };
const IKEJA = { id: '0199c000-0000-4000-8000-00000000b001', stateId: LAGOS.id, name: 'Ikeja' };
const JOS = { id: '0199c000-0000-4000-8000-00000000b002', stateId: PLATEAU.id, name: 'Jos' };

const SELLER_PHONE = '+2348031112222';
const BUYER_PHONE = '+2348033334444';

const SHIPS_FROM = {
  street: '12 Allen Avenue',
  landmark: 'Beside the bank',
  recipient: 'Chidi Okeke',
  phone: SELLER_PHONE,
  state_id: LAGOS.id,
  city_id: IKEJA.id,
  label: 'Shop',
  source_address_id: randomUUID(),
};

const DELIVERY = {
  street: '5 Rukuba Road',
  landmark: 'Near the market',
  recipient: 'Ada Nwosu',
  phone: BUYER_PHONE,
  state_id: PLATEAU.id,
  city_id: JOS.id,
  label: 'Home',
  source_address_id: randomUUID(),
};

const ITEM_SPEC = {
  brand: 'Apple',
  model: 'iPhone 15',
  size: 'Medium',
  serial_imei: '356938035643809',
  condition: 'Used — good',
};

interface Place {
  city: string | null;
  state: string | null;
  streetLine: string | null;
  landmark: string | null;
  firstName: string | null;
}

interface PackageBody {
  id: string;
  status: string;
  disclosure: 'BOARD' | 'WORKING';
  pickup: Place;
  delivery: Place;
  item: { size: string | null; description: string | null };
}

interface ContactBody {
  step: 'PICKUP' | 'DELIVERY';
  firstName: string | null;
  phone: string | null;
}

describe.runIf(infraEnabled)('what a package discloses to a courier (owner decision, 2026-12-05)', () => {
  const t = useTestDatabase();
  let redis: Redis;
  let app: Express;

  beforeEach(async () => {
    redis ??= createTestRedis();
    await redisReady(redis);
    await seedCatalogue(t);
    app = buildLogisticsApp(t, redis).app;
    await seedGeo();
  });
  afterAll(() => {
    redis?.disconnect();
  });

  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
  const db = (): Db => createDb(t.app());

  async function seedGeo(): Promise<void> {
    for (const state of [LAGOS, PLATEAU]) {
      await t.owner().query(
        `INSERT INTO geo.states (id, code, name, normalised_name)
             VALUES ($1, $2, $3, lower($3)) ON CONFLICT (id) DO NOTHING`,
        [state.id, state.code, state.name],
      );
    }
    for (const city of [IKEJA, JOS]) {
      await t.owner().query(
        `INSERT INTO geo.cities (id, state_id, name, normalised_name)
           VALUES ($1, $2, $3, lower($3)) ON CONFLICT (id) DO NOTHING`,
        [city.id, city.stateId, city.name],
      );
    }
  }

  /**
   * A company, a signed-in POC, and a REQUESTED package of a funded trade with real addresses and
   * a real item spec on its accepted terms.
   *
   * Built rather than taken from `tradeAt`, because a terms version is immutable in Postgres (a
   * trigger refuses the UPDATE) — the addresses have to be right from the insert.
   */
  async function workingPackage(overrides: { shipsFrom?: object } = {}) {
    const companyId = await insertCompany(t, 'Swift Couriers');
    const poc = await seedMember(t, app);
    await insertMember(t, { companyId, userId: poc.userId, role: 'OPERATOR' });
    const token = await logisticsSession(app, poc.email);

    const buyer = await person(t);
    const seller = await person(t);
    const tradeId = await insertTrade(
      t.owner(),
      { buyer, seller, role: 'SELLER' },
      { category_id: standard.categoryId, trade_standard_version: standard.versionNumber },
    );
    await insertTermsVersion(t.owner(), tradeId, seller, {
      proposed_by_role: 'SELLER',
      item_spec: JSON.stringify(ITEM_SPEC),
      ships_from_address: JSON.stringify(overrides.shipsFrom ?? SHIPS_FROM),
      delivery_address: JSON.stringify(DELIVERY),
    });
    await driveTo(t.owner(), tradeId, 'FUNDED');
    await t.owner().query(`UPDATE trade.trades SET funded_at = now() WHERE id = $1`, [tradeId]);

    const created = await db().transaction((tx) =>
      requestPackage(tx, { tradeId, companyId, requestedByUserId: seller }),
    );
    return { companyId, poc, token, trade: { tradeId, buyer, seller }, packageId: created.packageId };
  }

  const detail = (id: string, token: string) =>
    request(app).get(`/v1/logistics/packages/${id}`).set(bearer(token));
  const board = (token: string) => request(app).get('/v1/logistics/packages').set(bearer(token));
  const act = (id: string, path: string, token: string, body: object = {}) =>
    request(app).post(`/v1/logistics/packages/${id}/${path}`).set(bearer(token)).send(body);
  const reveal = (id: string, token: string, step: string) =>
    request(app).post(`/v1/logistics/packages/${id}/contact`).set(bearer(token)).send({ step });

  describe('before the accept: the board', () => {
    it('shows the city at each end and the item size, and nothing that names anybody', async () => {
      const mine = await workingPackage();

      const read = await detail(mine.packageId, mine.token);
      expect(read.status).toBe(200);
      const item = bodyOf<PackageBody>(read);
      expect(item.disclosure).toBe('BOARD');
      expect(item.pickup).toEqual({
        city: 'Ikeja',
        state: 'Lagos',
        streetLine: null,
        landmark: null,
        firstName: null,
      });
      expect(item.delivery).toEqual({
        city: 'Jos',
        state: 'Plateau',
        streetLine: null,
        landmark: null,
        firstName: null,
      });
      expect(item.item).toEqual({ size: 'Medium', description: null });
    });

    it('shows the list the same thing it shows the detail', async () => {
      const mine = await workingPackage();
      const list = await board(mine.token);
      const [row] = bodyOf<Page<PackageBody>>(list).items;
      expect(row?.disclosure).toBe('BOARD');
      expect(row?.pickup.city).toBe('Ikeja');
      expect(row?.pickup.streetLine).toBeNull();
      expect(row?.item.description).toBeNull();
    });

    it('refuses both numbers with a 409 while the job has not been taken on', async () => {
      const mine = await workingPackage();
      for (const step of ['PICKUP', 'DELIVERY']) {
        const refused = await reveal(mine.packageId, mine.token, step);
        expect(refused.status, step).toBe(409);
        expect(bodyOf<Problem>(refused).code, step).toBe('CONTACT_NOT_AVAILABLE');
        expect(JSON.stringify(refused.body), step).not.toContain('8031112222');
      }
    });
  });

  describe('on the accept: the working set', () => {
    it('shows both addresses, a short item description and each party’s first name', async () => {
      const mine = await workingPackage();
      const accepted = await act(mine.packageId, 'accept', mine.token);
      expect(accepted.status).toBe(200);
      const item = bodyOf<PackageBody>(accepted);

      expect(item.disclosure).toBe('WORKING');
      expect(item.pickup).toEqual({
        city: 'Ikeja',
        state: 'Lagos',
        streetLine: '12 Allen Avenue',
        landmark: 'Beside the bank',
        firstName: 'Chidi',
      });
      expect(item.delivery).toEqual({
        city: 'Jos',
        state: 'Plateau',
        streetLine: '5 Rukuba Road',
        landmark: 'Near the market',
        firstName: 'Ada',
      });
      expect(item.item).toEqual({ size: 'Medium', description: 'Apple iPhone 15' });
    });

    it('still shows no surname and no serial number', async () => {
      const mine = await workingPackage();
      const accepted = await act(mine.packageId, 'accept', mine.token);
      const body = JSON.stringify(accepted.body);
      expect(body).not.toContain('Okeke');
      expect(body).not.toContain('Nwosu');
      expect(body).not.toContain('356938035643809');
    });

    it('closes again when the company declines the job', async () => {
      const mine = await workingPackage();
      const rejected = await act(mine.packageId, 'reject', mine.token, { reason: 'Outside our coverage' });
      expect(rejected.status).toBe(200);
      const item = bodyOf<PackageBody>(rejected);
      expect(item.disclosure).toBe('BOARD');
      expect(item.pickup.streetLine).toBeNull();
      expect(item.delivery.firstName).toBeNull();
    });
  });

  describe('a phone number', () => {
    it('is on no package read, at any stage, for a courier or for staff', async () => {
      const mine = await workingPackage();
      const staff = await seedMember(t, app, { roles: ['OPERATIONS_ADMIN'], mfa: true });
      const staffToken = await staffSession(app, staff);

      const carriesNoNumber = async (label: string) => {
        for (const response of [
          await detail(mine.packageId, mine.token),
          await board(mine.token),
          await request(app).get(`/v1/admin/logistics/packages/${mine.packageId}`).set(bearer(staffToken)),
          await request(app).get('/v1/admin/logistics/packages').set(bearer(staffToken)),
        ]) {
          expect(response.status, label).toBe(200);
          const body = JSON.stringify(response.body);
          expect(body, `${label}: seller's number`).not.toContain('8031112222');
          expect(body, `${label}: buyer's number`).not.toContain('8033334444');
          // As a JSON key: "iPhone 15" is a legitimate item description, not a number.
          expect(body, `${label}: a phone field at all`).not.toContain('"phone"');
        }
      };

      await carriesNoNumber('REQUESTED');
      for (const [path, body] of [
        ['accept', {}],
        ['advance', { to: 'PICKED_UP' }],
        ['advance', { to: 'PACKAGED' }],
        ['advance', { to: 'SHIPPED', trackingNumber: 'SWD-1' }],
        ['deliver', {}],
      ] as const) {
        const moved = await act(mine.packageId, path, mine.token, body);
        expect(moved.status, path).toBe(200);
        expect(JSON.stringify(moved.body), `${path}: the write's own answer`).not.toContain('"phone"');
        await carriesNoNumber(bodyOf<PackageBody>(moved).status);
      }
    });

    it('is answered for the pickup only while the package waits to be collected', async () => {
      const mine = await workingPackage();
      await act(mine.packageId, 'accept', mine.token);

      const pickup = await reveal(mine.packageId, mine.token, 'PICKUP');
      expect(pickup.status).toBe(200);
      expect(bodyOf<ContactBody>(pickup)).toEqual({
        step: 'PICKUP',
        firstName: 'Chidi',
        phone: SELLER_PHONE,
      });
      // The other end's number is not available yet, and never both at once.
      expect((await reveal(mine.packageId, mine.token, 'DELIVERY')).status).toBe(409);

      // Once collected, the pickup step is over and the number closes again.
      await act(mine.packageId, 'advance', mine.token, { to: 'PICKED_UP' });
      expect((await reveal(mine.packageId, mine.token, 'PICKUP')).status).toBe(409);
      await act(mine.packageId, 'advance', mine.token, { to: 'PACKAGED' });
      for (const step of ['PICKUP', 'DELIVERY']) {
        expect((await reveal(mine.packageId, mine.token, step)).status, step).toBe(409);
      }
    });

    it('is answered for the delivery only while the package is out for delivery', async () => {
      const mine = await workingPackage();
      await act(mine.packageId, 'accept', mine.token);
      await act(mine.packageId, 'advance', mine.token, { to: 'PICKED_UP' });
      await act(mine.packageId, 'advance', mine.token, { to: 'PACKAGED' });
      await act(mine.packageId, 'advance', mine.token, { to: 'SHIPPED', trackingNumber: 'SWD-1' });

      const delivery = await reveal(mine.packageId, mine.token, 'DELIVERY');
      expect(delivery.status).toBe(200);
      expect(bodyOf<ContactBody>(delivery)).toEqual({
        step: 'DELIVERY',
        firstName: 'Ada',
        phone: BUYER_PHONE,
      });
      expect((await reveal(mine.packageId, mine.token, 'PICKUP')).status).toBe(409);

      // Delivered: the job is done, and neither number is reachable again.
      await act(mine.packageId, 'deliver', mine.token);
      for (const step of ['PICKUP', 'DELIVERY']) {
        expect((await reveal(mine.packageId, mine.token, step)).status, step).toBe(409);
      }
    });

    it('leaves an audit row naming who saw whose number, on the reveal and not on the read', async () => {
      const mine = await workingPackage();
      await act(mine.packageId, 'accept', mine.token);
      await detail(mine.packageId, mine.token);

      const before = await t
        .app()
        .query(`SELECT 1 FROM identity.identity_audit_log WHERE action = 'LOGISTICS_CONTACT_REVEALED'`);
      expect(before.rows).toHaveLength(0);

      expect((await reveal(mine.packageId, mine.token, 'PICKUP')).status).toBe(200);
      const { rows } = await t.app().query<{ actor_user_id: string; metadata: Record<string, unknown> }>(
        `SELECT actor_user_id, metadata FROM identity.identity_audit_log
          WHERE action = 'LOGISTICS_CONTACT_REVEALED'`,
      );
      expect(rows).toHaveLength(1);
      expect(rows[0]?.actor_user_id).toBe(mine.poc.userId);
      expect(rows[0]?.metadata).toMatchObject({ packageId: mine.packageId, step: 'PICKUP' });
      // The number itself is not written into the log either.
      expect(JSON.stringify(rows[0]?.metadata)).not.toContain('8031112222');
    });

    it('refuses the reveal to a disabled company, which cannot work the package anyway', async () => {
      const mine = await workingPackage();
      await act(mine.packageId, 'accept', mine.token);
      await t
        .owner()
        .query(`UPDATE logistics.logistics_companies SET status = 'DISABLED' WHERE id = $1`, [
          mine.companyId,
        ]);

      const refused = await reveal(mine.packageId, mine.token, 'PICKUP');
      expect(refused.status).toBe(403);
      expect(bodyOf<Problem>(refused).code).toBe('COMPANY_DISABLED');
    });

    it('refuses a step the contract does not name, rather than guessing one', async () => {
      const mine = await workingPackage();
      await act(mine.packageId, 'accept', mine.token);
      expect((await reveal(mine.packageId, mine.token, 'BOTH')).status).toBe(422);
      const noStep = await request(app)
        .post(`/v1/logistics/packages/${mine.packageId}/contact`)
        .set(bearer(mine.token))
        .send({});
      expect(noStep.status).toBe(422);
    });
  });

  describe('a trade with nothing to disclose', () => {
    it('answers nulls rather than failing, when a snapshot names a city the catalog lost', async () => {
      const mine = await workingPackage({
        shipsFrom: { ...SHIPS_FROM, city_id: randomUUID(), state_id: randomUUID() },
      });
      const read = await detail(mine.packageId, mine.token);
      expect(read.status).toBe(200);
      expect(bodyOf<PackageBody>(read).pickup.city).toBeNull();
      expect(bodyOf<PackageBody>(read).delivery.city).toBe('Jos');
    });
  });
});
