// The route table's own invariants, without a database, plus what must be true of who may call what.
import { describe, expect, it } from 'vitest';
import { assertRouteInvariants } from '../../../src/platform/http/route.js';
import { reputationRoutes } from '../../../src/modules/reputation/http/routes.js';
import {
  passportResponse,
  rateBody,
  reportBody,
  slugParams,
} from '../../../src/modules/reputation/http/validations.js';
import type { RatingDeps } from '../../../src/modules/reputation/services/ratings.service.js';

const routes = reputationRoutes({
  db: () => {
    throw new Error('the route table must be buildable without a database');
  },
  ratings: () => ({}) as RatingDeps,
});
const find = (method: string, path: string) => routes.find((r) => r.method === method && r.path === path);

describe('the reputation route table', () => {
  it('satisfies every invariant the platform checks at boot', () => {
    expect(() => assertRouteInvariants(routes)).not.toThrow();
  });

  it('declares the passport, rating and I4 routes and nothing that writes a score', () => {
    expect(routes.map((r) => `${r.method.toUpperCase()} ${r.path}`).sort()).toEqual(
      [
        'GET /passports/:slug',
        'GET /passports/:slug/ratings',
        'GET /me/passport',
        'GET /me/passport/ratings',
        'GET /trades/:id/rating',
        'POST /trades/:id/rate',
        'POST /ratings/:id/respond',
        'GET /passports/:slug/relationship',
        'PUT /passports/:slug/block',
        'DELETE /passports/:slug/block',
        'POST /passports/:slug/report',
      ].sort(),
    );
  });

  /* The page a stranger opens from a WhatsApp link: no account, so it counts per address. */
  it('serves the passport and its ratings to anyone, rate limited per address', () => {
    for (const path of ['/passports/:slug', '/passports/:slug/ratings']) {
      const route = find('get', path);
      expect(route?.scope).toBe('PUBLIC');
      expect(route?.rateLimit?.by).toEqual(['ip']);
    }
  });

  it('paginates every list', () => {
    expect(find('get', '/passports/:slug/ratings')?.paginated).toBe('cursor');
    expect(find('get', '/me/passport/ratings')?.paginated).toBe('cursor');
  });

  it('needs a signed-in person for everything that is theirs or that changes something', () => {
    for (const [method, path] of [
      ['get', '/me/passport'],
      // Not a formality: this read answers with the other party's name, the comment they left and
      // which side of the trade the caller is on. PUBLIC would hand all of it to anyone holding a
      // trade uuid, and every other assertion in this file would stay green.
      ['get', '/trades/:id/rating'],
      ['post', '/trades/:id/rate'],
      ['post', '/ratings/:id/respond'],
      ['put', '/passports/:slug/block'],
      ['delete', '/passports/:slug/block'],
      ['post', '/passports/:slug/report'],
    ] as const) {
      expect(find(method, path)?.scope).toBe('CONSUMER');
    }
  });

  it('limits reports harder than other writes', () => {
    const report = find('post', '/passports/:slug/report')?.rateLimit;
    const rate = find('post', '/trades/:id/rate')?.rateLimit;
    expect(report?.points).toBeLessThan(rate?.points ?? 0);
  });
});

describe('what the routes accept', () => {
  it('stores a blank comment as none', () => {
    expect(rateBody.parse({ stars: 4, comment: '   ' }).comment).toBeNull();
    expect(rateBody.parse({ stars: 4 }).comment).toBeNull();
    expect(rateBody.parse({ stars: 4, comment: ' ok ' }).comment).toBe('ok');
  });

  it('takes a slug that looks like a username and nothing that could be a path', () => {
    expect(slugParams.safeParse({ slug: 'techedge-ng' }).success).toBe(true);
    expect(slugParams.safeParse({ slug: 'Ada.O_1' }).success).toBe(true);
    expect(slugParams.safeParse({ slug: '../etc' }).success).toBe(false);
    expect(slugParams.safeParse({ slug: '' }).success).toBe(false);
  });

  it('takes one to five stars and no other field', () => {
    expect(rateBody.safeParse({ stars: 5 }).success).toBe(true);
    expect(rateBody.safeParse({ stars: 0 }).success).toBe(false);
    expect(rateBody.safeParse({ stars: 6 }).success).toBe(false);
    expect(rateBody.safeParse({ stars: 4.5 }).success).toBe(false);
    // A score is never something a caller supplies (M12 D1).
    expect(rateBody.safeParse({ stars: 4, score: 100 }).success).toBe(false);
  });

  it('takes one of the three drawn report reasons', () => {
    expect(reportBody.safeParse({ reason: 'IMPERSONATION' }).success).toBe(true);
    expect(reportBody.safeParse({ reason: 'BLOCK' }).success).toBe(false);
  });

  /* The passport is public, so its response schema is the allow-list of what a stranger can learn. */
  it('lets a passport carry no contact or identity detail', () => {
    expect(Object.keys(passportResponse.shape).sort()).toEqual(
      [
        'badges',
        'displayName',
        'kind',
        'memberSince',
        'merchant',
        'publicId',
        'score',
        'slug',
        'stats',
        'username',
        'verificationLevel',
      ].sort(),
    );
  });
});
