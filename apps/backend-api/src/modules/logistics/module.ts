// The logistics module (T-085, T-086, T-087): companies, their POCs, the portal's team routes and
// the package pipeline.
//
// The composition root. Its connections and keys are bound in start(), never at import: the platform
// reads `routes` off a module before start runs, so a handler reaches for them only when called.
import type { Db } from '../../db/index.js';
import { createEncryption } from '../../platform/crypto/encryption.js';
import { createHmacHasher } from '../../platform/crypto/hmac.js';
import { defineModule, type KomtruModule, type ModuleContext } from '../../platform/module.js';
import { applyDeliverySignalIn } from '../trades/index.js';
import type { SocketGateway } from '../socket/index.js';
import { logisticsPackageDelivered, logisticsPackageStatusChanged } from './domain/events.js';
import { logisticsRoutes } from './http/routes.js';
import { subscribeToIdentity } from './infrastructure/identityListener.js';
import { PACKAGE_ROOM_PREFIX, packagePushHandler, packageRoomAuthorizer } from './infrastructure/realtime.js';
import type { LogisticsCrypto } from './services/member.service.js';

interface Runtime {
  db: Db;
  crypto: LogisticsCrypto;
}

export interface LogisticsModuleOptions {
  /**
   * The socket gateway, taken as a port rather than reached for (the trust and trades precedent).
   * It arrives from `createModules`, which builds the socket module first. Absent in a process
   * built without sockets, where a package move simply produces no push and the portal's 30-second
   * poll is what keeps it current.
   */
  gateway?: SocketGateway;
}

export function createLogisticsModule(options: LogisticsModuleOptions = {}): KomtruModule {
  let runtime: Runtime | undefined;
  const need = (): Runtime => {
    if (!runtime) throw new Error('logistics module: a request or job ran before start()');
    return runtime;
  };

  return defineModule({
    name: 'logistics',

    routes: logisticsRoutes({ db: () => need().db, crypto: () => need().crypto }),

    start: (ctx: ModuleContext) => {
      // Both fail here, naming their variable, rather than at the first invitation: an invitation's
      // address can only be stored hashed and sealed.
      const pepper = ctx.config.identity.hmacPepper;
      if (!pepper) throw new Error('IDENTITY_HMAC_PEPPER is required to start the logistics module');
      runtime = {
        db: ctx.db,
        crypto: { hasher: createHmacHasher(pepper), encryption: createEncryption(ctx.config) },
      };
      subscribeToIdentity(ctx.events, () => need().crypto.hasher);

      // T-087: the parcel reached the buyer. The trades module's one delivery-signal consumer
      // decides what that means to the trade (M7 §6) — PARTNER_PORTAL is a trusted source, so it
      // normally moves SHIPPED -> INSPECTION and starts the inspection clock, but that is
      // `decideDeliverySignal`'s judgement from the trade's own status, not an assumption made
      // here. In the event's own transaction, so the signal and the claim on the event commit
      // together; the signal is deduplicated on its package reference, so a redelivered event is a
      // DUPLICATE rather than a second transition.
      //
      // Every subscriber name below has EXACTLY ONE dot, which is what the bus's `SUBSCRIBER_NAME`
      // pattern allows. `subscribe()` throws inside `start()`, so a second dot is not a failing
      // unit test — it is every API and worker process refusing to boot.
      ctx.events.subscribe({
        name: 'logistics.on-package-delivered',
        event: logisticsPackageDelivered,
        handler: async ({ payload }, tx) => {
          const outcome = await applyDeliverySignalIn(tx, () => new Date(), payload);
          if (outcome.outcome === 'REJECTED') {
            ctx.logger.warn(
              { packageId: payload.packageId, tradeId: payload.tradeId, why: outcome.why },
              'logistics: delivery signal not applied to the trade',
            );
          }
        },
      });

      // T-162: who may watch `company:<companyId>`, and a push for every move of a pipeline. The
      // authorizer is registered at start, so a process that never starts the module (a migration
      // run) never claims the prefix; a second claim is a boot failure by design.
      if (options.gateway) {
        const gateway = options.gateway;
        gateway.registerRoomAuthorizer(PACKAGE_ROOM_PREFIX, packageRoomAuthorizer());
        const push = packagePushHandler(gateway, ctx.logger);
        ctx.events.subscribe({
          name: 'logistics.push-package-change',
          event: logisticsPackageStatusChanged,
          handler: (envelope) => {
            push(envelope);
            return Promise.resolve();
          },
        });
      }
      return Promise.resolve();
    },

    stop: () => {
      runtime = undefined;
      return Promise.resolve();
    },
  });
}

export const logisticsModule = createLogisticsModule();
