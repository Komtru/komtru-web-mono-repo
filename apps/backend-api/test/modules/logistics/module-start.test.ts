// The logistics module, started against a REAL event bus and a real room registry.
//
// Why this file exists: `EventBus.subscribe()` validates a subscriber name against
// `/^[a-z][a-z0-9_]*\.[a-z][a-z0-9-]*$/` — exactly one dot — and **throws**. That throw happens
// inside `start()`, which runs at boot in every API and worker process, so a name with two dots is
// not a failing unit test: it is a fleet that will not start. The Park module shipped four of them
// and only a suite that boots a real bus caught it.
//
// The bus and the authorizer registry here are the production ones. Only the things they talk to —
// BullMQ, Postgres, socket.io — are stubs, because none of them is consulted at subscribe time and
// none of them is what the name rule lives in.
import { describe, expect, it, vi } from 'vitest';
import type { Db } from '../../../src/db/index.js';
import { createLogisticsModule } from '../../../src/modules/logistics/index.js';
import { PACKAGE_ROOM_PREFIX } from '../../../src/modules/logistics/infrastructure/realtime.js';
import type { RoomAuthorizer, SocketGateway } from '../../../src/modules/socket/index.js';
import { createAuthorizerRegistry } from '../../../src/modules/socket/services/authorizers.js';
import { createEventBus, queueFor } from '../../../src/platform/events/bus.js';
import { createInProcessEmitter } from '../../../src/platform/events/index.js';
import type { QueueDefinition, QueueFactory } from '../../../src/platform/queue/factory.js';
import type { ModuleContext } from '../../../src/platform/module.js';
import { createLogger } from '../../../src/platform/logger.js';
import { registryConfig } from '../../support/modules.js';

const logger = createLogger({ log: { level: 'silent' } } as never);

/** Records the queues the bus defines; defining one needs no Redis, and nothing here consumes. */
function recordingQueues(): QueueFactory & { defined: string[] } {
  const defined: string[] = [];
  return {
    defined,
    define: (definition: QueueDefinition<never>) => {
      defined.push(definition.name);
    },
    producer: () => {
      throw new Error('module-start: nothing should produce at start()');
    },
    consume: () => {
      throw new Error('module-start: this is the api role, which consumes nothing');
    },
    run: () => undefined,
    close: () => Promise.resolve(),
  } as QueueFactory & { defined: string[] };
}

function startContext(gateway?: SocketGateway) {
  const queues = recordingQueues();
  const db = {} as Db;
  const events = createEventBus({ db, queues, logger, role: 'api' });
  const ctx: ModuleContext = {
    queues,
    events,
    emitter: createInProcessEmitter(logger),
    db,
    config: registryConfig(),
    logger,
    redis: {} as never,
  };
  return { ctx, queues, events, gateway };
}

describe('the logistics module starts (T-087)', () => {
  it('registers every subscriber on a real bus, which is where a bad name throws', async () => {
    const { ctx, queues } = startContext();
    await expect(createLogisticsModule().start?.(ctx)).resolves.toBeUndefined();
    // The two T-086 contact listeners plus T-087's delivery handler. Without a gateway there is no
    // push subscriber, which is the point of it being optional.
    expect(queues.defined).toEqual(expect.arrayContaining([queueFor('logistics.on-package-delivered')]));
  });

  it('subscribes the package push and claims the room prefix when a gateway is wired', async () => {
    const authorizers = createAuthorizerRegistry(logger);
    const gateway = {
      emitToUser: vi.fn(),
      emitToRoom: vi.fn(),
      registerRoomAuthorizer: (prefix: string, authorizer: RoomAuthorizer) => {
        authorizers.register(prefix, authorizer);
      },
      disconnectUser: vi.fn(),
      connectionCount: () => 0,
    } as unknown as SocketGateway;

    const { ctx, queues } = startContext();
    await createLogisticsModule({ gateway }).start?.(ctx);

    expect(queues.defined).toContain(queueFor('logistics.push-package-change'));

    // A reserved prefix (`logistics` IS a session scope, so it could not have been used) or a
    // second claim is a boot failure by design. Asking the real registry to authorise a join is
    // what proves our prefix was taken, and by our authorizer.
    const mine = 'bb1f5f3a-0000-4000-8000-000000000001';
    const theirs = 'bb1f5f3a-0000-4000-8000-000000000002';
    const join = (companyId: string | null, id: string, scope = 'LOGISTICS') =>
      authorizers.authorize({
        userId: 'cc1f5f3a-0000-4000-8000-000000000001',
        scope: scope as never,
        principal: {
          companyMembership: companyId === null ? null : { companyId, role: 'OPERATOR' },
          scope,
        } as never,
        prefix: PACKAGE_ROOM_PREFIX,
        id,
      });

    await expect(join(mine, mine)).resolves.toBe(true);
    // Every refusal that matters, through the registry a real handshake uses.
    await expect(join(mine, theirs)).resolves.toBe(false);
    await expect(join(null, mine)).resolves.toBe(false);
    await expect(join(mine, mine, 'STAFF')).resolves.toBe(false);
    await expect(join(mine, mine, 'CONSUMER')).resolves.toBe(false);
    await expect(join(mine, 'not-a-uuid')).resolves.toBe(false);
  });

  it('names every one of its subscribers with exactly one dot', async () => {
    const { ctx, queues } = startContext();
    const gateway = {
      emitToUser: vi.fn(),
      emitToRoom: vi.fn(),
      registerRoomAuthorizer: vi.fn(),
      disconnectUser: vi.fn(),
      connectionCount: () => 0,
    } as unknown as SocketGateway;
    await createLogisticsModule({ gateway }).start?.(ctx);

    const subscribers = queues.defined.map((queue) => queue.replace(/^events\./, ''));
    expect(subscribers.length).toBeGreaterThan(0);
    for (const name of subscribers) {
      expect(
        [...name].filter((character) => character === '.'),
        name,
      ).toHaveLength(1);
      expect(name, name).toMatch(/^[a-z][a-z0-9_]*\.[a-z][a-z0-9-]*$/);
      expect(name.startsWith('logistics.'), name).toBe(true);
    }
  });

  it('refuses to start without the HMAC pepper, naming the variable', () => {
    const { ctx } = startContext();
    const withoutPepper: ModuleContext = {
      ...ctx,
      config: { ...ctx.config, identity: { ...ctx.config.identity, hmacPepper: undefined } },
    };
    // Synchronously, before a single subscriber is registered: the process fails at boot naming
    // the variable rather than at the first invitation.
    expect(() => createLogisticsModule().start?.(withoutPepper)).toThrow(/IDENTITY_HMAC_PEPPER/);
  });
});
