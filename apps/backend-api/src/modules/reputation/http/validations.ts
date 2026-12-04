import { cursorPageRequestSchema, paginatedSchema } from '@komtru/shared-types';
import { z } from 'zod';
import { PARTY_BADGES } from '../../identity/index.js';
import { RATING_COMMENT_MAX } from '../domain/rating.js';
import { REPORT_REASONS } from '../infrastructure/postgres/schema/safety.js';

/** A username or a storefront slug, as they appear in a passport URL. */
export const slugParams = z.object({ slug: z.string().regex(/^[A-Za-z0-9._-]{1,64}$/) });
export const tradeParams = z.object({ id: z.uuid() });
export const ratingParams = z.object({ id: z.uuid() });
export const pageQuery = cursorPageRequestSchema;

export const passportResponse = z.object({
  slug: z.string().nullable(),
  publicId: z.string(),
  username: z.string().nullable(),
  displayName: z.string(),
  kind: z.enum(['MERCHANT', 'MEMBER']),
  merchant: z.object({ businessName: z.string(), businessType: z.string() }).nullable(),
  verificationLevel: z.string(),
  badges: z.array(z.enum(PARTY_BADGES)),
  memberSince: z.string(),
  stats: z.object({
    tradesCompleted: z.number().int(),
    fulfilmentRate: z.number().nullable(),
    unresolvedDisputes: z.number().int(),
    ratingAverage: z.number().nullable(),
    ratingCount: z.number().int(),
  }),
  score: z.number(),
});

export const ratingView = z.object({
  id: z.uuid(),
  stars: z.number().int().min(1).max(5),
  comment: z.string().nullable(),
  raterName: z.string(),
  createdAt: z.iso.datetime(),
  response: z.object({ body: z.string(), createdAt: z.iso.datetime() }).nullable(),
});
export const ratingsResponse = paginatedSchema(ratingView);

export const rateBody = z
  .object({
    stars: z.number().int().min(1).max(5),
    comment: z
      .string()
      .trim()
      .max(RATING_COMMENT_MAX)
      .nullish()
      .transform((value) => (value === undefined || value === '' ? null : value)),
  })
  .strict();
export const rateResponse = z.object({
  id: z.uuid(),
  stars: z.number().int(),
  createdAt: z.iso.datetime(),
  windowClosesAt: z.iso.datetime(),
});

export const respondBody = z.object({ body: z.string().trim().min(1).max(RATING_COMMENT_MAX) }).strict();
export const respondResponse = z.object({
  ratingId: z.uuid(),
  body: z.string(),
  createdAt: z.iso.datetime(),
});

export const relationshipResponse = z.object({ blocked: z.boolean() });
export const reportBody = z
  .object({ reason: z.enum(REPORT_REASONS), details: z.string().trim().max(1000).nullish() })
  .strict();
export const reportResponse = z.object({ reportId: z.uuid() });

/**
 * F-038: what a completed trade's own screen reads to decide whether to offer the rating. `canRate` and
 * `windowClosesAt` are the server's answer, so no screen works a window out for itself.
 */
export const tradeRatingResponse = z.object({
  tradeId: z.uuid(),
  yourRole: z.enum(['BUYER', 'SELLER']),
  canRate: z.boolean(),
  refusal: z.enum(['NOT_A_PARTY', 'NOT_COMPLETED', 'WINDOW_CLOSED', 'ALREADY_RATED']).nullable(),
  windowClosesAt: z.iso.datetime().nullable(),
  given: z
    .object({
      id: z.uuid(),
      stars: z.number().int(),
      comment: z.string().nullable(),
      createdAt: z.iso.datetime(),
    })
    .nullable(),
  received: ratingView.nullable(),
});
