import { describe, expect, it, vi } from 'vitest';
import { createApiClient } from '../src/client.js';
import {
  PARK_QUEUE_ENDPOINTS,
  getParkAgentHubs,
  getParkAgentParcel,
  getParkHandoverLog,
  inspectParkParcel,
  listParkAgentParcels,
  logParkArrival,
  finalizeParkEvidence,
  raiseParkException,
  releaseParkParcel,
  requestParkEvidenceTicket,
} from '../src/park-agent.js';

const id = (n: number) => `0190b0a0-0000-7000-8000-${String(n).padStart(12, '0')}`;
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

function client(handler: (url: string, init: RequestInit) => Response) {
  const fetchMock = vi.fn((url: string, init: RequestInit) => Promise.resolve(handler(String(url), init)));
  return {
    fetchMock,
    api: createApiClient({ baseUrl: 'https://api.test', fetch: fetchMock as unknown as typeof fetch }),
  };
}

const hub = {
  id: id(2),
  code: 'H-JIB-004',
  name: 'Jibowu Park Hub',
  branch: 'Jibowu',
  addressLine: '1 Park Road',
  landmark: null,
  operatingHours: null,
  status: 'ACTIVE',
  operatingState: 'OPEN',
};

describe('park agent contracts', () => {
  it('reads the agent hubs with their flags', async () => {
    const { api, fetchMock } = client(() =>
      json({
        items: [
          {
            hub,
            roleLabel: 'STAFF',
            canReceive: true,
            canInspect: false,
            canRelease: false,
            canAddStaff: false,
          },
        ],
        page: 1,
        limit: 20,
        total: 1,
      }),
    );
    const result = await api.call(getParkAgentHubs, { query: {} });
    expect(result.items[0]?.canInspect).toBe(false);
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('/park/agent/me');
  });

  it('carries each leg of a parcel as a state and never a PIN', async () => {
    const pin = { issued: true, verified: false, locked: false, attemptsRemaining: 3 };
    const { api } = client(() =>
      json({
        id: id(1),
        tradeCode: 'KMT-7398512-NG',
        status: 'AT_DESTINATION_HUB',
        statusBeforeException: null,
        leg: null,
        hubId: id(2),
        originHubId: null,
        destinationHubId: id(2),
        waybill: null,
        transitCarrier: null,
        driverPhone: null,
        vehiclePlate: null,
        createdAt: '2026-12-01T08:00:00.000Z',
        updatedAt: '2026-12-01T09:00:00.000Z',
        hub,
        pins: { DROPOFF: pin, PICKUP: pin },
      }),
    );
    const parcel = await api.call(getParkAgentParcel, { params: { id: id(1) } });
    expect(parcel.pins.PICKUP.attemptsRemaining).toBe(3);
    expect(JSON.stringify(parcel)).not.toMatch(/"pin":/);
  });

  it('reads the handover log: counts and releases, for one hub when asked, and nothing that is money', async () => {
    const { api, fetchMock } = client(() =>
      json({
        hub: { id: id(2), code: 'H-JIB-004', name: 'Jibowu Park Hub' },
        counts: { today: 2, last7Days: 9, last30Days: 40, allTime: 120 },
        items: [
          { parcelId: id(3), tradeCode: 'KMT-88213', hubId: id(2), releasedAt: '2026-12-08T10:00:00.000Z' },
        ],
        page: 1,
        limit: 20,
        total: 120,
      }),
    );
    const log = await api.call(getParkHandoverLog, { query: { hubId: id(2), limit: 20 } });
    expect(log.counts.last7Days).toBe(9);
    expect(log.items[0]?.tradeCode).toBe('KMT-88213');
    const url = String((fetchMock.mock.calls[0] as unknown as [string])[0]);
    expect(url).toContain('/park/agent/handovers');
    expect(url).toContain(`hubId=${id(2)}`);
    expect(Object.keys(log)).not.toContain('earnings');
  });

  it('filters the parcel list by status', async () => {
    const { api, fetchMock } = client(() => json({ items: [], page: 1, limit: 100, total: 0 }));
    await api.call(listParkAgentParcels, { query: { status: 'EXCEPTION', limit: 100 } });
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('status=EXCEPTION');
  });

  it('sends a stable Idempotency-Key on every write', async () => {
    const { api, fetchMock } = client(() =>
      json({
        parcelId: id(1),
        status: 'AT_SOURCE_HUB',
        leg: 'SOURCE',
        hubId: id(2),
        replayed: false,
        finalHub: false,
        caseId: null,
      }),
    );
    await api.call(
      logParkArrival,
      { body: { reference: 'KMT-7398512-NG', pin: '0421' } },
      { idempotencyKey: 'key-for-this-arrival' },
    );
    const headers = new Headers(fetchMock.mock.calls[0]?.[1]?.headers);
    expect(headers.get('Idempotency-Key')).toBe('key-for-this-arrival');
  });

  it('refuses the bodies the server refuses', () => {
    expect(logParkArrival.schema.body!.safeParse({ reference: 'KMT-1', pin: '12a4' }).success).toBe(false);
    expect(logParkArrival.schema.body!.safeParse({ reference: 'KMT-1', hubId: id(2) }).success).toBe(false);
    expect(inspectParkParcel.schema.body!.safeParse({ sealState: 'INTACT' }).success).toBe(false);
    expect(raiseParkException.schema.body!.safeParse({ note: '' }).success).toBe(false);
    expect(releaseParkParcel.schema.body!.safeParse({ pin: '123' }).success).toBe(false);
    expect(requestParkEvidenceTicket.schema.body!.safeParse({ contentType: 'video/mp4' }).success).toBe(
      false,
    );
  });

  it('finalizes a custody photo on the park route, not the consumer one', async () => {
    const { api, fetchMock } = client(() =>
      json({ fileId: id(9), hubId: id(2), uploadState: 'RECONCILING' }, 202),
    );
    const result = await api.call(finalizeParkEvidence, { params: { id: id(1), fileId: id(9) } });
    expect(result.uploadState).toBe('RECONCILING');
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain(
      `/park/agent/parcels/${id(1)}/evidence/${id(9)}/finalize`,
    );
    expect(finalizeParkEvidence.scope).toBe('LOGISTICS');
    expect(PARK_QUEUE_ENDPOINTS.finalizeParkEvidence).toBe(finalizeParkEvidence);
  });

  it('carries the case an arrival opened', async () => {
    const { api } = client(() =>
      json({
        parcelId: id(1),
        status: 'EXCEPTION',
        leg: 'DESTINATION',
        hubId: id(2),
        replayed: false,
        finalHub: true,
        caseId: id(5),
      }),
    );
    const result = await api.call(logParkArrival, { body: { reference: 'KMT-1', sealState: 'DAMAGED' } });
    expect(result.caseId).toBe(id(5));
  });

  it('keeps every queueable write retryable and LOGISTICS-scoped', () => {
    for (const endpoint of Object.values(PARK_QUEUE_ENDPOINTS)) {
      expect(endpoint.retryable).toBe(true);
      expect(endpoint.scope).toBe('LOGISTICS');
    }
  });
});
