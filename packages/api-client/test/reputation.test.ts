import { describe, expect, it, vi } from 'vitest';
import { createApiClient } from '../src/client.js';
import {
  blockUser,
  getMyPassport,
  getPassport,
  getRelationship,
  listMyRatings,
  listPassportRatings,
  passportSchema,
  reportUser,
  unblockUser,
} from '../src/reputation.js';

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
