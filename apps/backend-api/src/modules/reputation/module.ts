// The reputation module (M12): behavioural trust. It owns the counters, the score computed from them,
// ratings and their responses, and what a Trust Passport shows. It reads trades and disputes only through
// their events and barrels, and it never writes either's tables.
import { createConfigAccessor } from '../config/index.js';
import { disputeAppealResolved, disputeClosed, disputeOpened, disputeResolved } from '../disputes/index.js';
import { tradeStateChangedEvent } from '../trades/index.js';
import { defineModule, type KomtruModule, type ModuleContext } from '../../platform/module.js';
import type { Db } from '../../db/index.js';
import { reputationRoutes } from './http/routes.js';
import type { RatingDeps } from './services/ratings.service.js';
import {
  onDisputeClosed,
  onDisputeDecided,
  onDisputeOpened,
  onTradeStateChanged,
} from './services/subscribers.js';

export function createReputationModule(): KomtruModule {
  let runtime: { db: Db; ratings: RatingDeps } | undefined;
  const need = () => {
    if (!runtime) throw new Error('reputation module: a request ran before start()');
    return runtime;
  };

  return defineModule({
    name: 'reputation',
    routes: reputationRoutes({ db: () => need().db, ratings: () => need().ratings }),

    start: (ctx: ModuleContext) => {
      const config = createConfigAccessor(ctx.db, ctx.redis, ctx.logger);
      runtime = {
        db: ctx.db,
        ratings: {
          db: ctx.db,
          windowDays: () => config.getInteger('reputation', 'rating_submission_window_days'),
          now: () => new Date(),
        },
      };

      ctx.events.subscribe({
        name: 'reputation.on-trade-state-changed',
        event: tradeStateChangedEvent,
        handler: (envelope, tx) =>
          onTradeStateChanged(tx, { tradeId: envelope.payload.tradeId, to: envelope.payload.to }),
      });
      ctx.events.subscribe({
        name: 'reputation.on-dispute-opened',
        event: disputeOpened,
        handler: (envelope, tx) =>
          onDisputeOpened(tx, {
            disputeId: envelope.payload.disputeId,
            buyerUserId: envelope.payload.buyerUserId,
            sellerUserId: envelope.payload.sellerUserId,
          }),
      });
      ctx.events.subscribe({
        name: 'reputation.on-dispute-resolved',
        event: disputeResolved,
        handler: (envelope, tx) =>
          onDisputeDecided(tx, {
            disputeId: envelope.payload.disputeId,
            outcome: envelope.payload.outcome,
            decisionType: envelope.payload.decisionType,
            eventName: 'disputes.dispute.resolved',
            now: new Date(envelope.occurredAt),
          }),
      });
      ctx.events.subscribe({
        name: 'reputation.on-appeal-resolved',
        event: disputeAppealResolved,
        handler: (envelope, tx) =>
          onDisputeDecided(tx, {
            disputeId: envelope.payload.disputeId,
            outcome: envelope.payload.outcome,
            decisionType: 'APPEAL',
            eventName: 'disputes.appeal.resolved',
            now: new Date(envelope.occurredAt),
          }),
      });
      ctx.events.subscribe({
        name: 'reputation.on-dispute-closed',
        event: disputeClosed,
        handler: (envelope, tx) =>
          onDisputeClosed(tx, { disputeId: envelope.payload.disputeId, now: new Date(envelope.occurredAt) }),
      });
      return Promise.resolve();
    },

    stop: () => {
      runtime = undefined;
      return Promise.resolve();
    },
  });
}
