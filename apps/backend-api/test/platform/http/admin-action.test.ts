// T-103's half of the route registry: every admin route is logged, and a mutating one carries a
// reason. The acceptance criterion is "a registry test fails if an admin route opts out", and this
// is that test — it runs against `assertRouteInvariants`, which `mountRoutes` calls at boot, so
// the failure mode is a process that will not start rather than a gap nobody notices.
import { paginatedSchema } from '@komtru/shared-types';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { assertRouteInvariants, defineRoute } from '../../../src/platform/http/route.js';

const item = z.object({ id: z.uuid() });

const staffRead = (overrides = {}) =>
  defineRoute({
    method: 'get',
    path: '/admin/users',
    scope: 'STAFF',
    summary: 'Search users',
    adminAction: { name: 'ADMIN_USER_SEARCH', reason: 'NONE' },
    paginated: 'page',
    schema: { response: paginatedSchema(item) },
    handler: () => Promise.resolve({ items: [], nextCursor: null }),
    ...overrides,
  });

const staffWrite = (overrides = {}) =>
  defineRoute({
    method: 'post',
    path: '/admin/users/:id/roles',
    scope: 'STAFF',
    summary: 'Grant a role',
    adminAction: { name: 'ADMIN_ROLE_GRANTED', reason: 'REQUIRED' },
    retryable: false,
    schema: { params: z.object({ id: z.uuid() }), response: item },
    handler: () => Promise.resolve({ id: '0199a2b3-c4d5-7e6f-8a9b-0c1d2e3f4a5b' }),
    ...overrides,
  });

const problems = (routes: ReturnType<typeof defineRoute>[]): string => {
  try {
    assertRouteInvariants(routes);
    return '';
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
};

describe('every admin route declares what it writes to the action log', () => {
  it('accepts a staff route that declares its action', () => {
    expect(problems([staffRead(), staffWrite()])).toBe('');
  });

  // The whole point. A route added without thinking about the log is the failure this prevents,
  // so the default is not "log it quietly" — it is "the process does not start".
  it('refuses a staff route that declares none', () => {
    const undeclared = staffRead({ adminAction: undefined });
    expect(problems([undeclared])).toMatch(/GET \/admin\/users.*adminAction/s);
  });

  it('refuses a mutating staff route that asks for no reason and does not say why', () => {
    const unreasoned = staffWrite({ adminAction: { name: 'ADMIN_ROLE_GRANTED', reason: 'NONE' } });
    expect(problems([unreasoned])).toMatch(/reason: 'REQUIRED'/);
  });

  // The opt-out exists because the admin surface predates this log: forcing a reason onto every
  // route that already ships would 422 a console that is live. It has to be WRITTEN DOWN, though,
  // at the route, so it reads as the debt it is rather than as a decision somebody made.
  it('accepts a mutating staff route that says why it collects none', () => {
    const excused = staffWrite({
      adminAction: { name: 'ADMIN_ROLE_GRANTED', reason: 'NONE', because: 'predates T-103' },
    });
    expect(problems([excused])).toBe('');
  });

  // A read may legitimately have no reason to give — but it is still logged. "Who looked at whose
  // record" is the question an audited reveal exists to answer, and a log of writes cannot answer it.
  it('accepts a read that asks for no reason, and logs it all the same', () => {
    expect(problems([staffRead()])).toBe('');
    expect(staffRead().adminAction).toEqual({ name: 'ADMIN_USER_SEARCH', reason: 'NONE' });
  });

  it('refuses a read that collects a reason it has no body to carry one in', () => {
    const odd = staffRead({ adminAction: { name: 'ADMIN_USER_SEARCH', reason: 'REQUIRED' } });
    expect(problems([odd])).toMatch(/cannot collect a reason/);
    // 'OPTIONAL' is refused on a read for the same reason: there is still no body to read from.
    const alsoOdd = staffRead({ adminAction: { name: 'ADMIN_USER_SEARCH', reason: 'OPTIONAL' } });
    expect(problems([alsoOdd])).toMatch(/cannot collect a reason/);
  });

  // 'OPTIONAL' records a reason the caller gives without refusing one who gives none. It exists
  // for a route whose handler has always taken the reason optionally, so it is as much an opt-out
  // from the M14 default as 'NONE' is, and the registry asks for the same written justification.
  it('treats a mutating OPTIONAL route as an opt-out that has to justify itself', () => {
    const bare = staffWrite({ adminAction: { name: 'ADMIN_GEO_ADD', reason: 'OPTIONAL' } });
    expect(problems([bare])).toMatch(/says in "because" why it does not/);

    const justified = staffWrite({
      adminAction: { name: 'ADMIN_GEO_ADD', reason: 'OPTIONAL', because: 'T-046 took it optionally.' },
    });
    expect(problems([justified])).toBe('');
  });

  // The declaration is meaningless anywhere else: nothing outside a STAFF route writes this log,
  // so one on a consumer route reads as a control and is not one — the same reasoning the registry
  // already applies to a permission on a PUBLIC route.
  it('refuses the declaration on a route that is not staff-scoped', () => {
    const consumer = staffWrite({ scope: 'CONSUMER', path: '/trades' });
    expect(problems([consumer])).toMatch(/not a STAFF route/);
  });

  it('names every offending route rather than stopping at the first', () => {
    const message = problems([
      staffRead({ adminAction: undefined }),
      staffWrite({ path: '/admin/hubs/:id/suspend', adminAction: undefined }),
    ]);
    expect(message).toMatch(/\/admin\/users/);
    expect(message).toMatch(/\/admin\/hubs\/:id\/suspend/);
  });
});
