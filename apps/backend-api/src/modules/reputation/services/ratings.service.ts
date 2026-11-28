// Ratings and the one public response each may have (M12 D2, §7; AC5, SR1, SR2). The screens that call
// these are F-038's; the rules live here so a rating can never be recorded off a trade it was not earned on.
import { and, eq } from 'drizzle-orm';
import type { Db } from '../../../db/index.js';
import { isUniqueViolation } from '../../../db/errors.js';
import { ApiError } from '../../../platform/errors.js';
import { publish } from '../../../platform/events/publish.js';
import { trades } from '../../trades/index.js';
import { reputationRatingResponsePosted, reputationRatingSubmitted } from '../domain/events.js';
import { checkRatable, ratingWindowCloses, type RatableRefusal } from '../domain/rating.js';
import { ratingResponses, ratings } from '../infrastructure/postgres/schema/index.js';
import { applyDelta } from './counters.js';

export interface RatingDeps {
  db: Db;
  /** `reputation.rating_submission_window_days` (M12 D2), read per call so a change applies at once. */
  windowDays: () => Promise<number>;
  now: () => Date;
}

const REFUSALS: Record<RatableRefusal, () => ApiError> = {
  // The same 404 a trade the caller is not on gets everywhere else: no probing which trades exist.
  NOT_A_PARTY: () => new ApiError(404, 'NOT_FOUND', 'No such trade'),
  NOT_COMPLETED: () =>
    new ApiError(
      409,
      'CONFLICT',
      'This trade is not finished yet',
      'You can rate once the trade is complete.',
    ),
  WINDOW_CLOSED: () =>
    new ApiError(
      409,
      'CONFLICT',
      'The time to rate this trade has passed',
      'Ratings close after the window.',
    ),
};

export async function submitRating(
  deps: RatingDeps,
  input: { userId: string; tradeId: string; stars: number; comment: string | null },
): Promise<{ id: string; stars: number; createdAt: string; windowClosesAt: string }> {
  const windowDays = await deps.windowDays();
  return deps.db.transaction(async (tx) => {
    const [trade] = await tx
      .select({
        status: trades.status,
        buyerUserId: trades.buyerUserId,
        sellerUserId: trades.sellerUserId,
        completedAt: trades.completedAt,
      })
      .from(trades)
      .where(eq(trades.id, input.tradeId));
    if (!trade) throw REFUSALS.NOT_A_PARTY();
    const verdict = checkRatable({ trade, raterUserId: input.userId, now: deps.now(), windowDays });
    if (!verdict.ok) throw REFUSALS[verdict.reason]();

    let row: typeof ratings.$inferSelect | undefined;
    try {
      [row] = await tx
        .insert(ratings)
        .values({
          tradeId: input.tradeId,
          raterUserId: input.userId,
          rateeUserId: verdict.rateeUserId,
          stars: input.stars,
          comment: input.comment,
        })
        .returning();
    } catch (error) {
      if (isUniqueViolation(error, 'ratings_one_per_party_per_trade')) {
        throw new ApiError(409, 'CONFLICT', 'You have already rated this trade');
      }
      throw error;
    }
    if (!row || !trade.completedAt) throw new Error('reputation: the rating insert returned no row');

    await applyDelta(tx, {
      userId: verdict.rateeUserId,
      delta: { ratingCount: 1, ratingSum: input.stars },
      eventName: 'reputation.rating.submitted',
      detail: { ratingId: row.id, tradeId: input.tradeId, stars: input.stars },
    });
    await publish(tx, reputationRatingSubmitted, {
      payload: {
        ratingId: row.id,
        tradeId: input.tradeId,
        raterUserId: input.userId,
        rateeUserId: verdict.rateeUserId,
        stars: input.stars,
      },
      aggregateType: 'reputation.rating',
      aggregateId: row.id,
      actor: { type: 'CONSUMER', id: input.userId },
    });
    return {
      id: row.id,
      stars: row.stars,
      createdAt: row.createdAt.toISOString(),
      windowClosesAt: ratingWindowCloses(trade.completedAt, windowDays).toISOString(),
    };
  });
}

/** SR2: only the person rated may answer, and once. */
export async function respondToRating(
  deps: Pick<RatingDeps, 'db'>,
  input: { userId: string; ratingId: string; body: string },
): Promise<{ ratingId: string; body: string; createdAt: string }> {
  return deps.db.transaction(async (tx) => {
    const [rating] = await tx
      .select({ rateeUserId: ratings.rateeUserId })
      .from(ratings)
      .where(and(eq(ratings.id, input.ratingId)));
    // Not the rated party reads as no such rating: a stranger learns nothing about whose it is.
    if (!rating || rating.rateeUserId !== input.userId)
      throw new ApiError(404, 'NOT_FOUND', 'No such rating');
    let created: typeof ratingResponses.$inferSelect | undefined;
    try {
      [created] = await tx
        .insert(ratingResponses)
        .values({ ratingId: input.ratingId, responderId: input.userId, body: input.body.trim() })
        .returning();
    } catch (error) {
      if (isUniqueViolation(error, 'rating_responses_pkey')) {
        throw new ApiError(409, 'CONFLICT', 'You have already responded to this rating');
      }
      throw error;
    }
    if (!created) throw new Error('reputation: the response insert returned no row');
    await publish(tx, reputationRatingResponsePosted, {
      payload: { ratingId: input.ratingId, responderId: input.userId },
      aggregateType: 'reputation.rating',
      aggregateId: input.ratingId,
      actor: { type: 'CONSUMER', id: input.userId },
    });
    return { ratingId: created.ratingId, body: created.body, createdAt: created.createdAt.toISOString() };
  });
}
