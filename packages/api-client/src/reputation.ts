// The Trust Passport and its safety actions (T-102, T-114). Mirrors `apps/backend-api/src/modules/reputation`
// field for field, for I1, I2, I4 and Customer-6.
//
// A passport is public: `getPassport` and `listPassportRatings` are called with no session, by a stranger who
// followed a shared link. Nothing on them is contact or identity detail. `score` is behavioural trust (M12) and
// is not the verification level; a screen shows neither as a substitute for the other.
//
// Counts that are not known yet are `null`, never zero: a seller with no finished trade has no fulfilment rate
// and a seller with no rating has no average, and drawing 0% or 0.0 would say something nobody has earned.
import { cursorPageRequestSchema, paginatedSchema } from '@komtru/shared-types';
import { z } from 'zod';
import { defineEndpoint } from './contracts.js';

export const PASSPORT_BADGES = [
  'EMAIL_VERIFIED',
  'PHONE_VERIFIED',
  'IDENTITY_VERIFIED',
  'BUSINESS_VERIFIED',
  'ENHANCED_DUE_DILIGENCE',
] as const;
export type PassportBadge = (typeof PASSPORT_BADGES)[number];

export const REPORT_REASONS = ['IMPERSONATION', 'SUSPICIOUS_PRICING', 'OTHER'] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

const slugParams = z.object({ slug: z.string().min(1).max(64) });

export const passportSchema = z.looseObject({
  /** The path segment of the public link; null for someone with no username yet. */
  slug: z.string().nullable(),
  publicId: z.string(),
  username: z.string().nullable(),
  /** The business name for a certified merchant, otherwise the person's own name or handle. */
  displayName: z.string(),
  kind: z.enum(['MERCHANT', 'MEMBER']),
  merchant: z.object({ businessName: z.string(), businessType: z.string() }).nullable(),
  verificationLevel: z.string(),
  badges: z.array(z.enum(PASSPORT_BADGES)),
  /** `YYYY-MM-DD`. */
  memberSince: z.string(),
  stats: z.looseObject({
    tradesCompleted: z.number(),
    /** Percent, one decimal place. */
    fulfilmentRate: z.number().nullable(),
    unresolvedDisputes: z.number(),
    ratingAverage: z.number().nullable(),
    ratingCount: z.number(),
  }),
  /** 0-100, and 50 with no history. */
  score: z.number(),
});
export type Passport = z.infer<typeof passportSchema>;

export const passportRatingSchema = z.looseObject({
  id: z.uuid(),
  stars: z.number(),
  comment: z.string().nullable(),
  /** "Bola O.": enough to be a person, not enough to find one. */
  raterName: z.string(),
  createdAt: z.string(),
  response: z.object({ body: z.string(), createdAt: z.string() }).nullable(),
});
export type PassportRating = z.infer<typeof passportRatingSchema>;

export const getPassport = defineEndpoint({
  method: 'get',
  path: '/passports/:slug',
  scope: 'PUBLIC',
  schema: { params: slugParams, response: passportSchema },
});

export const listPassportRatings = defineEndpoint({
  method: 'get',
  path: '/passports/:slug/ratings',
  scope: 'PUBLIC',
  paginated: 'cursor',
  schema: {
    params: slugParams,
    query: cursorPageRequestSchema,
    response: paginatedSchema(passportRatingSchema),
  },
});

/** Customer-6: the signed-in person's own passport. */
export const getMyPassport = defineEndpoint({
  method: 'get',
  path: '/me/passport',
  scope: 'CONSUMER',
  schema: { response: passportSchema },
});

export const listMyRatings = defineEndpoint({
  method: 'get',
  path: '/me/passport/ratings',
  scope: 'CONSUMER',
  paginated: 'cursor',
  schema: { query: cursorPageRequestSchema, response: paginatedSchema(passportRatingSchema) },
});

const blockedSchema = z.looseObject({ blocked: z.boolean() });

/** I4: have I blocked this person? */
export const getRelationship = defineEndpoint({
  method: 'get',
  path: '/passports/:slug/relationship',
  scope: 'CONSUMER',
  schema: { params: slugParams, response: blockedSchema },
});

/** Not retryable: blocking someone already blocked is a no-op, so a repeat is harmless without a key. */
export const blockUser = defineEndpoint({
  method: 'put',
  path: '/passports/:slug/block',
  scope: 'CONSUMER',
  retryable: false,
  schema: { params: slugParams, response: blockedSchema },
});

export const unblockUser = defineEndpoint({
  method: 'delete',
  path: '/passports/:slug/block',
  scope: 'CONSUMER',
  retryable: false,
  schema: { params: slugParams, response: blockedSchema },
});

/** 201. Needs no trade, so a report can be made before anyone risks money. */
export const reportUser = defineEndpoint({
  method: 'post',
  path: '/passports/:slug/report',
  scope: 'CONSUMER',
  retryable: true,
  schema: {
    params: slugParams,
    body: z.object({ reason: z.enum(REPORT_REASONS), details: z.string().max(1000).nullish() }),
    response: z.looseObject({ reportId: z.uuid() }),
  },
});

// ---------------------------------------------------------------------------
// The writes (F-038): rating the other party of a finished trade, and the one response to a rating received.
// ---------------------------------------------------------------------------

export const RATING_COMMENT_MAX = 500;

/**
 * Whether a completed trade still offers this person the rating, and until when. The screens draw their
 * entry point from this and NEVER from a window they worked out: the length of the window is platform
 * configuration, so only the platform knows when it shuts.
 *
 * `refusal` is the platform's reason, in its own vocabulary, so a screen can say the true thing instead of
 * "something went wrong": the person has rated already, the window has closed, or the trade is not finished.
 */
export const tradeRatingRefusalSchema = z.enum([
  'NOT_A_PARTY',
  'NOT_COMPLETED',
  'WINDOW_CLOSED',
  'ALREADY_RATED',
]);
export type TradeRatingRefusal = z.infer<typeof tradeRatingRefusalSchema>;

export const tradeRatingStateSchema = z.looseObject({
  tradeId: z.uuid(),
  yourRole: z.enum(['BUYER', 'SELLER']),
  canRate: z.boolean(),
  /** `null` exactly when `canRate`. */
  refusal: tradeRatingRefusalSchema.nullable(),
  /** ISO. `null` on a trade that never finished, so there is no window to name. */
  windowClosesAt: z.string().nullable(),
  /** What this person has already said about the other party on this trade. */
  given: z
    .object({
      id: z.uuid(),
      stars: z.number(),
      comment: z.string().nullable(),
      createdAt: z.string(),
    })
    .nullable(),
  /** What the other party said about them here, and the one public response they may post to it (SR2). */
  received: passportRatingSchema.nullable(),
});
export type TradeRatingState = z.infer<typeof tradeRatingStateSchema>;

export const getTradeRating = defineEndpoint({
  method: 'get',
  path: '/trades/:id/rating',
  scope: 'CONSUMER',
  schema: { params: z.object({ id: z.uuid() }), response: tradeRatingStateSchema },
});

/**
 * AC5 and SR1: rate the other party of a completed trade. 201. Guarded by an idempotency key, so a flaky
 * connection retrying it cannot leave two ratings — the platform allows exactly one per party per trade and
 * answers a second with a 409.
 */
export const rateTrade = defineEndpoint({
  method: 'post',
  path: '/trades/:id/rate',
  scope: 'CONSUMER',
  retryable: true,
  schema: {
    params: z.object({ id: z.uuid() }),
    body: z.object({
      stars: z.number().int().min(1).max(5),
      comment: z.string().max(RATING_COMMENT_MAX).nullish(),
    }),
    response: z.looseObject({
      id: z.uuid(),
      stars: z.number(),
      createdAt: z.string(),
      /** When the window shuts; the platform's own clock, echoed back. */
      windowClosesAt: z.string(),
    }),
  },
});

/** SR2: the one public response to a rating received. A second answers 409 — the one-response rule is the platform's. */
export const respondToRating = defineEndpoint({
  method: 'post',
  path: '/ratings/:id/respond',
  scope: 'CONSUMER',
  retryable: true,
  schema: {
    params: z.object({ id: z.uuid() }),
    body: z.object({ body: z.string().min(1).max(RATING_COMMENT_MAX) }),
    response: z.looseObject({ ratingId: z.uuid(), body: z.string(), createdAt: z.string() }),
  },
});
