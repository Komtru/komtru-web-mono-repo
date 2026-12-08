import { randomUUID } from 'node:crypto';
import type { Redis } from 'ioredis';
import { describe, expect, it } from 'vitest';
import type { Db } from '../../../src/db/index.js';
import { createParkModule } from '../../../src/modules/park/module.js';
import { createEventBus } from '../../../src/platform/events/bus.js';
import { createLogger } from '../../../src/platform/logger.js';
import type { QueueFactory } from '../../../src/platform/queue/factory.js';
import { assertRouteInvariants, type RouteContext } from '../../../src/platform/http/route.js';
import { testActor } from '../../support/actors.js';
import { registryConfig, testModule, testModules } from '../../support/modules.js';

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
      'GET /park/agent/handovers',
      'GET /park/agent/me',
      'GET /park/agent/parcels',
      'GET /park/agent/parcels/:id',
      'GET /park/agent/parcels/:id/events',
      'GET /park/applications/me',
      'GET /park/coverage',
      'GET /park/coverage/cities/:cityId/hubs',
      'GET /park/fees/cash-handling',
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
      'POST /admin/park/parcels/:id/clear-exception',
      'POST /admin/park/registrations',
      'POST /admin/park/registrations/:id/submit',
      'POST /park/agent/arrivals',
      'POST /park/agent/parcels/:id/dispatch',
      'POST /park/agent/parcels/:id/evidence',
      'POST /park/agent/parcels/:id/evidence/:fileId/finalize',
      'POST /park/agent/parcels/:id/exceptions',
      'POST /park/agent/parcels/:id/inspections',
      'POST /park/agent/parcels/:id/release',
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
    // The applicant is not a Park member yet, so their screens are CONSUMER (design §7.3)...
    for (const route of (testModule('park').routes ?? []).filter((r) =>
      r.path.startsWith('/park/applications'),
    )) {
      expect(route.scope, route.path).toBe('CONSUMER');
    }
    // ...and an agent signs in through the existing LOGISTICS door, with no fourth scope and no RBAC
    // permission: what they may do is their hub assignment's flags, checked per request (T-092).
    for (const route of (testModule('park').routes ?? []).filter((r) => r.path.startsWith('/park/agent'))) {
      expect(route.scope, route.path).toBe('LOGISTICS');
      expect(route.permission, route.path).toBeUndefined();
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

  it('subscribes and schedules under names a real bus and scheduler accept, at boot', async () => {
    // The bug this catches cost nothing to make and took the whole API down: a subscriber named
    // `park.coverage-cache.created` has two dots, the bus's SUBSCRIBER_NAME has room for one, and
    // `subscribe` throws — inside `start()`, in every process, for every request. Nothing short of
    // starting the module against a REAL bus sees it, so that is what this does.
    const defined: string[] = [];
    const queues = {
      define: (definition: { name: string }) => defined.push(definition.name),
      consume: () => {
        throw new Error('the api role defines queues, it does not consume them');
      },
    } as unknown as QueueFactory;
    const config = registryConfig();
    const bus = createEventBus({ db: {} as Db, queues, logger: createLogger(config), role: 'api' });
    const module = createParkModule();
    await module.start?.({
      db: {} as Db,
      redis: {} as Redis,
      config,
      logger: createLogger(config),
      events: bus,
      emitter: {} as never,
      queues,
    });
    // Every subscriber got a queue, and each is `events.park.<something>`.
    expect(defined.length).toBeGreaterThan(0);
    expect(defined.filter((name) => !name.startsWith('events.park.'))).toEqual([]);
    // And the schedule the worker runs hourly is declared, because a sweep nobody registered is a
    // sweep that never runs (T-093's ageing job).
    expect((module.schedules ?? []).map((job) => job.name)).toEqual(['park.custody-ageing']);
    await module.stop?.();
  });

  it('refuses a request that arrives before start(), rather than reaching for a connection it has not got', async () => {
    const route = testModule('park').routes?.find((r) => r.path === '/park/applications/me');
    const ctx = { actor: testActor(randomUUID()) } as unknown as RouteContext;
    await expect((async () => route?.handler(ctx))()).rejects.toThrow(/before start\(\)/);
  });

  it('carries its own finalize, because M20’s is out of a LOGISTICS session’s reach', () => {
    // The mount gate refuses a scope mismatch outright (a flat 403, before any handler), so a park
    // agent cannot complete an upload through the consumer route — and a custody photo that never
    // reaches READY fails every inspection. If someone ever widens the files route, THAT is the
    // thing to argue about; this assertion is here so the argument happens.
    const consumer = (testModule('files').routes ?? []).find((r) => r.path === '/files/:id/finalize');
    expect(consumer?.scope).toBe('CONSUMER');
    const agent = (testModule('park').routes ?? []).find(
      (r) => r.path === '/park/agent/parcels/:id/evidence/:fileId/finalize',
    );
    expect(agent?.scope).toBe('LOGISTICS');
  });

  it('paginates the agent collections too, including the custody timeline', () => {
    const routes = testModule('park').routes ?? [];
    for (const path of ['/park/agent/me', '/park/agent/parcels', '/park/agent/parcels/:id/events']) {
      expect(routes.find((r) => r.path === path && r.method === 'get')?.paginated, path).toBe('page');
    }
  });

  it('serves coverage to a consumer, and still hands no PIN to an agent (T-093)', () => {
    const routes = testModule('park').routes ?? [];
    // T-093 added the two coverage reads. They are CONSUMER scope: the seller at the ship step is
    // the reader, and a park agent has no use for them.
    for (const path of ['/park/coverage', '/park/coverage/cities/:cityId/hubs']) {
      expect(routes.find((route) => route.path === path)?.scope, path).toBe('CONSUMER');
    }
    // The ship step and the parties' own PIN reveal live in the trades module, over the port: there
    // is no `/park/...` route that creates a parcel or reads a PIN.
    const paths = routes.map((route) => route.path);
    expect(paths.filter((path) => /\/pins?(\/|$)/.test(path))).toEqual([]);
    expect(paths.filter((path) => /parcels$/.test(path) && path !== '/park/agent/parcels')).toEqual([]);
  });
});
