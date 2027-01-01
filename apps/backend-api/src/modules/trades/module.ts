// The trades module's runtime (T-061): its routes, and the two subscribers that answer an invitation
// being claimed or expiring. The state machine, gates and tables are in the barrel; this is what
// needs the process's connections, so it is built by the registry rather than at import.
import {
  identityPartyInvitationClaimedEvent,
  identityPartyInvitationExpiredEvent,
} from '../identity/index.js';
import { createLookupBudget } from '../identity/index.js';
import { getCitiesByIds } from '../geo/index.js';
import { createEncryption } from '../../platform/crypto/encryption.js';
import { createHmacHasher } from '../../platform/crypto/hmac.js';
import { ApiError } from '../../platform/errors.js';
import { defineModule, type KomtruModule, type ModuleContext } from '../../platform/module.js';
import type { Db } from '../../db/index.js';
import type { Redis } from 'ioredis';
import type { AppConfig } from '../../config/env.js';
import type { Logger } from '../../platform/logger.js';
import { createConfigAccessor } from '../config/index.js';
import type { SocketGateway } from '../socket/index.js';
import { tradeStateChangedEvent } from './domain/events.js';
import { cancellationRoutes } from './http/cancellation.routes.js';
import { fulfilmentRoutes } from './http/fulfilment.routes.js';
import { evidenceRoutes } from './http/evidence.routes.js';
import { inspectionRoutes } from './http/inspection.routes.js';
import { tradeRoutes } from './http/trade.routes.js';
import { viewerRoutes } from './http/viewer.routes.js';
import { deliveryDeadlineJob } from './jobs/deliveryDeadline.job.js';
import { fundingDeadlineJob } from './jobs/fundingDeadline.job.js';
import { graceDeadlineJob } from './jobs/graceDeadline.job.js';
import { inspectionDeadlineJob } from './jobs/inspectionDeadline.job.js';
import { inspectionReminderJob } from './jobs/inspectionReminder.job.js';
import {
  DISPUTE_REFUND_REASON,
  ledgerEscrowFundedEvent,
  ledgerEscrowRefundedEvent,
  ledgerEscrowReleasedEvent,
} from './domain/ledgerEvents.js';
import { lapsePendingCancellation, refundTrade } from './services/cancellation.service.js';
import { openDeliveryDeadline } from './services/deadline.service.js';
import { fundTrade } from './services/funding.service.js';
import { settleTrade } from './services/inspectionDeadline.service.js';
import {
  postgresFileProgress,
  postgresGrantEvidenceAccess,
  type EvidenceDeps,
} from './services/evidencePorts.js';
import { noDisputes, type InspectionDeps } from './services/inspectionPorts.js';
import { noLogisticsCompanies, noParkCoverage, type FulfilmentDeps } from './services/fulfilmentPorts.js';
import {
  postgresGrantProofAccess,
  postgresCounterpartyDisplays,
  postgresProofFiles,
  postgresRevokeProofAccess,
  postgresStandards,
  casualSellLimit,
  snapshotFees,
  type TradeDeps,
} from './services/ports.js';
import type { ListingTradePort } from './services/ports.js';
import {
  TRADE_PUSHES,
  TRADE_ROOM_PREFIX,
  postgresTradeParties,
  pushHandler,
  tradeRoomAuthorizer,
} from './infrastructure/realtime.js';
import { configureTradeAppOrigin } from './infrastructure/notifications.js';
import { claimTradeInvitation, expireTradeInvitation } from './services/proposal.service.js';

export interface TradesModuleOptions {
  db: Db;
  redis: Redis;
  config: AppConfig;
  logger: Logger;
  /**
   * The socket gateway, taken as a port rather than reached for (the trust module's precedent). It
   * arrives from `createModules`, which builds the socket module first. Pushes are decided in the
   * worker and cross to whichever API instance holds a socket over the Redis adapter.
   */
  gateway: SocketGateway;
  /**
   * Signed avatar URLs for a batch of users, from identity's `resolveAvatarUrls` over the files module
   * (wired by `createModules`). Absent in a process with no files wiring, where every avatar is null.
   */
  avatarUrls?: (userIds: string[]) => Promise<Map<string, string | null>>;
  /**
   * Is there an open dispute on this trade? Wired by `createModules` from the disputes module's
   * barrel (T-080), which is what closes the `noDisputes` seam below. Absent in a process with no
   * disputes wiring, where the answer is no and the trade's own status is the only guard.
   */
  hasOpenDispute?: InspectionDeps['disputes']['hasOpenDispute'];
  /** I4: a person's block on another stops that one's proposals reaching them. Wired from reputation. */
  isBlockedBy?: TradeDeps['isBlockedBy'];
  /** M13: a trade hold or a freeze stops a person sending or accepting a proposal. Wired from risk. */
  isTradeRestricted?: TradeDeps['isTradeRestricted'];
  /** M5's listing lookup, stock reservation and refund release, wired by createModules. */
  listingStock?: ListingTradePort;
  /**
   * T-093: Park's coverage, parcel creation and handover reads. Wired by `createModules` from the
   * park module's barrel, because trades cannot import park (park imports trades). Absent in a
   * process built without park, where `noParkCoverage` truthfully reports no coverage.
   */
  park?: FulfilmentDeps['park'];
  /**
   * T-087: the courier companies the ship step may offer, and the package a seller's choice
   * creates. Wired by `createModules` from the logistics module's barrel, because trades cannot
   * import logistics (logistics imports trades). Absent in a process built without logistics,
   * where `noLogisticsCompanies` truthfully reports none.
   */
  logistics?: FulfilmentDeps['logistics'];
}

export function buildTradeDeps({
  db,
  redis,
  config,
  logger,
  avatarUrls,
  isBlockedBy,
  isTradeRestricted,
  listingStock,
}: Omit<TradesModuleOptions, 'gateway'>): TradeDeps {
  if (!config.identity.hmacPepper)
    throw new Error('IDENTITY_HMAC_PEPPER is required to build the trades module');
  const accessor = createConfigAccessor(db, redis, logger);
  return {
    db,
    cities: getCitiesByIds,
    party: { db, budget: createLookupBudget({ redis, logger }) },
    invitations: {
      db,
      hasher: createHmacHasher(config.identity.hmacPepper),
      encryption: createEncryption(config),
      logger,
    },
    standards: postgresStandards(db),
    proofFiles: postgresProofFiles(),
    grantProofAccess: postgresGrantProofAccess(db),
    revokeProofAccess: postgresRevokeProofAccess(db),
    snapshotFees,
    sellLimit: casualSellLimit,
    graceHours: () => accessor.getInteger('trades', 'unconfirmed_delivery_grace_hours'),
    paymentDeadlineHours: () => accessor.getInteger('trades', 'payment_deadline_hours'),
    now: () => new Date(),
    displays: postgresCounterpartyDisplays(avatarUrls ?? (() => Promise.resolve(new Map()))),
    ...(listingStock ? { listing: listingStock } : {}),
    ...(isBlockedBy ? { isBlockedBy } : {}),
    ...(isTradeRestricted ? { isTradeRestricted } : {}),
  };
}

/**
 * Fulfilment's ports. Both seams are closed — T-093 for park, T-087 for logistics — and
 * `createModules` passes the real port for each. A process built without one keeps its fallback
 * (`noParkCoverage`, `noLogisticsCompanies`), which reports no coverage and no companies: the
 * truthful answer there, not a placeholder.
 */
export function buildFulfilmentDeps(
  deps: TradeDeps,
  park?: FulfilmentDeps['park'],
  logistics?: FulfilmentDeps['logistics'],
): FulfilmentDeps {
  return {
    db: deps.db,
    cities: deps.cities,
    proofFiles: (tx, ids) => deps.proofFiles(tx, ids),
    standards: deps.standards,
    logistics: logistics ?? noLogisticsCompanies,
    park: park ?? noParkCoverage,
    now: () => new Date(),
  };
}

/**
 * Inspection's ports. T-080 closed the dispute seam: `createModules` passes the disputes module's
 * own read, and a process wired without it still gets `noDisputes`, which answers no.
 */
export function buildInspectionDeps(
  deps: TradeDeps,
  hasOpenDispute?: InspectionDeps['disputes']['hasOpenDispute'],
): InspectionDeps {
  return {
    db: deps.db,
    disputes: hasOpenDispute ? { hasOpenDispute } : noDisputes,
    now: () => new Date(),
  };
}

/** Evidence's ports: the files module's upload progress and its case-grant. */
export function buildEvidenceDeps(deps: TradeDeps): EvidenceDeps {
  return {
    db: deps.db,
    proofFiles: (tx, ids) => deps.proofFiles(tx, ids),
    fileProgress: postgresFileProgress,
    grantEvidenceAccess: postgresGrantEvidenceAccess,
  };
}

export function createTradesModule(options: TradesModuleOptions): KomtruModule {
  // A trade's share link opens on this backend's app: staging.komtru.com on staging, not production.
  configureTradeAppOrigin(options.config.notify.appUrl);
  const deps = buildTradeDeps(options);
  const fulfilment = buildFulfilmentDeps(deps, options.park, options.logistics);
  const inspection = buildInspectionDeps(deps, options.hasOpenDispute);
  const evidence = buildEvidenceDeps(deps);

  return defineModule({
    name: 'trades',
    routes: [
      ...tradeRoutes(() => deps),
      ...fulfilmentRoutes(() => fulfilment),
      ...cancellationRoutes(() => fulfilment),
      ...inspectionRoutes(() => inspection),
      ...evidenceRoutes(() => evidence),
      ...viewerRoutes(() => deps),
    ],
    schedules: [
      deliveryDeadlineJob(() => fulfilment),
      fundingDeadlineJob(() => deps),
      inspectionDeadlineJob(() => inspection),
      graceDeadlineJob(() => inspection),
      inspectionReminderJob(() => inspection),
    ],

    start: (ctx: ModuleContext) => {
      // Both subscribers act only on invitations whose context is a trade; identity publishes the
      // same events for every other invitation too.
      ctx.events.subscribe({
        name: 'trades.on-invitation-claimed',
        event: identityPartyInvitationClaimedEvent,
        handler: async ({ payload }) => {
          if (payload.contextType !== 'TRADE' || !payload.contextId) return;
          try {
            await claimTradeInvitation(deps, { userId: payload.claimedByUserId, tradeId: payload.contextId });
          } catch (error) {
            // A refusal (no usable address yet, a merchant claiming a buyer invitation) is the
            // person's to resolve, and the trade stays PENDING_COUNTERPARTY until they call
            // POST /trades/:id/claim. Retrying the event would only fail the same way.
            if (error instanceof ApiError) {
              ctx.logger.info({ tradeId: payload.contextId, code: error.code }, 'trades: claim deferred');
              return;
            }
            throw error;
          }
        },
      });
      ctx.events.subscribe({
        name: 'trades.on-invitation-expired',
        event: identityPartyInvitationExpiredEvent,
        handler: async ({ payload }) => {
          if (payload.contextType !== 'TRADE' || !payload.contextId) return;
          await expireTradeInvitation(deps, {
            tradeId: payload.contextId,
            invitationId: payload.invitationId,
          });
        },
      });
      // Funding starts the delivery clock (DE1, DE3). Idempotent, so a redelivered event is harmless;
      // it runs in the event's own transaction, so the deadline and the claim on the event commit together.
      ctx.events.subscribe({
        name: 'trades.open-delivery-deadline',
        event: tradeStateChangedEvent,
        handler: async ({ payload }, tx) => {
          if (payload.to !== 'FUNDED') return;
          await openDeliveryDeadline(fulfilment, tx, payload.tradeId);
        },
      });
      // F-024: the ledger has escrowed the buyer's payment: PENDING_PAYMENT -> FUNDED, in the event's own
      // transaction. Money the trade will not take is recorded for review inside fundTrade (an outbox event and
      // an activity row, committed with the claim) and logged here too; a retry cannot fund a cancelled trade.
      ctx.events.subscribe({
        name: 'trades.on-escrow-funded',
        event: ledgerEscrowFundedEvent,
        handler: async ({ payload }, tx) => {
          const outcome = await fundTrade(tx, payload, options.listingStock);
          if (outcome !== 'FUNDED' && outcome !== 'ALREADY_FUNDED') {
            ctx.logger.warn(
              { tradeId: payload.tradeId, paymentAttemptId: payload.paymentAttemptId, outcome },
              'trades: escrow funding not applied; held for review',
            );
          }
        },
      });
      // The ledger has released the escrow: COMPLETED -> SETTLED. It runs in the event's own
      // transaction, so the transition and the claim on the event commit together. A trade that is
      // not COMPLETED (a dispute-split release is T-080's) is reported, not retried: a retry cannot fix it.
      ctx.events.subscribe({
        name: 'trades.on-escrow-released',
        event: ledgerEscrowReleasedEvent,
        handler: async ({ payload }, tx) => {
          // F-035: a dispute split moved the trade itself (RESOLVE_DISPUTE, in the decision's own
          // transaction); there is nothing left to settle here.
          if (payload.outcome === 'DISPUTE_SPLIT') return;
          const outcome = await settleTrade(tx, {
            tradeId: payload.tradeId,
            journalEntryId: payload.journalEntryId,
          });
          if (outcome === 'IGNORED' || outcome === 'UNKNOWN_TRADE') {
            ctx.logger.warn({ tradeId: payload.tradeId, outcome }, 'trades: escrow release not applied');
          }
        },
      });
      // T-066: the ledger has decided the buyer's refund: FUNDED -> CANCELLED_REFUNDED, in the event's own
      // transaction. A trade that is no longer FUNDED is reported, not retried: a retry cannot fix it, and
      // the money is already accounted for in the ledger, which is where T-076 finds it.
      ctx.events.subscribe({
        name: 'trades.on-escrow-refunded',
        event: ledgerEscrowRefundedEvent,
        handler: async ({ payload }, tx) => {
          // F-035: a refund a dispute decided; the decision already resolved the trade.
          if (payload.reason === DISPUTE_REFUND_REASON) {
            if (payload.scope === 'FULL') await options.listingStock?.release(tx, payload.tradeId);
            return;
          }
          const outcome = await refundTrade(tx, payload);
          if (payload.scope === 'FULL') await options.listingStock?.release(tx, payload.tradeId);
          if (outcome === 'IGNORED' || outcome === 'UNKNOWN_TRADE') {
            ctx.logger.warn(
              { tradeId: payload.tradeId, refundId: payload.refundId, scope: payload.scope, outcome },
              'trades: escrow refund not applied to the trade',
            );
          }
        },
      });
      // T-066: a buyer's cancellation request still waiting when the trade leaves FUNDED some other way
      // (shipped, or refunded for an overdue delivery) can no longer be answered.
      ctx.events.subscribe({
        name: 'trades.lapse-cancellation-request',
        event: tradeStateChangedEvent,
        handler: async ({ payload }, tx) => {
          if (payload.from !== 'FUNDED') return;
          await lapsePendingCancellation(tx, payload.tradeId);
        },
      });
      // T-068: who may join `trade:<code>`, and a push for every change a workspace tab shows. The
      // authorizer is registered here, at start, so a process that never starts the module (a
      // migration run) never claims the prefix; a second claim is a boot failure by design.
      options.gateway.registerRoomAuthorizer(
        TRADE_ROOM_PREFIX,
        tradeRoomAuthorizer({ parties: postgresTradeParties(options.db) }),
      );
      for (const push of TRADE_PUSHES) {
        ctx.events.subscribe({
          name: push.subscriber,
          event: push.event,
          handler: pushHandler(options.gateway, ctx.logger, push),
        });
      }
      return Promise.resolve();
    },
  });
}
