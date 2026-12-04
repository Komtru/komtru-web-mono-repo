// The park module (T-090, T-091): hubs, their onboarding and lifecycle. Custody operations (T-092)
// and the trade integration (T-093) build on this schema.
//
// The composition root: the one file that binds the services to the process's connections and to the
// other modules (through `infrastructure/ports.ts`). Resolved in start(), never at import: the
// platform reads `routes` off a module BEFORE start runs, so a handler can only reach for any of this
// when it is called.
import type { Db } from '../../db/index.js';
import { createEncryption } from '../../platform/crypto/encryption.js';
import { createHmacHasher } from '../../platform/crypto/hmac.js';
import type { Logger } from '../../platform/logger.js';
import { defineModule, type KomtruModule, type ModuleContext } from '../../platform/module.js';
import { createConfigAccessor } from '../config/index.js';
import { logisticsMemberActivated } from '../logistics/index.js';
import { parkRoutes } from './http/routes.js';
import { bindPorts } from './infrastructure/ports.js';
import { createCoverageCache } from './infrastructure/redis/coverage-cache.js';
import { createPinBudget } from './infrastructure/redis/pin-budget.js';
import { ageingJob } from './jobs/ageing.job.js';
import {
  parkHubActivated,
  parkHubCreated,
  parkHubLifecycleChanged,
  parkHubSuspended,
  parkParcelException,
  parkParcelExceptionCleared,
  parkParcelReceived,
  parkParcelReleased,
} from './domain/events.js';
import type { CoverageDeps } from './services/coverage.service.js';
import { invalidateCity, invalidateHub } from './services/coverage.service.js';
import type { CustodyDeps } from './services/custody.service.js';
import { openRedirectionCases } from './services/parcel.service.js';
import type { ParkPorts } from './services/ports.js';
import { onMemberActivated } from './services/subscribers.js';
import {
  onParcelException,
  onParcelExceptionCleared,
  onParcelReceived,
  onParcelReleased,
} from './services/tradeLink.js';

interface Runtime {
  db: Db;
  logger: Logger;
  ports: ParkPorts;
  custody: CustodyDeps;
  coverage: CoverageDeps;
  ageingHours: () => Promise<number>;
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
      coverage: () => need().coverage,
    }),

    schedules: [
      ageingJob(() => ({
        db: need().db,
        ageingHours: need().ageingHours,
        now: () => new Date(),
      })),
    ],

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
      const accessor = createConfigAccessor(ctx.db, ctx.redis, ctx.logger);
      const coverage: CoverageDeps = {
        db: ctx.db,
        cache: createCoverageCache({ redis: ctx.redis, logger: ctx.logger }),
      };
      runtime = {
        db: ctx.db,
        logger: ctx.logger,
        ports,
        coverage,
        ageingHours: () => accessor.getInteger('park', 'custody_ageing_hours'),
        custody: {
          db: ctx.db,
          ports,
          hasher: createHmacHasher(ctx.config.identity.hmacPepper),
          encryption: createEncryption(ctx.config),
          pinBudget: createPinBudget({ redis: ctx.redis, logger: ctx.logger }),
        },
      };
      // Login is acceptance: the agent's first logistics sign-in activates their hub assignment.
      //
      // And coverage follows it. A hub whose only release-capable agent had not signed in yet was not
      // serviceable, and is from this update onwards (§7.8 counts ACTIVE assignments), so each hub the
      // activation touched forgets its city. Without this the ship step tells a seller Park does not
      // serve their city for up to the cache's 300 seconds after the hub became able to serve it.
      //
      // The forget is returned as after-commit work, not done inline: the activation is written by
      // THIS transaction, so a forget before the commit lets the next reader miss, ask a database
      // that cannot see the row yet, and cache the stale "no" all over again.
      ctx.events.subscribe({
        name: 'park.on-member-activated',
        event: logisticsMemberActivated,
        handler: async (event, tx) => {
          const hubIds = await onMemberActivated(tx, { memberId: event.payload.memberId });
          if (hubIds.length === 0) return;
          return async () => {
            for (const hubId of hubIds) await invalidateHub(coverage, hubId);
          };
        },
      });

      // --- T-093: what a custody event means to the trade behind the parcel --------------------
      //
      // Each handler runs in the event's own transaction, so the trade's change and the claim on the
      // event commit together, and each is safe to receive twice (see services/tradeLink.ts).

      ctx.events.subscribe({
        name: 'park.ship-trade-on-dropoff',
        event: parkParcelReceived,
        handler: async ({ payload }, tx) => {
          const outcome = await onParcelReceived(tx, payload);
          if (outcome === 'NOT_FUNDED' || outcome === 'UNKNOWN_TRADE') {
            // The parcel really is at the hub, so refusing the event would not undo it. A person has
            // to look: the trade moved on, or was refunded while the seller was at the counter.
            ctx.logger.warn(
              { tradeId: payload.tradeId, parcelId: payload.parcelId, outcome },
              'park: a drop-off did not ship its trade',
            );
          }
        },
      });

      ctx.events.subscribe({
        name: 'park.signal-delivery-on-release',
        event: parkParcelReleased,
        handler: async ({ payload }, tx) => {
          const outcome = await onParcelReleased(tx, () => new Date(), payload);
          if (outcome.outcome === 'REJECTED') {
            ctx.logger.warn(
              { tradeId: payload.tradeId, parcelId: payload.parcelId, why: outcome.why },
              'park: a release was not accepted as a delivery signal',
            );
          }
        },
      });

      ctx.events.subscribe({
        name: 'park.hold-trade-on-exception',
        event: parkParcelException,
        handler: async ({ payload }, tx) => {
          const outcome = await onParcelException(tx, payload);
          if (outcome === 'UNKNOWN_TRADE') {
            ctx.logger.error(
              { tradeId: payload.tradeId, parcelId: payload.parcelId },
              'park: a frozen parcel points at no trade',
            );
          }
        },
      });

      ctx.events.subscribe({
        name: 'park.lift-hold-on-exception-cleared',
        event: parkParcelExceptionCleared,
        handler: async ({ payload }, tx) => {
          await onParcelExceptionCleared(tx, payload);
        },
      });

      // --- T-093: coverage follows the hubs ----------------------------------------------------
      //
      // A cached "Park serves Jos" has to stop being true the moment the Jos hub is suspended or
      // closed, so every hub event forgets its city. Each event carries the city, which is why none
      // of these needs a read.
      //
      // One name per subscriber, in the bus's own shape (`module.on-thing-happened`, ONE dot): the
      // name is a BullMQ queue and a `processed_events` key, and the bus refuses anything else at
      // subscribe time — which is at boot, in every process.

      const forgetCity = async ({ payload }: { payload: { cityId: string } }): Promise<void> => {
        await invalidateCity(coverage, payload.cityId);
      };
      ctx.events.subscribe({
        name: 'park.forget-coverage-on-hub-created',
        event: parkHubCreated,
        handler: forgetCity,
      });
      ctx.events.subscribe({
        name: 'park.forget-coverage-on-hub-activated',
        event: parkHubActivated,
        handler: forgetCity,
      });
      ctx.events.subscribe({
        name: 'park.forget-coverage-on-hub-suspended',
        event: parkHubSuspended,
        handler: forgetCity,
      });
      ctx.events.subscribe({
        name: 'park.forget-coverage-on-hub-change',
        event: parkHubLifecycleChanged,
        handler: forgetCity,
      });

      // A hub that stops serving with parcels on their way to it: one redirection case per parcel, so
      // TrustOps decides each buyer's answer rather than one case standing for all of them.
      ctx.events.subscribe({
        name: 'park.redirect-on-suspension',
        event: parkHubSuspended,
        handler: async ({ payload }, tx) => {
          const affected = await openRedirectionCases(tx, {
            hubId: payload.hubId,
            reason: `Hub ${payload.code} suspended: ${payload.reason}`,
          });
          if (affected > 0) {
            ctx.logger.warn({ hubId: payload.hubId, affected }, 'park: parcels need redirecting');
          }
        },
      });

      ctx.events.subscribe({
        name: 'park.redirect-on-close',
        event: parkHubLifecycleChanged,
        handler: async ({ payload }, tx) => {
          if (payload.action !== 'CLOSED') return;
          const affected = await openRedirectionCases(tx, {
            hubId: payload.hubId,
            reason: `Hub ${payload.code} closed: ${payload.reason}`,
          });
          if (affected > 0) {
            ctx.logger.warn({ hubId: payload.hubId, affected }, 'park: parcels need redirecting');
          }
        },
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
