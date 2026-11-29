// The risk module (M13): signals, restrictions and the fraud review queue. It reads other modules through their
// barrels and events and writes only its own schema, plus the ledger's payout hold through a port.
import { createConfigAccessor } from '../config/index.js';
import { disputeAppealResolved, disputeResolved } from '../disputes/index.js';
import { identityDeviceRegisteredEvent, identityDeviceSignedInEvent } from '../identity/index.js';
import { paymentReviewRequiredEvent } from '../ledger/index.js';
import { reputationUserReported } from '../reputation/index.js';
import { tradeStateChangedEvent } from '../trades/index.js';
import {
  verificationDuplicateIdentityDetected,
  verificationLevelRevoked,
  verificationRepeatedRejection,
} from '../trust/index.js';
import { identitySessionReuseDetectedEvent } from '@komtru/shared-types';
import type { Db } from '../../db/index.js';
import { defineModule, type KomtruModule, type ModuleContext } from '../../platform/module.js';
import { DEFAULT_SINGLE_REVIEWER_MAX_HOURS } from './domain/restrictions.js';
import { riskRoutes } from './http/routes.js';
import type { RiskPorts } from './services/ports.js';
import { seedRiskRules } from './services/seed.js';
import {
  onDeviceRegistered,
  onDisputeDecided,
  onDuplicateIdentity,
  onLevelRevoked,
  onPaymentReview,
  onRepeatedRejection,
  onSessionReuse,
  onSignedIn,
  onTradeStateChanged,
  onUserReported,
} from './services/subscribers.js';

export interface RiskModuleOptions {
  /** What other modules do for risk. Wired in `createModules`; absent, a decision is recorded and not enforced. */
  ports?: RiskPorts;
}

export function createRiskModule(options: RiskModuleOptions = {}): KomtruModule {
  const ports: RiskPorts = options.ports ?? {};
  let runtime: { db: Db; limit: () => Promise<number> } | undefined;
  const need = () => {
    if (!runtime) throw new Error('risk module: a request ran before start()');
    return runtime;
  };

  return defineModule({
    name: 'risk',
    routes: riskRoutes({
      db: () => need().db,
      ports: () => ports,
      singleReviewerMaxHours: () => need().limit(),
    }),

    // Reference data the module needs to function: the one rule M13 documents. Idempotent, runs every deploy.
    seed: seedRiskRules,

    start: (ctx: ModuleContext) => {
      const config = createConfigAccessor(ctx.db, ctx.redis, ctx.logger);
      runtime = {
        db: ctx.db,
        limit: () =>
          config
            .getInteger('risk', 'single_reviewer_max_hold_hours')
            .catch(() => DEFAULT_SINGLE_REVIEWER_MAX_HOURS),
      };
      const at = (occurredAt: string) => new Date(occurredAt);

      ctx.events.subscribe({
        name: 'risk.on-session-reuse',
        event: identitySessionReuseDetectedEvent,
        handler: (e, tx) =>
          onSessionReuse(tx, ports, {
            userId: e.payload.userId,
            scope: e.payload.scope,
            revokedSessions: e.payload.revokedSessions,
            at: at(e.occurredAt),
          }),
      });
      ctx.events.subscribe({
        name: 'risk.on-level-revoked',
        event: verificationLevelRevoked,
        handler: (e, tx) =>
          onLevelRevoked(tx, ports, {
            userId: e.payload.userId,
            fromLevel: e.payload.fromLevel,
            toLevel: e.payload.toLevel,
            at: at(e.occurredAt),
          }),
      });
      ctx.events.subscribe({
        name: 'risk.on-repeated-rejection',
        event: verificationRepeatedRejection,
        handler: (e, tx) =>
          onRepeatedRejection(tx, ports, {
            userId: e.payload.userId,
            rejectionCount: e.payload.rejectionCount,
            at: at(e.occurredAt),
          }),
      });
      ctx.events.subscribe({
        name: 'risk.on-duplicate-identity',
        event: verificationDuplicateIdentityDetected,
        handler: (e, tx) =>
          onDuplicateIdentity(tx, ports, {
            conflictingUserId: e.payload.conflictingUserId,
            identifierType: e.payload.identifierType,
            at: at(e.occurredAt),
          }),
      });
      ctx.events.subscribe({
        name: 'risk.on-user-reported',
        event: reputationUserReported,
        handler: (e, tx) =>
          onUserReported(tx, ports, {
            subjectUserId: e.payload.subjectUserId,
            reason: e.payload.reason,
            at: at(e.occurredAt),
          }),
      });
      ctx.events.subscribe({
        name: 'risk.on-device-registered',
        event: identityDeviceRegisteredEvent,
        handler: (e, tx) =>
          onDeviceRegistered(tx, ports, {
            userId: e.payload.userId,
            deviceId: e.payload.deviceId,
            fingerprintHash: e.payload.fingerprintHash,
            at: at(e.occurredAt),
          }),
      });
      ctx.events.subscribe({
        name: 'risk.on-signed-in',
        event: identityDeviceSignedInEvent,
        handler: (e, tx) => onSignedIn(tx, ports, { userId: e.payload.userId, at: at(e.occurredAt) }),
      });
      ctx.events.subscribe({
        name: 'risk.on-trade-state-changed',
        event: tradeStateChangedEvent,
        handler: (e, tx) =>
          onTradeStateChanged(tx, ports, {
            action: e.payload.action,
            from: e.payload.from,
            actorType: e.payload.actorType,
            actorId: e.payload.actorId,
            tradeId: e.payload.tradeId,
            at: at(e.occurredAt),
          }),
      });
      ctx.events.subscribe({
        name: 'risk.on-dispute-resolved',
        event: disputeResolved,
        handler: (e, tx) =>
          onDisputeDecided(tx, ports, {
            disputeId: e.payload.disputeId,
            outcome: e.payload.outcome,
            decisionType: e.payload.decisionType,
            eventName: 'disputes.dispute.resolved',
            at: at(e.occurredAt),
          }),
      });
      ctx.events.subscribe({
        name: 'risk.on-appeal-resolved',
        event: disputeAppealResolved,
        handler: (e, tx) =>
          onDisputeDecided(tx, ports, {
            disputeId: e.payload.disputeId,
            outcome: e.payload.outcome,
            decisionType: 'APPEAL',
            eventName: 'disputes.appeal.resolved',
            at: at(e.occurredAt),
          }),
      });
      ctx.events.subscribe({
        name: 'risk.on-payment-review',
        event: paymentReviewRequiredEvent,
        handler: (e, tx) =>
          onPaymentReview(tx, ports, {
            tradeId: e.payload.tradeId,
            reason: e.payload.reason,
            at: at(e.occurredAt),
          }),
      });
      return Promise.resolve();
    },

    stop: () => {
      runtime = undefined;
      return Promise.resolve();
    },
  });
}
