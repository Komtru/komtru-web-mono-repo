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
