import { describe, expect, it, vi } from 'vitest';
import { createApiClient } from '../src/client.js';
import {
  blockUser,
  getMyPassport,
  getPassport,
  getRelationship,
  getTradeRating,
  listMyRatings,
  listPassportRatings,
  passportSchema,
  rateTrade,
  reportUser,
  respondToRating,
  unblockUser,
} from '../src/reputation.js';

const trade = '0190b0a0-0000-7000-8000-000000000001';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const passport = {
  slug: 'techedge-ng',
  publicId: 'KMT-U-7F3K9Q',
  username: 'techedge-ng',
  displayName: 'TechEdge NG',
  kind: 'MERCHANT',
  merchant: { businessName: 'TechEdge NG', businessType: 'REGISTERED_BUSINESS' },
  verificationLevel: 'BUSINESS_VERIFIED',
  badges: ['IDENTITY_VERIFIED', 'BUSINESS_VERIFIED'],
  memberSince: '2022-03-01',
  stats: {
    tradesCompleted: 342,
    fulfilmentRate: 98.7,
    unresolvedDisputes: 0,
    ratingAverage: 4.8,
    ratingCount: 120,
  },
  score: 78.4,
};

const recording = (body: unknown, status = 200) => {
  const calls: { url: string; method: string; headers: Headers; body: string | null }[] = [];
  const fetch = vi.fn((input: URL | RequestInfo, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    calls.push({
      url,
      method: init?.method ?? 'GET',
      headers: new Headers(init?.headers),
      body: typeof init?.body === 'string' ? init.body : null,
    });
    return Promise.resolve(json(body, status));
  });
  return { calls, client: createApiClient({ baseUrl: 'https://api.test/v1', fetch }) };
};

describe('the passport endpoints (T-114)', () => {
  it('mirror the routes: the passport is public, everything that is mine or that changes something is not', () => {
    const table = [
      [getPassport, 'get', '/passports/:slug', 'PUBLIC'],
      [listPassportRatings, 'get', '/passports/:slug/ratings', 'PUBLIC'],
      [getMyPassport, 'get', '/me/passport', 'CONSUMER'],
      [listMyRatings, 'get', '/me/passport/ratings', 'CONSUMER'],
      [getRelationship, 'get', '/passports/:slug/relationship', 'CONSUMER'],
      [blockUser, 'put', '/passports/:slug/block', 'CONSUMER'],
      [unblockUser, 'delete', '/passports/:slug/block', 'CONSUMER'],
      [reportUser, 'post', '/passports/:slug/report', 'CONSUMER'],
    ] as const;
    for (const [endpoint, method, path, scope] of table) {
      expect(endpoint, path).toMatchObject({ method, path, scope });
    }
    expect(listPassportRatings.paginated).toBe('cursor');
    expect(reportUser.retryable).toBe(true);
    expect(blockUser.retryable).toBe(false);
  });

  it('reads a passport with no session and parses it', async () => {
    const { calls, client } = recording(passport);
    const answer = await client.call(getPassport, { params: { slug: 'techedge-ng' } });
    expect(calls[0]).toMatchObject({ method: 'GET', url: 'https://api.test/v1/passports/techedge-ng' });
    expect(calls[0]?.headers.get('authorization')).toBeNull();
    expect(answer.stats.fulfilmentRate).toBe(98.7);
  });

  /* Not known yet is null, and a screen must be able to tell it from zero. */
  it('keeps "no history yet" as null rather than zero', () => {
    const fresh = {
      ...passport,
      kind: 'MEMBER',
      merchant: null,
      stats: {
        tradesCompleted: 0,
        fulfilmentRate: null,
        unresolvedDisputes: 0,
        ratingAverage: null,
        ratingCount: 0,
      },
      score: 50,
    };
    expect(passportSchema.parse(fresh).stats.fulfilmentRate).toBeNull();
    expect(passportSchema.parse(fresh).stats.ratingAverage).toBeNull();
  });

  it('sends a report with its reason and without needing a trade', async () => {
    const { calls, client } = recording({ reportId: '0190b0a0-0000-7000-8000-000000000001' }, 201);
    await client.call(reportUser, {
      params: { slug: 'techedge-ng' },
      body: { reason: 'IMPERSONATION', details: 'Pretends to be another shop' },
    });
    expect(calls[0]).toMatchObject({
      method: 'POST',
      url: 'https://api.test/v1/passports/techedge-ng/report',
    });
    expect(JSON.parse(calls[0]?.body ?? '{}')).toEqual({
      reason: 'IMPERSONATION',
      details: 'Pretends to be another shop',
    });
  });

  it('refuses a reason the platform does not know', async () => {
    const { client } = recording({});
    await expect(
      client.call(reportUser, { params: { slug: 'x' }, body: { reason: 'BLOCK' as never } }),
    ).rejects.toThrow();
  });
});

// F-038's writes. The passport reads above have been bound since T-114; until now neither write was,
// which is why no screen could leave a review.
describe('the rating writes (F-038)', () => {
  it('mirrors the routes, and marks both writes retryable because an idempotency key guards them', () => {
    expect(getTradeRating).toMatchObject({
      method: 'get',
      path: '/trades/:id/rating',
      scope: 'CONSUMER',
    });
    expect(rateTrade).toMatchObject({
      method: 'post',
      path: '/trades/:id/rate',
      scope: 'CONSUMER',
      retryable: true,
    });
    expect(respondToRating).toMatchObject({
      method: 'post',
      path: '/ratings/:id/respond',
      scope: 'CONSUMER',
      retryable: true,
    });
  });

  it('sends the stars and the comment, and reads back the window the platform names', async () => {
    const { calls, client } = recording(
      {
        id: '0190b0a0-0000-7000-8000-000000000002',
        stars: 5,
        createdAt: '2026-12-04T09:00:00.000Z',
        windowClosesAt: '2026-12-18T09:00:00.000Z',
      },
      201,
    );
    const answer = await client.call(rateTrade, {
      params: { id: trade },
      body: { stars: 5, comment: 'Shipped same day' },
    });
    expect(calls[0]).toMatchObject({ method: 'POST', url: `https://api.test/v1/trades/${trade}/rate` });
    expect(JSON.parse(calls[0]?.body ?? '{}')).toEqual({ stars: 5, comment: 'Shipped same day' });
    expect(answer.windowClosesAt).toBe('2026-12-18T09:00:00.000Z');
  });

  it('refuses a star count the platform would refuse, before it leaves the device', async () => {
    const { client } = recording({});
    for (const stars of [0, 6, 2.5]) {
      await expect(client.call(rateTrade, { params: { id: trade }, body: { stars } })).rejects.toThrow();
    }
  });

  it('reads the trade offer with its refusal and the window, never computing either', async () => {
    const { calls, client } = recording({
      tradeId: trade,
      yourRole: 'SELLER',
      canRate: false,
      refusal: 'ALREADY_RATED',
      windowClosesAt: '2026-12-18T09:00:00.000Z',
      given: {
        id: '0190b0a0-0000-7000-8000-000000000003',
        stars: 4,
        comment: null,
        createdAt: '2026-12-04T09:00:00.000Z',
      },
      received: {
        id: '0190b0a0-0000-7000-8000-000000000004',
        stars: 5,
        comment: 'Paid promptly',
        raterName: 'Amaka B.',
        createdAt: '2026-12-04T09:00:00.000Z',
        response: null,
      },
    });
    const answer = await client.call(getTradeRating, { params: { id: trade } });
    expect(calls[0]).toMatchObject({ method: 'GET', url: `https://api.test/v1/trades/${trade}/rating` });
    expect(answer.canRate).toBe(false);
    expect(answer.refusal).toBe('ALREADY_RATED');
    expect(answer.received?.response).toBeNull();
  });

  it('posts the one response to a rating received', async () => {
    const rating = '0190b0a0-0000-7000-8000-000000000004';
    const { calls, client } = recording(
      { ratingId: rating, body: 'Thanks for the patience', createdAt: '2026-12-04T09:00:00.000Z' },
      201,
    );
    await client.call(respondToRating, { params: { id: rating }, body: { body: 'Thanks for the patience' } });
    expect(calls[0]).toMatchObject({
      method: 'POST',
      url: `https://api.test/v1/ratings/${rating}/respond`,
    });
  });

  it('refuses an empty response rather than posting a blank one', async () => {
    const { client } = recording({});
    await expect(
      client.call(respondToRating, { params: { id: trade }, body: { body: '' } }),
    ).rejects.toThrow();
  });
});
