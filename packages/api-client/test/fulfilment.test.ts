import { describe, expect, it, vi } from 'vitest';
import { createApiClient } from '../src/client.js';
import {
  getParkHandover,
  getShipOptions,
  parkHandoverSchema,
  reportDelivered,
  shipOptionsSchema,
  shipSelfArranged,
  shipViaCompany,
  shipViaPark,
} from '../src/fulfilment.js';

const id = (n: number) => `0190b0a0-0000-7000-8000-${String(n).padStart(12, '0')}`;
const json = (body: unknown) =>
  new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });

const options = {
  tradeId: id(1),
  tradeCode: 'KMT-9042800-NG',
  options: [
    {
      kind: 'PARK',
      label: 'Park Hub Transit',
      available: false,
      reason: { code: 'PARK_NOT_AVAILABLE_IN_CITY', message: "Park isn't available in Ikeja yet" },
    },
    {
      kind: 'SELF_ARRANGED',
      label: 'Arrange my own shipping',
      available: true,
      requiredFields: ['waybillNumber', 'receiptFileId', 'driverPhone', 'vehiclePlate'],
    },
  ],
};

const hub = (n: number) => ({
  id: id(n),
  code: 'H-JIB-004',
  name: 'Jibowu Park Hub',
  branch: 'Jibowu',
  cityId: id(90),
  addressLine: '12 Ikorodu Road, Jibowu',
  landmark: 'Beside the bus terminal',
  operatingHours: 'Mon to Sat, 7am to 7pm',
});

const recording = (body: unknown) => {
  const calls: { url: string; method: string; headers: Headers; body: string | null }[] = [];
  const fetch = vi.fn((input: URL | RequestInfo, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    calls.push({
      url,
      method: init?.method ?? 'GET',
      headers: new Headers(init?.headers),
      body: typeof init?.body === 'string' ? init.body : null,
    });
    return Promise.resolve(json(body));
  });
  return { calls, client: createApiClient({ baseUrl: 'https://api.test/v1', fetch }) };
};

describe('the Park branch (T-093)', () => {
  it('mirrors the two routes: consumer scope, and the ship call keyed for retries', () => {
    expect(shipViaPark).toMatchObject({
      method: 'post',
      path: '/trades/:id/ship/park',
      scope: 'CONSUMER',
      retryable: true,
    });
    expect(getParkHandover).toMatchObject({
      method: 'get',
      path: '/trades/:id/park-handover',
      scope: 'CONSUMER',
    });
  });

  it('sends the chosen hubs and reads back the parcel and the seller’s own drop-off PIN', async () => {
    const { calls, client } = recording({
      parcel: {
        id: id(7),
        status: 'AWAITING_SOURCE_DROPOFF',
        dropoffPin: '4471',
        dropoffHub: hub(3),
        collectionHub: hub(3),
      },
    });
    const answer = await client.call(shipViaPark, {
      params: { id: id(1) },
      body: { destinationHubId: id(3) },
    });
    expect(calls[0]).toMatchObject({ method: 'POST', url: `https://api.test/v1/trades/${id(1)}/ship/park` });
    expect(calls[0]?.headers.get('idempotency-key')).toBeTruthy();
    expect(answer.parcel.dropoffPin).toBe('4471');
    expect(answer.parcel.collectionHub.addressLine).toContain('Ikorodu Road');
    // C23: no money in the contract at all.
    expect(JSON.stringify(answer)).not.toMatch(/fee|amount|minor|price|payout/i);
  });

  it('reads the buyer’s own leg, with the hub to collect from and no other party’s PIN', async () => {
    const view = {
      tradeId: id(1),
      parcelId: id(7),
      status: 'AT_DESTINATION_HUB',
      yourRole: 'BUYER',
      leg: 'PICKUP',
      pin: '8810',
      pinLocked: false,
      pinVerified: false,
      attemptsRemaining: 3,
      dropoffHub: hub(3),
      collectionHub: hub(3),
      sameHub: true,
    };
    const { calls, client } = recording(view);
    const answer = await client.call(getParkHandover, { params: { id: id(1) } });
    expect(calls[0]?.url).toBe(`https://api.test/v1/trades/${id(1)}/park-handover`);
    expect(answer.leg).toBe('PICKUP');
    expect(answer.pin).toBe('8810');
    // A locked PIN has nothing to show, so the field is nullable rather than absent.
    expect(parkHandoverSchema.parse({ ...view, pin: null, pinLocked: true }).pin).toBeNull();
  });
});

describe('the ship step endpoints (T-064)', () => {
  it('mirror the routes: consumer scope, and shipping keyed for retries', () => {
    expect(getShipOptions).toMatchObject({
      method: 'get',
      path: '/trades/:id/ship-options',
      scope: 'CONSUMER',
    });
    expect(reportDelivered).toMatchObject({
      method: 'post',
      path: '/trades/:id/report-delivered',
      scope: 'CONSUMER',
      retryable: true,
    });
    expect(shipSelfArranged).toMatchObject({
      method: 'post',
      path: '/trades/:id/ship/self-arranged',
      scope: 'CONSUMER',
      retryable: true,
    });
  });

  it('reads the options as the platform computed them, Park reason and all', async () => {
    const { calls, client } = recording(options);
    const answer = await client.call(getShipOptions, { params: { id: id(1) } });
    expect(calls[0]?.url).toBe(`https://api.test/v1/trades/${id(1)}/ship-options`);
    expect(answer.options.map((option) => option.kind)).toEqual(['PARK', 'SELF_ARRANGED']);
    expect(shipOptionsSchema.parse(options).options[0]).toMatchObject({ available: false });
  });

  // The field a reloaded ship step depends on. An older backend that does not send it at all must
  // still parse — as "no courier asked" — rather than failing the whole read.
  it('reads the courier already asked, and defaults to none when the field is absent', () => {
    expect(shipOptionsSchema.parse(options).requested).toBeNull();
    const asked = shipOptionsSchema.parse({
      ...options,
      requested: { packageId: id(7), companyId: id(8), status: 'REQUESTED' },
    });
    expect(asked.requested).toMatchObject({ packageId: id(7), status: 'REQUESTED' });
  });

  it('ships with the four pieces of evidence and an idempotency key', async () => {
    const trade = {
      id: id(1),
      tradeCode: 'KMT-9042800-NG',
      shareUrl: 'https://app.komtru.com/trades/KMT-9042800-NG',
      categoryCode: null,
      categoryName: null,
      standardVersion: null,
      standardVersionId: null,
      status: 'SHIPPED',
      statusRevision: 10,
      initiatorRole: 'BUYER',
      yourRole: 'SELLER',
      awaiting: null,
      terms: null,
      fees: null,
      proofMediaCount: 0,
      sentAt: null,
      acceptedAt: null,
      // Null while the terms are unagreed: the window only opens at acceptance.
      fundingDeadlineAt: null,
      createdAt: '2026-11-09T09:00:00.000Z',
    };
    const { calls, client } = recording(trade);
    const shipped = await client.call(shipSelfArranged, {
      params: { id: id(1) },
      body: {
        waybillNumber: 'KT-883192',
        receiptFileId: id(5),
        driverPhone: '08012345678',
        vehiclePlate: 'LSR 123 AB',
      },
    });
    expect(shipped.status).toBe('SHIPPED');
    expect(calls[0]).toMatchObject({
      method: 'POST',
      url: `https://api.test/v1/trades/${id(1)}/ship/self-arranged`,
    });
    expect(calls[0]?.headers.get('idempotency-key')).toBeTruthy();
    expect(JSON.parse(calls[0]?.body ?? '{}')).toEqual({
      waybillNumber: 'KT-883192',
      receiptFileId: id(5),
      driverPhone: '08012345678',
      vehiclePlate: 'LSR 123 AB',
    });
  });
});

describe('the company branch (T-087)', () => {
  it('mirrors the route: consumer scope, keyed for retries, and the company named once', () => {
    expect(shipViaCompany).toMatchObject({
      method: 'post',
      path: '/trades/:id/ship/company',
      scope: 'CONSUMER',
      retryable: true,
    });
    // The seller picks a company from `getShipOptions`. No price, no rate and no quote: what a
    // company charges is not part of this contract (m2 §11).
    const body = shipViaCompany.schema.body!;
    expect(body.safeParse({ companyId: id(3) }).success).toBe(true);
    expect(body.safeParse({ companyId: id(3), priceMinor: 5000 }).success).toBe(false);
    expect(body.safeParse({}).success).toBe(false);
  });

  it('answers with the trade and the package the company now has to accept', async () => {
    const { calls, client } = recording({
      id: id(1),
      tradeCode: 'KMT-9042800-NG',
      shareUrl: 'https://app.komtru.com/trades/KMT-9042800-NG',
      categoryCode: null,
      categoryName: null,
      standardVersion: null,
      standardVersionId: null,
      status: 'FUNDED',
      statusRevision: 7,
      initiatorRole: 'BUYER',
      yourRole: 'SELLER',
      awaiting: null,
      terms: null,
      fees: null,
      proofMediaCount: 0,
      sentAt: null,
      acceptedAt: null,
      // Null while the terms are unagreed: the window only opens at acceptance.
      fundingDeadlineAt: null,
      createdAt: '2026-11-09T09:00:00.000Z',
      package: { id: id(7), status: 'REQUESTED', companyId: id(3), companyName: 'Swift Couriers' },
    });
    const answer = await client.call(shipViaCompany, {
      params: { id: id(1) },
      body: { companyId: id(3) },
    });
    expect(calls[0]).toMatchObject({
      method: 'POST',
      url: `https://api.test/v1/trades/${id(1)}/ship/company`,
    });
    expect(calls[0]?.headers.get('idempotency-key')).toBeTruthy();
    // The trade has NOT shipped: a company has only been asked, and it may still say no.
    expect(answer.status).toBe('FUNDED');
    expect(answer.package).toMatchObject({ status: 'REQUESTED', companyName: 'Swift Couriers' });
  });
});
