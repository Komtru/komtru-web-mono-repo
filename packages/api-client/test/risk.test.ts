import { describe, expect, it, vi } from 'vitest';
import { createApiClient } from '../src/client.js';
import {
  addWatchlistEntry,
  approveRiskRestriction,
  approveWatchlistEntry,
  getRiskReview,
  liftRiskRestriction,
  listComplianceHits,
  listRiskReviews,
  listWatchlist,
  openRiskReview,
  rejectRiskRestriction,
  rejectWatchlistEntry,
  removeWatchlistEntry,
  resolveRiskReview,
  restrictFromRiskReview,
  riskReviewDetailSchema,
  takeRiskReview,
} from '../src/risk.js';

const id = (n: number) => `0190b0a0-0000-7000-8000-${String(n).padStart(12, '0')}`;
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const item = {
  id: id(1),
  code: 'RSK-002210',
  status: 'OPEN',
  category: 'BEHAVIOUR',
  title: 'Many cancellations',
  triggeredBy: 'MANUAL',
  subject: { userId: id(2), publicId: 'KMT-U-7F3K9Q', username: 'techedge' },
  signals30d: 9,
  restrictionsInForce: 0,
  slaDueAt: '2026-11-30T09:00:00.000Z',
  ownerUserId: null,
  openedAt: '2026-11-29T09:00:00.000Z',
  resolvedAt: null,
};

const clientFor = (body: unknown) => {
  const urls: string[] = [];
  const bodies: unknown[] = [];
  const fetch = vi.fn((input: URL | RequestInfo, init?: RequestInit) => {
    urls.push(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    bodies.push(init?.body);
    return Promise.resolve(json(body));
  });
  return { client: createApiClient({ baseUrl: 'https://api.test/v1', fetch }), urls, bodies };
};

describe('the risk endpoints', () => {
  it('are staff scoped and mounted at the paths the backend declares', () => {
    expect(listRiskReviews).toMatchObject({
      method: 'get',
      path: '/admin/risk/cases',
      scope: 'STAFF',
      paginated: 'page',
    });
    expect(getRiskReview).toMatchObject({ path: '/admin/risk/cases/:id', scope: 'STAFF' });
    expect(listWatchlist).toMatchObject({ path: '/admin/risk/watchlist', paginated: 'page' });
    expect(listComplianceHits).toMatchObject({ path: '/admin/risk/compliance', paginated: 'page' });
    for (const [endpoint, path] of [
      [openRiskReview, '/admin/risk/cases'],
      [takeRiskReview, '/admin/risk/cases/:id/take'],
      [resolveRiskReview, '/admin/risk/cases/:id/resolve'],
      [restrictFromRiskReview, '/admin/risk/cases/:id/restrictions'],
      [approveRiskRestriction, '/admin/risk/restrictions/:id/approve'],
      [rejectRiskRestriction, '/admin/risk/restrictions/:id/reject'],
      [liftRiskRestriction, '/admin/risk/restrictions/:id/lift'],
      [addWatchlistEntry, '/admin/risk/watchlist'],
      [approveWatchlistEntry, '/admin/risk/watchlist/:id/approve'],
      [rejectWatchlistEntry, '/admin/risk/watchlist/:id/reject'],
      [removeWatchlistEntry, '/admin/risk/watchlist/:id/remove'],
    ] as const) {
      expect(endpoint).toMatchObject({ method: 'post', scope: 'STAFF', retryable: true, path });
    }
  });

  it('asks for a view of the queue and parses the page with its tab counts', async () => {
    const { client, urls } = clientFor({
      items: [item],
      page: 1,
      limit: 50,
      total: 1,
      counts: { open: 7, identity: 3, payments: 2, behaviour: 2 },
    });
    const page = await client.call(listRiskReviews, { query: { view: 'identity', page: 1, limit: 50 } });
    expect(urls[0]).toBe('https://api.test/v1/admin/risk/cases?view=identity&page=1&limit=50');
    expect(page.items[0]?.code).toBe('RSK-002210');
    expect(page.counts.open).toBe(7);
  });

  it('sends a restriction as whole hours, or null for an indefinite one, and refuses anything else', async () => {
    const { client, bodies } = clientFor({
      id: id(5),
      type: 'FULL_FREEZE',
      status: 'PENDING_APPROVAL',
      awaitingApproval: true,
      expiresAt: null,
    });
    const answer = await client.call(restrictFromRiskReview, {
      params: { id: id(1) },
      body: { type: 'FULL_FREEZE', hours: null, reason: 'Listings emptied' },
    });
    expect(answer.awaitingApproval).toBe(true);
    expect(JSON.parse(String(bodies[0]))).toEqual({
      type: 'FULL_FREEZE',
      hours: null,
      reason: 'Listings emptied',
    });
    expect(() => restrictFromRiskReview.schema.body!.parse({ type: 'TRADE_HOLD', hours: 1.5 })).toThrow();
    expect(() => restrictFromRiskReview.schema.body!.parse({ type: 'BAN', hours: 1 })).toThrow();
  });

  /* M13 D4: no field of a review is a score, so a screen has nothing to draw one from. */
  it('carries no risk score in a review', () => {
    expect(JSON.stringify(Object.keys(riskReviewDetailSchema.shape))).not.toMatch(/score/i);
  });

  it('parses a watchlist page with a hit count that can be unknown', async () => {
    const { client } = clientFor({
      items: [
        {
          id: id(7),
          kind: 'PHONE',
          display: 'number •••• 9921',
          effect: 'REVIEW',
          reason: 'Reported in a scam pattern',
          status: 'ACTIVE',
          expiresAt: '2026-12-29T09:00:00.000Z',
          createdBy: id(9),
          createdAt: '2026-11-29T09:00:00.000Z',
          hits30d: null,
          canDecide: false,
        },
      ],
      page: 1,
      limit: 50,
      total: 1,
      counts: { DEVICE: 41, PHONE: 63, ACCOUNT: 12, HUB: 1 },
    });
    const page = await client.call(listWatchlist, { query: { kind: 'PHONE' } });
    expect(page.items[0]?.hits30d).toBeNull();
    expect(page.counts.DEVICE).toBe(41);
  });

  it('requires an end date on every entry it adds', () => {
    expect(() =>
      addWatchlistEntry.schema.body!.parse({ kind: 'DEVICE', value: 'abcdef0123456789', effect: 'BLOCK' }),
    ).toThrow();
    expect(
      addWatchlistEntry.schema.body!.parse({
        kind: 'DEVICE',
        value: 'abcdef0123456789',
        effect: 'BLOCK',
        reason: 'Chargebacks',
        expiresInDays: 90,
      }).expiresInDays,
    ).toBe(90);
  });

  it('says what the compliance view cannot show yet', async () => {
    const { client } = clientFor({
      items: [],
      page: 1,
      limit: 25,
      total: 0,
      notYetAvailable: ['DATA_REQUESTS', 'LEGAL_REQUESTS'],
    });
    const page = await client.call(listComplianceHits, { query: {} });
    expect(page.notYetAvailable).toEqual(['DATA_REQUESTS', 'LEGAL_REQUESTS']);
  });
});
