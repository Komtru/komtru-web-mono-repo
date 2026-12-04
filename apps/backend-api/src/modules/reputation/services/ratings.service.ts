// Ratings and the one public response each may have (M12 D2, §7; AC5, SR1, SR2). The screens that call
// these are F-038's; the rules live here so a rating can never be recorded off a trade it was not earned on.
import { and, eq } from 'drizzle-orm';
import type { Db } from '../../../db/index.js';
import { isUniqueViolation } from '../../../db/errors.js';
import { ApiError } from '../../../platform/errors.js';
import { publish } from '../../../platform/events/publish.js';
import { userProfiles } from '../../identity/index.js';
import { trades } from '../../trades/index.js';
import { reputationRatingResponsePosted, reputationRatingSubmitted } from '../domain/events.js';
import { raterLabel } from '../domain/passport.js';
import { checkRatable, ratingOffer, type RatableRefusal, type RatingOfferRefusal } from '../domain/rating.js';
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
        // The detail is what the apps actually show: they never render a title, because a title is copy
        // the backend may reword. Without one they fall back to the generic sentence for the code — and
        // the generic sentence for CONFLICT is about trade terms changing, which is a lie on a review.
        throw new ApiError(
          409,
          'CONFLICT',
          'You have already rated this trade',
          'Your review is already in. Each side rates a trade once.',
        );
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
      windowClosesAt: verdict.windowClosesAt.toISOString(),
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
        // As above: the sentence has to be in the detail to reach the person reading the screen.
        throw new ApiError(
          409,
          'CONFLICT',
          'You have already responded to this rating',
          'Your response is already posted. A review gets one response.',
        );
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

/** What `GET /trades/:id/rate` answers: everything the trade's own screen needs to offer, or not offer, a rating. */
export interface TradeRatingState {
  tradeId: string;
  yourRole: 'BUYER' | 'SELLER';
  canRate: boolean;
  /** Why the rating is not offered. `null` exactly when `canRate`. */
  refusal: RatingOfferRefusal | null;
  /** When the window shuts, from the server's own clock and configuration. `null` on a trade that never finished. */
  windowClosesAt: string | null;
  /** The rating this caller has already left on this trade. */
  given: { id: string; stars: number; comment: string | null; createdAt: string } | null;
  /** The rating the caller RECEIVED here, and the one public response they may post to it (SR2). */
  received: {
    id: string;
    stars: number;
    comment: string | null;
    raterName: string;
    createdAt: string;
    response: { body: string; createdAt: string } | null;
  } | null;
}

/**
 * F-038's one read. The entry point on a completed trade appears and disappears from this, so the client
 * never computes the window: `canRate` and `windowClosesAt` are both the server's answer.
 *
 * Someone who is not a party gets the same 404 as `submitRating` gives them, so a stranger learns nothing
 * about which trades exist.
 */
export async function tradeRatingState(
  deps: RatingDeps,
  input: { userId: string; tradeId: string },
): Promise<TradeRatingState> {
  const windowDays = await deps.windowDays();
  const [trade] = await deps.db
    .select({
      status: trades.status,
      buyerUserId: trades.buyerUserId,
      sellerUserId: trades.sellerUserId,
      completedAt: trades.completedAt,
    })
    .from(trades)
    .where(eq(trades.id, input.tradeId));
  if (!trade) throw REFUSALS.NOT_A_PARTY();
  const role =
    trade.buyerUserId === input.userId
      ? ('BUYER' as const)
      : trade.sellerUserId === input.userId
        ? ('SELLER' as const)
        : null;
  if (role === null) throw REFUSALS.NOT_A_PARTY();

  const [mine] = await deps.db
    .select({
      id: ratings.id,
      stars: ratings.stars,
      comment: ratings.comment,
      createdAt: ratings.createdAt,
    })
    .from(ratings)
    .where(and(eq(ratings.tradeId, input.tradeId), eq(ratings.raterUserId, input.userId)));

  const [theirs] = await deps.db
    .select({
      id: ratings.id,
      stars: ratings.stars,
      comment: ratings.comment,
      createdAt: ratings.createdAt,
      firstName: userProfiles.firstName,
      lastName: userProfiles.lastName,
      displayName: userProfiles.displayName,
      responseBody: ratingResponses.body,
      responseAt: ratingResponses.createdAt,
    })
    .from(ratings)
    .leftJoin(userProfiles, eq(userProfiles.userId, ratings.raterUserId))
    .leftJoin(ratingResponses, eq(ratingResponses.ratingId, ratings.id))
    .where(and(eq(ratings.tradeId, input.tradeId), eq(ratings.rateeUserId, input.userId)));

  const offer = ratingOffer({
    trade,
    raterUserId: input.userId,
    now: deps.now(),
    windowDays,
    alreadyRated: mine !== undefined,
  });

  return {
    tradeId: input.tradeId,
    yourRole: role,
    canRate: offer.canRate,
    refusal: offer.canRate ? null : offer.refusal,
    // From the offer, not from `completedAt`: one fact, one source.
    windowClosesAt: offer.windowClosesAt === null ? null : offer.windowClosesAt.toISOString(),
    given:
      mine === undefined
        ? null
        : {
            id: mine.id,
            stars: mine.stars,
            comment: mine.comment,
            createdAt: mine.createdAt.toISOString(),
          },
    received:
      theirs === undefined
        ? null
        : {
            id: theirs.id,
            stars: theirs.stars,
            comment: theirs.comment,
            raterName: raterLabel(theirs),
            createdAt: theirs.createdAt.toISOString(),
            response:
              theirs.responseBody !== null && theirs.responseAt !== null
                ? { body: theirs.responseBody, createdAt: theirs.responseAt.toISOString() }
                : null,
          },
  };
}
