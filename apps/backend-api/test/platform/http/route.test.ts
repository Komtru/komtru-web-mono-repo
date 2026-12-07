import { paginatedSchema, pagedSchema } from '@komtru/shared-types';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { assertRouteInvariants, defineRoute, isCollectionSchema } from '../../../src/platform/http/route.js';

const item = z.object({ id: z.uuid() });
const ok = { ok: z.boolean() };

const getCollection = (overrides = {}) =>
  defineRoute({
    method: 'get',
    path: '/trades',
    scope: 'CONSUMER',
    summary: 'List trades',
    schema: { response: paginatedSchema(item) },
    handler: () => Promise.resolve({ items: [], nextCursor: null }),
    ...overrides,
  });

const postRoute = (overrides = {}) =>
  defineRoute({
    method: 'post',
    path: '/trades',
    scope: 'CONSUMER',
    summary: 'Open a trade',
    schema: { body: z.object(ok), response: item },
    handler: () => Promise.resolve({ id: '0199a2b3-c4d5-7e6f-8a9b-0c1d2e3f4a5b' }),
    ...overrides,
  });

describe('isCollectionSchema', () => {
  it.each([
    ['a cursor page', paginatedSchema(item)],
    ['a numbered page', pagedSchema(item)],
    ['a bare array', z.array(item)],
    // A collection must stay recognisable however it is dressed, or the pagination invariant is
    // one `.transform()` away from being optional.
    ['a transformed page', paginatedSchema(item).transform((page) => page)],
    ['a readonly page', paginatedSchema(item).readonly()],
    ['a lazy page', z.lazy(() => paginatedSchema(item))],
    ['a union with a page in it', z.union([item, paginatedSchema(item)])],
    ['a transformed array', z.array(item).transform((rows) => rows)],
    ['a page whose items are lazy', z.object({ items: z.lazy(() => z.array(item)), nextCursor: z.null() })],
  ])('is true for %s', (_label, schema) => expect(isCollectionSchema(schema as z.ZodType)).toBe(true));

  it.each([
    ['a single resource', item],
    ['a transformed single resource', item.transform((one) => one)],
    ['an object with a non-array items field', z.object({ items: z.string() })],
  ])('is false for %s', (_label, schema) => expect(isCollectionSchema(schema as z.ZodType)).toBe(false));
});

describe('assertRouteInvariants', () => {
  it('rejects a GET collection that does not declare pagination', () => {
    expect(() => assertRouteInvariants([getCollection()])).toThrow(/GET \/trades.*paginated/s);
  });

  it('accepts a GET collection that declares pagination', () => {
    expect(() => assertRouteInvariants([getCollection({ paginated: 'cursor' })])).not.toThrow();
  });

  it('rejects a mutating route with no retryable decision', () => {
    expect(() => assertRouteInvariants([postRoute()])).toThrow(/POST \/trades.*retryable/s);
  });

  it.each([true, false])('accepts a mutating route that decides retryable: %s', (retryable) => {
    expect(() => assertRouteInvariants([postRoute({ retryable })])).not.toThrow();
  });

  it('rejects two routes on the same method and path', () => {
    const routes = [postRoute({ retryable: true }), postRoute({ retryable: true })];
    expect(() => assertRouteInvariants(routes)).toThrow(/duplicate route POST \/trades/);
  });

  it('allows the same path on different methods', () => {
    expect(() =>
      assertRouteInvariants([postRoute({ retryable: true }), getCollection({ paginated: 'cursor' })]),
    ).not.toThrow();
  });

  it('rejects a path with parameters and no params schema', () => {
    expect(() => assertRouteInvariants([postRoute({ retryable: true, path: '/trades/:id/offers' })])).toThrow(
      /needs a params schema/,
    );
  });

  it('rejects a path that does not start with a slash', () => {
    expect(() => assertRouteInvariants([postRoute({ retryable: true, path: 'trades' })])).toThrow(
      /must start with/,
    );
  });

  it('rejects pagination on a route that does not return a collection', () => {
    expect(() =>
      assertRouteInvariants([
        defineRoute({
          method: 'get',
          path: '/trades/:id',
          scope: 'CONSUMER',
          summary: 'One trade',
          paginated: 'cursor',
          schema: { response: item },
          handler: () => Promise.resolve({ id: '0199a2b3-c4d5-7e6f-8a9b-0c1d2e3f4a5b' }),
        }),
      ]),
    ).toThrow(/does not return a collection/);
  });

  it('names every offending route, not just the first', () => {
    expect(() => assertRouteInvariants([getCollection(), postRoute()])).toThrow(
      /GET \/trades[\s\S]*POST \/trades/,
    );
  });
});

describe('assertRouteInvariants and PUBLIC routes', () => {
  it('refuses a permission on a route anyone may call', () => {
    expect(() =>
      assertRouteInvariants([
        defineRoute({
          method: 'get',
          path: '/open',
          scope: 'PUBLIC',
          permission: 'user.view',
          summary: 'Open',
          schema: { response: z.object({ ok: z.boolean() }) },
          handler: () => Promise.resolve({ ok: true }),
        }),
      ]),
    ).toThrow(/can never be checked/);
  });
});

describe('the rate-limit keys a route may declare', () => {
  const limited = (rateLimit: object) => postRoute({ retryable: false, rateLimit });

  it('refuses a route that limits by identifier but cannot find one', () => {
    expect(() =>
      assertRouteInvariants([limited({ points: 1, durationSeconds: 60, by: ['identifier'] })]),
    ).toThrow(/rate limits by identifier but provides no identifierFrom/);
  });

  it('refuses a route that limits by device but cannot find one', () => {
    expect(() =>
      assertRouteInvariants([limited({ points: 1, durationSeconds: 60, by: ['device'] })]),
    ).toThrow(/rate limits by device but provides no deviceFrom/);
  });

  it('accepts a route that supplies deviceFrom', () => {
    expect(() =>
      assertRouteInvariants([
        limited({ points: 1, durationSeconds: 60, by: ['device'], deviceFrom: () => 'fp' }),
      ]),
    ).not.toThrow();
  });

  it('accepts ip and user with no extractor, because the request already carries both', () => {
    expect(() =>
      assertRouteInvariants([limited({ points: 1, durationSeconds: 60, by: ['ip', 'user'] })]),
    ).not.toThrow();
  });
});

describe('per-key rate-limit windows', () => {
  const limited = (rateLimit: object) => postRoute({ retryable: false, rateLimit });

  it('lets a route give one key a looser budget than another (S4: 5/min/identifier + 20/min/IP)', () => {
    expect(() =>
      assertRouteInvariants([
        limited({
          points: 5,
          durationSeconds: 60,
          by: ['identifier', 'ip'],
          identifierFrom: () => 'x',
          perKey: { ip: { points: 20, durationSeconds: 60 } },
        }),
      ]),
    ).not.toThrow();
  });

  it('refuses an override for a key the route does not count', () => {
    expect(() =>
      assertRouteInvariants([
        limited({
          points: 5,
          durationSeconds: 60,
          by: ['ip'],
          perKey: { device: { points: 20, durationSeconds: 60 } },
        }),
      ]),
    ).toThrow(/overrides the budget for "device", which it does not count/);
  });
});

/**
 * The pairing that shipped broken on `/admin/disputes/:id/decide`: a route demanded a reason in a
 * field its own body schema refused to carry, so the middleware answered 400 to every client that
 * could ever call it. The route and the schema live in different files, nothing read both, and the
 * integration tests never went through the mount — so the first thing to notice was a reviewer
 * pressing "Record decision" in F-035's local walk.
 */
describe('a reason the body can actually carry', () => {
  const staffWrite = (overrides = {}) =>
    defineRoute({
      method: 'post',
      path: '/admin/disputes/:id/decide',
      scope: 'STAFF',
      adminAction: { name: 'ADMIN_DISPUTES_DECIDE_SET', reason: 'REQUIRED' },
      retryable: true,
      summary: 'Decide a dispute',
      schema: {
        params: z.object({ id: z.uuid() }),
        body: z.strictObject({ rationale: z.string() }),
        response: item,
      },
      handler: () => Promise.resolve({ id: '0199a2b3-c4d5-7e6f-8a9b-0c1d2e3f4a5b' }),
      ...overrides,
    });

  it('refuses a route whose strict body has no field for the reason it demands', () => {
    expect(() => assertRouteInvariants([staffWrite()])).toThrow(/no such field/s);
    expect(() => assertRouteInvariants([staffWrite()])).toThrow(/adminAction\.member/s);
  });

  it('accepts it once the route names the field that carries the justification', () => {
    const named = staffWrite({
      adminAction: { name: 'ADMIN_DISPUTES_DECIDE_SET', reason: 'REQUIRED', member: 'rationale' },
    });
    expect(() => assertRouteInvariants([named])).not.toThrow();
  });

  it('accepts the ordinary case, where the body simply has a `reason`', () => {
    const plain = staffWrite({
      schema: {
        params: z.object({ id: z.uuid() }),
        body: z.strictObject({ reason: z.string() }),
        response: item,
      },
    });
    expect(() => assertRouteInvariants([plain])).not.toThrow();
  });

  it('refuses a PLAIN object too, because it strips the field before the middleware reads it', () => {
    // The subtle half. `z.object` does not reject an unknown `reason`, it silently drops it, so the
    // parsed body the middleware inspects has none and the 400 is identical.
    const stripping = staffWrite({
      schema: {
        params: z.object({ id: z.uuid() }),
        body: z.object({ rationale: z.string() }),
        response: item,
      },
    });
    expect(() => assertRouteInvariants([stripping])).toThrow(/no such field/s);
  });

  it('allows a loose body, which keeps what it was not told about', () => {
    const loose = staffWrite({
      schema: {
        params: z.object({ id: z.uuid() }),
        body: z.looseObject({ rationale: z.string() }),
        response: item,
      },
    });
    expect(() => assertRouteInvariants([loose])).not.toThrow();
  });

  it('says nothing about a route that collects no reason', () => {
    const none = staffWrite({
      method: 'get',
      adminAction: { name: 'ADMIN_DISPUTES_READ', reason: 'NONE' },
      retryable: false,
      schema: { params: z.object({ id: z.uuid() }), response: item },
    });
    expect(() => assertRouteInvariants([none])).not.toThrow();
  });
});
