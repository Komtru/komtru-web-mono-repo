// What reputation publishes (M12 §5), through the outbox inside the transaction that changed the number.
//
// M12 names `reputation.score_changed`; the platform envelope needs three segments (`module.aggregate.event`),
// so it is `reputation.score.changed`. Search ranking (M19) and the merchant's selling limits read it.
import { defineEvent } from '@komtru/shared-types';
import { z } from 'zod';
import { REPORT_REASONS } from '../infrastructure/postgres/schema/safety.js';

export const reputationScoreChanged = defineEvent(
  'reputation.score.changed',
  1,
  z.object({
    userId: z.uuid(),
    oldScore: z.number().min(0).max(100),
    newScore: z.number().min(0).max(100),
    /** The event that moved it, e.g. `trades.trade.state_changed`. */
    reason: z.string().min(1),
  }),
);

export const reputationRatingSubmitted = defineEvent(
  'reputation.rating.submitted',
  1,
  z.object({
    ratingId: z.uuid(),
    tradeId: z.uuid(),
    raterUserId: z.uuid(),
    rateeUserId: z.uuid(),
    stars: z.number().int().min(1).max(5),
  }),
);

export const reputationRatingResponsePosted = defineEvent(
  'reputation.rating.response_posted',
  1,
  z.object({ ratingId: z.uuid(), responderId: z.uuid() }),
);

/** I4: TrustOps (and audit) read this; a report is never shown to the person reported. */
export const reputationUserReported = defineEvent(
  'reputation.user.reported',
  1,
  z.object({
    reportId: z.uuid(),
    reporterUserId: z.uuid(),
    subjectUserId: z.uuid(),
    reason: z.enum(REPORT_REASONS),
  }),
);

export const REPUTATION_EVENTS = [
  reputationScoreChanged,
  reputationRatingSubmitted,
  reputationRatingResponsePosted,
  reputationUserReported,
] as const;
