import { describe, expect, it, vi } from 'vitest';
import { createApiClient } from '../src/client.js';
import {
  PARK_DOCUMENT_TYPES,
  PARK_MAX_SLOTS,
  approveParkApplication,
  getMyParkApplication,
  getParkCoverage,
  getParkHub,
  listParkCityHubs,
  registerParkHub,
  saveParkRegistration,
  submitParkRegistration,
  listParkApplications,
  requestParkChanges,
  saveParkDraft,
  submitParkApplication,
} from '../src/park.js';

const id = (n: number) => `0190b0a0-0000-7000-8000-${String(n).padStart(12, '0')}`;
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const application = {
  id: id(1),
  status: 'DRAFT',
  origin: 'SELF_SERVE',
  form: { operatorName: 'Jibowu Motor Park' },
  location: null,
  documents: [],
  changesRequested: [],
  lastDecision: null,
  hub: null,
  canEdit: true,
  submissionCount: 0,
  submittedAt: null,
  decidedAt: null,
  createdAt: '2026-12-01T08:00:00.000Z',
};

function client(handler: (url: string, init: RequestInit) => Response) {
  const fetchMock = vi.fn((url: string, init: RequestInit) => Promise.resolve(handler(String(url), init)));
  return {
    fetchMock,
    api: createApiClient({
      baseUrl: 'https://api.test',
      fetch: fetchMock as unknown as typeof fetch,
    }),
  };
}

describe('park contracts', () => {
  it('keeps the document slots in step with the backend', () => {
    expect(PARK_DOCUMENT_TYPES).toEqual(['IDENTITY_DOCUMENT', 'AUTHORIZATION_EVIDENCE']);
    expect(PARK_MAX_SLOTS).toEqual({ IDENTITY_DOCUMENT: 1, AUTHORIZATION_EVIDENCE: 3 });
  });

  it('reads a missing application as null', async () => {
    const { api } = client(() => json(null));
    expect(await api.call(getMyParkApplication, {})).toBeNull();
  });

  it('saves a draft and submits it', async () => {
    const { api, fetchMock } = client((url) =>
      json(url.endsWith('/submit') ? { ...application, status: 'SUBMITTED' } : application),
    );
    const saved = await api.call(saveParkDraft, { body: { operatorName: 'Jibowu Motor Park' } });
    expect(saved.canEdit).toBe(true);
    const sent = await api.call(submitParkApplication, { params: { id: id(1) }, body: {} });
    expect(sent.status).toBe('SUBMITTED');
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('/park/applications/me');
    expect(String(fetchMock.mock.calls[1]?.[0])).toContain(`/park/applications/${id(1)}/submit`);
  });

  it('refuses a draft carrying a bank field, an approval without a citation and an empty change request', () => {
    expect(saveParkDraft.schema.body!.safeParse({ accountNumber: '0123456789' }).success).toBe(false);
    expect(approveParkApplication.schema.body!.safeParse({}).success).toBe(false);
    expect(
      requestParkChanges.schema.body!.safeParse({ policyCitation: 'PARK-1', requested: [] }).success,
    ).toBe(false);
  });

  it('lists the queue and a hub', async () => {
    const { api, fetchMock } = client(() =>
      json({ items: [], page: 1, limit: 20, total: 0, hasMore: false }),
    );
    await api.call(listParkApplications, { query: { show: 'all' } }).catch(() => undefined);
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('show=all');
    expect(getParkHub.path).toBe('/admin/park/hubs/:id');
  });

  it('scopes the registration endpoints to staff and refuses a bank field', () => {
    expect(registerParkHub).toMatchObject({
      method: 'post',
      path: '/admin/park/registrations',
      scope: 'STAFF',
    });
    expect(saveParkRegistration).toMatchObject({ method: 'put', scope: 'STAFF' });
    expect(submitParkRegistration.path).toBe('/admin/park/registrations/:id/submit');
    expect(registerParkHub.schema.body!.safeParse({ agentUserId: id(9) }).success).toBe(true);
    expect(registerParkHub.schema.body!.safeParse({ agentUserId: id(9), bankName: 'X' }).success).toBe(false);
    expect(registerParkHub.schema.body!.safeParse({}).success).toBe(false);
  });

  it('asks about coverage as the consumer the seller is, and names nobody at a hub (T-093)', async () => {
    const { api, fetchMock } = client((url) =>
      url.includes('/hubs')
        ? json({
            items: [
              {
                id: id(3),
                code: 'H-JIB-004',
                name: 'Jibowu Park Hub',
                branch: 'Jibowu',
                cityId: id(90),
                addressLine: '12 Ikorodu Road, Jibowu',
                landmark: null,
                operatingHours: 'Mon to Sat, 7am to 7pm',
              },
            ],
            page: 1,
            limit: 20,
            total: 1,
            hasMore: false,
          })
        : json({
            items: [{ cityId: id(90), cityName: 'Yaba', stateId: id(80), stateName: 'Lagos', hubCount: 2 }],
            page: 1,
            limit: 20,
            total: 1,
            hasMore: false,
          }),
    );
    expect(getParkCoverage).toMatchObject({ method: 'get', path: '/park/coverage', scope: 'CONSUMER' });
    expect(listParkCityHubs.path).toBe('/park/coverage/cities/:cityId/hubs');
    expect(listParkCityHubs.scope).toBe('CONSUMER');

    const cities = await api.call(getParkCoverage, { query: {} });
    expect(cities.items[0]).toMatchObject({ cityName: 'Yaba', hubCount: 2 });

    const hubs = await api.call(listParkCityHubs, { params: { cityId: id(90) }, query: {} });
    expect(String(fetchMock.mock.calls[1]?.[0])).toContain(`/park/coverage/cities/${id(90)}/hubs`);
    expect(hubs.items[0]?.addressLine).toContain('Ikorodu Road');
    // No money and nobody's name: a seller learns the address and the hours (C23, §7.3).
    expect(JSON.stringify(hubs.items)).not.toMatch(/agent|user|fee|₦/i);
  });
});
