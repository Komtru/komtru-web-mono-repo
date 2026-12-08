// The self-arranged ship response carries a `shipment` member beyond the pinned trade-view fields.
// The route's response schema is a loose object so it must pass that member through untouched; this
// pins it through the real router, not just the schema.
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../../../../src/app.js';
import { loadConfig } from '../../../../src/config/env.js';
import { fulfilmentRoutes } from '../../../../src/modules/trades/http/fulfilment.routes.js';
import { mountRoutes } from '../../../../src/platform/http/mount.js';
import { createLogger } from '../../../../src/platform/logger.js';
import { testRedisEnv, testRedisUrl } from '../../../support/db-urls.js';

const USER = '0199a2b3-c4d5-7e6f-8a9b-0c1d2e3f4a5b';
const TRADE = '0199a2b3-c4d5-7e6f-8a9b-0c1d2e3f4a01';

const shipped = {
  id: TRADE,
  tradeCode: 'KMT-1000001-NG',
  status: 'SHIPPED',
  statusRevision: 7,
  yourRole: 'SELLER',
  categoryCode: 'PHONES',
  categoryName: 'Phones',
  standardVersion: 3,
  standardVersionId: '0190b0a0-0000-7000-8000-0000000000bb',
  // Kept on the trade after it is funded: the window it was agreed under is a fact about it.
  fundingDeadlineAt: '2026-12-06T09:00:00.000Z',
  shipment: { method: 'SELF_ARRANGED', waybillNumber: 'WB-123456', vehiclePlate: 'ABC-123 DE' },
};

const hub = {
  id: '0199a2b3-c4d5-7e6f-8a9b-0c1d2e3f4a04',
  code: 'H-ABC123',
  name: 'Jibowu Park Hub',
  branch: 'Jibowu',
  cityId: '0199a2b3-c4d5-7e6f-8a9b-0c1d2e3f4a05',
  addressLine: '12 Ikorodu Road',
  landmark: null,
  operatingHours: null,
};

const handover = {
  parcelId: '0199a2b3-c4d5-7e6f-8a9b-0c1d2e3f4a03',
  tradeId: TRADE,
  status: 'AT_DESTINATION_HUB',
  yourRole: 'BUYER',
  leg: 'PICKUP',
  pin: '4821',
  pinLocked: false,
  pinVerified: false,
  attemptsRemaining: 3,
  cashHandlingFee: {
    currency: 'NGN',
    minMinor: '30000',
    maxMinor: '50000',
    rangeLabel: '₦300 to ₦500',
    paidTo: 'AGENT_IN_CASH',
    throughKomtru: false,
    notice: 'You pay it in cash to the agent at pickup, not through Komtru.',
  },
  sameHub: true,
  waybill: null,
  dropoffHub: hub,
  collectionHub: hub,
};

const getParkHandover = vi.fn(() => Promise.resolve(handover));

vi.mock('../../../../src/modules/trades/services/fulfilment.service.js', () => ({
  getShipOptions: vi.fn(),
  shipSelfArranged: vi.fn(() => Promise.resolve(shipped)),
  shipViaPark: vi.fn(),
  getParkHandover: (...args: unknown[]) => getParkHandover(...(args as [])),
}));

const config = loadConfig({
  LOG_LEVEL: 'silent',
  POSTGRES_URL: 'postgresql://x@localhost/x',
  REDIS_URL: testRedisUrl(),
  ...testRedisEnv(),
});
const logger = createLogger(config);

const actor = {
  key: `user:${USER}`,
  principal: {
    userId: USER,
    publicId: 'KMT-U-7F3K9Q',
    sessionId: '0199a2b3-c4d5-7e6f-8a9b-0c1d2e3f4a5c',
    familyId: '0199a2b3-c4d5-7e6f-8a9b-0c1d2e3f4a5d',
    scope: 'CONSUMER' as const,
    status: 'ACTIVE' as const,
    sessionsEpoch: 1,
    amr: ['pwd'],
    roles: [],
    permissions: new Set<string>(),
    companyMembership: null,
  },
};

describe('POST /trades/:id/ship/self-arranged through the router', () => {
  it('returns the trade view with its shipment member intact', async () => {
    const app = createApp({
      config,
      logger,
      onUnexpected: () => {},
      mountV1: mountRoutes(
        fulfilmentRoutes(() => ({}) as never),
        {
          logger,
          resolveActor: () => Promise.resolve(actor),
          // Pass-through gates: this test is about the response shape, not replay or throttling.
          idempotency: (_context, run) => run(),
          rateLimit: () => Promise.resolve(),
        },
      ),
    });
    const res = await request(app).post(`/v1/trades/${TRADE}/ship/self-arranged`).send({
      waybillNumber: 'WB-123456',
      receiptFileId: '0199a2b3-c4d5-7e6f-8a9b-0c1d2e3f4a02',
      driverPhone: '08031234567',
      vehiclePlate: 'abc-123 de',
    });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'SHIPPED', yourRole: 'SELLER', shipment: shipped.shipment });
  });
});

// The one test worth having for AB1/AB2's read: the PIN that opens somebody's parcel at a counter is
// behind a CONSUMER scope, and the mount gate — not the handler, not the service — is what enforces
// it. A park agent signs in through the LOGISTICS door, and a LOGISTICS session reaching this route
// would be handed the buyer's four digits for any trade it could name.
describe('GET /trades/:id/park-handover at the mount', () => {
  const appFor = (scope: 'CONSUMER' | 'LOGISTICS') =>
    createApp({
      config,
      logger,
      onUnexpected: () => {},
      mountV1: mountRoutes(
        fulfilmentRoutes(() => ({}) as never),
        {
          logger,
          resolveActor: () => Promise.resolve({ ...actor, principal: { ...actor.principal, scope } }),
          idempotency: (_context, run) => run(),
          rateLimit: () => Promise.resolve(),
        },
      ),
    });

  it('serves the party in a CONSUMER session', async () => {
    getParkHandover.mockClear();
    const res = await request(appFor('CONSUMER')).get(`/v1/trades/${TRADE}/park-handover`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ leg: 'PICKUP', pin: '4821' });
  });

  it('refuses a LOGISTICS session with a 403, before the handler runs at all', async () => {
    getParkHandover.mockClear();
    const res = await request(appFor('LOGISTICS')).get(`/v1/trades/${TRADE}/park-handover`);
    expect(res.status).toBe(403);
    expect(JSON.stringify(res.body)).not.toContain('4821');
    expect(getParkHandover).not.toHaveBeenCalled();
  });
});
