// The park module (T-090, T-091): hubs, their onboarding and lifecycle. Custody operations (T-092) and the
// trade integration (T-093) build on this schema.
//
// The composition root: the one file that binds the services to the process's connections and to the other
// modules (through `infrastructure/ports.ts`). Resolved in start(), never at import: the platform reads
// `routes` off a module BEFORE start runs, so a handler can only reach for any of this when it is called.
import type { Db } from '../../db/index.js';
import { createEncryption } from '../../platform/crypto/encryption.js';
import { createHmacHasher } from '../../platform/crypto/hmac.js';
import type { Logger } from '../../platform/logger.js';
import { defineModule, type KomtruModule, type ModuleContext } from '../../platform/module.js';
import { logisticsMemberActivated } from '../logistics/index.js';
import { parkRoutes } from './http/routes.js';
import { bindPorts } from './infrastructure/ports.js';
import { createPinBudget } from './infrastructure/redis/pin-budget.js';
import type { CustodyDeps } from './services/custody.service.js';
import type { ParkPorts } from './services/ports.js';
import { onMemberActivated } from './services/subscribers.js';

interface Runtime {
  db: Db;
  logger: Logger;
  ports: ParkPorts;
  custody: CustodyDeps;
}

export function createParkModule(): KomtruModule {
  let runtime: Runtime | undefined;
  const need = (): Runtime => {
    if (!runtime) throw new Error('park module: a request ran before start()');
    return runtime;
  };

  return defineModule({
    name: 'park',

    routes: parkRoutes({
      db: () => need().db,
      ports: () => need().ports,
      logger: () => need().logger,
      custody: () => need().custody,
    }),

    start: (ctx: ModuleContext) => {
      // T-092's PINs need both: a pepper to HMAC them with, and a key to seal the copy the rightful
      // party is shown. Neither has a default, and a park module that silently stored a PIN it could
      // not check — or could not show — would fail at a motor park, not at boot.
      if (!ctx.config.identity.hmacPepper) {
        throw new Error('IDENTITY_HMAC_PEPPER is required to build the park module');
      }
      const ports = bindPorts({
        db: ctx.db,
        config: ctx.config,
        logger: ctx.logger,
        queues: ctx.queues,
      });
      runtime = {
        db: ctx.db,
        logger: ctx.logger,
        ports,
        custody: {
          db: ctx.db,
          ports,
          hasher: createHmacHasher(ctx.config.identity.hmacPepper),
          encryption: createEncryption(ctx.config),
          pinBudget: createPinBudget({ redis: ctx.redis, logger: ctx.logger }),
        },
      };
      // Login is acceptance: the agent's first logistics sign-in activates their hub assignment.
      ctx.events.subscribe({
        name: 'park.on-member-activated',
        event: logisticsMemberActivated,
        handler: (event, tx) => onMemberActivated(tx, { memberId: event.payload.memberId }),
      });
      return Promise.resolve();
    },

    stop: () => {
      runtime = undefined;
      return Promise.resolve();
    },
  });
}

export const parkModule = createParkModule();
