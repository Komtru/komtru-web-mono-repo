import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { assertRouteInvariants, type RouteContext } from '../../../src/platform/http/route.js';
import { testActor } from '../../support/actors.js';
import { testModule, testModules } from '../../support/modules.js';

describe('the park module in the registry', () => {
  it('is registered once, after the modules it reads and before notify, which subscribes to it', () => {
    const names = testModules().map((module) => module.name);
    expect(names.filter((name) => name === 'park')).toHaveLength(1);
    for (const earlier of ['identity', 'files', 'geo', 'cases', 'logistics']) {
      expect(names.indexOf(earlier), earlier).toBeLessThan(names.indexOf('park'));
    }
    expect(names.indexOf('park')).toBeLessThan(names.indexOf('notify'));
  });

  it('declares its routes, passes the platform’s route invariants, and has no queue of its own yet', () => {
    const module = testModule('park');
    expect(() => {
      assertRouteInvariants(module.routes ?? []);
    }).not.toThrow();
    expect(
      (module.routes ?? []).map((route) => `${route.method.toUpperCase()} ${route.path}`).sort(),
    ).toEqual([
      'GET /admin/park/applications',
      'GET /admin/park/applications/:id',
      'GET /admin/park/applications/:id/documents/:docType/:slot',
      'GET /admin/park/applications/count',
      'GET /admin/park/hubs',
      'GET /admin/park/hubs/:id',
      'GET /park/applications/me',
      'POST /admin/park/applications/:id/approve',
      'POST /admin/park/applications/:id/assign',
      'POST /admin/park/applications/:id/confirm-authority',
      'POST /admin/park/applications/:id/reject',
      'POST /admin/park/applications/:id/request-changes',
      'POST /admin/park/hubs/:id/change-primary',
      'POST /admin/park/hubs/:id/close',
      'POST /admin/park/hubs/:id/reinstate',
      'POST /admin/park/hubs/:id/reopen',
      'POST /admin/park/hubs/:id/reverify',
      'POST /admin/park/hubs/:id/suspend',
      'POST /admin/park/registrations',
      'POST /admin/park/registrations/:id/submit',
      'POST /park/applications/:id/resubmit',
      'POST /park/applications/:id/submit',
      'PUT /admin/park/registrations/:id',
      'PUT /park/applications/me',
    ]);
    expect(module.queues ?? []).toEqual([]);
  });

  it('gates reads on park.view and everything that changes something on park.manage, in STAFF scope', () => {
    for (const route of (testModule('park').routes ?? []).filter((r) => r.path.startsWith('/admin/'))) {
      expect(route.scope, route.path).toBe('STAFF');
      expect(route.permission, `${route.method} ${route.path}`).toBe(
        route.method === 'get' ? 'park.view' : 'park.manage',
      );
    }
    for (const route of (testModule('park').routes ?? []).filter((r) => r.path.startsWith('/park/'))) {
      expect(route.scope, route.path).toBe('CONSUMER');
    }
  });

  it('paginates both collections', () => {
    const routes = testModule('park').routes ?? [];
    for (const path of ['/admin/park/applications', '/admin/park/hubs']) {
      expect(routes.find((r) => r.path === path && r.method === 'get')?.paginated, path).toBe('page');
    }
  });

  it('makes every mutation retryable, so a flaky connection in the field can repeat it', () => {
    for (const route of (testModule('park').routes ?? []).filter((r) => r.method !== 'get')) {
      expect(route.retryable, `${route.method} ${route.path}`).toBe(true);
    }
  });

  it('refuses a request that arrives before start(), rather than reaching for a connection it has not got', async () => {
    const route = testModule('park').routes?.find((r) => r.path === '/park/applications/me');
    const ctx = { actor: testActor(randomUUID()) } as unknown as RouteContext;
    await expect((async () => route?.handler(ctx))()).rejects.toThrow(/before start\(\)/);
  });

  it('does not build custody operations or the trade integration: T-092 and T-093 are separate tickets', () => {
    const paths = (testModule('park').routes ?? []).map((route) => route.path);
    expect(paths.filter((path) => /parcel|pin|custody|coverage/.test(path))).toEqual([]);
  });
});
