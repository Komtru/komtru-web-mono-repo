// The TrustOps side of risk and fraud (F-052, M13): the fraud review queue (OP-17), one review (OP-18), the
// watchlists and blocklists (OP-45) and the compliance view of screening hits (OP-44). Mirrors
// `apps/backend-api/src/modules/risk/http/validations.ts` field for field; dates arrive as ISO strings.
//
// Permissions (T-037 catalogue), which the console mirrors and the backend enforces:
//   risk.view          the queue, a review, the watchlists
//   risk.resolve       take a review, restrict, resolve, add to a list, approve what someone else asked for
//   compliance.view    the screening hits (OP-44), a restricted view
//
// No shape here carries a risk score (M13 D4): it is a routing number the backend keeps to itself.
import { pagedSchema } from '@komtru/shared-types';
import { z } from 'zod';
import { defineEndpoint } from './contracts.js';

export const RISK_CATEGORIES = ['IDENTITY', 'PAYMENTS', 'BEHAVIOUR'] as const;
export type RiskCategory = (typeof RISK_CATEGORIES)[number];

export const REVIEW_STATUSES = ['OPEN', 'IN_REVIEW', 'CLEARED', 'CONFIRMED_FRAUD', 'ESCALATED'] as const;
export type ReviewStatus = (typeof REVIEW_STATUSES)[number];

/** OP-17's tabs: everything live, each category of what is live, and what is finished. */
export const REVIEW_VIEWS = ['open', 'identity', 'payments', 'behaviour', 'resolved'] as const;
export type ReviewView = (typeof REVIEW_VIEWS)[number];

export const RESOLUTIONS = ['CLEARED', 'CONFIRMED_FRAUD', 'ESCALATED'] as const;
export type Resolution = (typeof RESOLUTIONS)[number];

export const RESTRICTION_TYPES = ['TRADE_HOLD', 'PAYOUT_HOLD', 'FULL_FREEZE'] as const;
export type RestrictionType = (typeof RESTRICTION_TYPES)[number];

export const WATCHLIST_KINDS = ['DEVICE', 'PHONE', 'ACCOUNT', 'HUB'] as const;
export type WatchlistKind = (typeof WATCHLIST_KINDS)[number];
export const WATCHLIST_EFFECTS = ['REVIEW', 'BLOCK'] as const;
export type WatchlistEffect = (typeof WATCHLIST_EFFECTS)[number];
export const WATCHLIST_STATUSES = ['PENDING_APPROVAL', 'ACTIVE', 'REJECTED', 'REMOVED'] as const;
export type WatchlistStatus = (typeof WATCHLIST_STATUSES)[number];

const pageQuery = z.object({
  page: z.int().min(1).optional(),
  limit: z.int().min(1).max(100).optional(),
});
const idParams = z.object({ id: z.uuid() });
const reason = z.string().max(1000).optional();
const reasonBody = z.strictObject({ reason });

// --- OP-17, OP-18 --------------------------------------------------------------------------------

export const reviewItemSchema = z.looseObject({
  id: z.uuid(),
  /** `RSK-002210`. */
  code: z.string(),
  status: z.enum(REVIEW_STATUSES),
  category: z.enum(RISK_CATEGORIES),
  title: z.string(),
  triggeredBy: z.string(),
  subject: z.looseObject({ userId: z.uuid(), publicId: z.string(), username: z.string().nullable() }),
  signals30d: z.number().int(),
  restrictionsInForce: z.number().int(),
  slaDueAt: z.string().nullable(),
  ownerUserId: z.uuid().nullable(),
  openedAt: z.string(),
  resolvedAt: z.string().nullable(),
});
export type ReviewItem = z.infer<typeof reviewItemSchema>;

export const reviewCountsSchema = z.looseObject({
  open: z.number().int(),
  identity: z.number().int(),
  payments: z.number().int(),
  behaviour: z.number().int(),
});
export type ReviewCounts = z.infer<typeof reviewCountsSchema>;

export const listRiskReviews = defineEndpoint({
  method: 'get',
  path: '/admin/risk/cases',
  scope: 'STAFF',
  paginated: 'page',
  schema: {
    query: pageQuery.extend({ view: z.enum(REVIEW_VIEWS).optional() }),
    response: pagedSchema(reviewItemSchema).extend({ counts: reviewCountsSchema }),
  },
});

export const restrictionViewSchema = z.looseObject({
  id: z.uuid(),
  type: z.enum(RESTRICTION_TYPES),
  /** `ACTIVE` or `PENDING_APPROVAL`; a refused or lifted one is not listed. */
  status: z.string(),
  sourceType: z.string(),
  reason: z.string(),
  requestedBy: z.uuid().nullable(),
  createdAt: z.string(),
  appliedAt: z.string().nullable(),
  expiresAt: z.string().nullable(),
  requestedHours: z.number().int().nullable(),
  /** A request waiting on a second person, and the viewer is not the one who asked. */
  canDecide: z.boolean(),
  /** In force now, so the viewer may lift it. */
  canLift: z.boolean(),
});
export type RiskRestriction = z.infer<typeof restrictionViewSchema>;

export const riskReviewDetailSchema = reviewItemSchema.extend({
  openedReason: z.string(),
  resolutionNotes: z.string().nullable(),
  advisory: z
    .looseObject({ label: z.string(), suggestion: z.string(), rationale: z.array(z.string()) })
    .nullable(),
  timeline: z.array(
    z.looseObject({
      at: z.string(),
      kind: z.enum(['SIGNAL', 'RULE', 'RESTRICTION', 'CASE', 'DECISION']),
      title: z.string(),
      detail: z.string().nullable(),
    }),
  ),
  evidence: z.array(
    z.looseObject({
      check: z.string(),
      result: z.string(),
      tone: z.enum(['ok', 'watch', 'concern']),
      source: z.string(),
    }),
  ),
  restrictions: z.array(restrictionViewSchema),
  viewer: z.looseObject({ canTake: z.boolean(), isOwner: z.boolean(), canDecide: z.boolean() }),
  /** Longest hold one reviewer may apply alone; anything longer, indefinite or a freeze needs a second person. */
  singleReviewerMaxHours: z.number().int(),
});
export type RiskReviewDetail = z.infer<typeof riskReviewDetailSchema>;

export const getRiskReview = defineEndpoint({
  method: 'get',
  path: '/admin/risk/cases/:id',
  scope: 'STAFF',
  schema: { params: idParams, response: riskReviewDetailSchema },
});

export const openRiskReview = defineEndpoint({
  method: 'post',
  path: '/admin/risk/cases',
  scope: 'STAFF',
  retryable: true,
  schema: {
    body: z.strictObject({
      /** A person's id or their `KMT-U-…` reference. */
      subject: z.string().trim().min(1).max(64),
      category: z.enum(RISK_CATEGORIES).optional(),
      reason,
    }),
    response: z.looseObject({ id: z.uuid(), code: z.string() }),
  },
});

const reviewAnswer = z.looseObject({ id: z.uuid(), status: z.enum(REVIEW_STATUSES) });

export const takeRiskReview = defineEndpoint({
  method: 'post',
  path: '/admin/risk/cases/:id/take',
  scope: 'STAFF',
  retryable: true,
  schema: { params: idParams, body: reasonBody, response: reviewAnswer },
});

export const resolveRiskReview = defineEndpoint({
  method: 'post',
  path: '/admin/risk/cases/:id/resolve',
  scope: 'STAFF',
  retryable: true,
  schema: {
    params: idParams,
    body: z.strictObject({ outcome: z.enum(RESOLUTIONS), reason }),
    response: reviewAnswer,
  },
});

export const restrictionAnswerSchema = z.looseObject({
  id: z.uuid(),
  type: z.enum(RESTRICTION_TYPES),
  status: z.string(),
  /** True when it holds nothing yet and waits for a second person. */
  awaitingApproval: z.boolean(),
  expiresAt: z.string().nullable(),
});
export type RestrictionAnswer = z.infer<typeof restrictionAnswerSchema>;

export const restrictFromRiskReview = defineEndpoint({
  method: 'post',
  path: '/admin/risk/cases/:id/restrictions',
  scope: 'STAFF',
  retryable: true,
  schema: {
    params: idParams,
    body: z.strictObject({
      type: z.enum(RESTRICTION_TYPES),
      /** Whole hours; null is indefinite. */
      hours: z
        .number()
        .int()
        .min(1)
        .max(24 * 90)
        .nullable(),
      reason,
    }),
    response: restrictionAnswerSchema,
  },
});

const restrictionDecision = (action: 'approve' | 'reject' | 'lift') =>
  defineEndpoint({
    method: 'post',
    path: `/admin/risk/restrictions/:id/${action}`,
    scope: 'STAFF',
    retryable: true,
    schema: { params: idParams, body: reasonBody, response: restrictionAnswerSchema },
  });
export const approveRiskRestriction = restrictionDecision('approve');
export const rejectRiskRestriction = restrictionDecision('reject');
export const liftRiskRestriction = restrictionDecision('lift');

// --- OP-45 ---------------------------------------------------------------------------------------

export const watchlistItemSchema = z.looseObject({
  id: z.uuid(),
  kind: z.enum(WATCHLIST_KINDS),
  /** Masked: `device •••• 7f3a`. The value itself is never sent back. */
  display: z.string(),
  effect: z.enum(WATCHLIST_EFFECTS),
  reason: z.string(),
  status: z.enum(WATCHLIST_STATUSES),
  expiresAt: z.string(),
  createdBy: z.uuid(),
  createdAt: z.string(),
  /** Matches in the last 30 days; null for a kind no event can match yet (a phone number, a hub). */
  hits30d: z.number().int().nullable(),
  canDecide: z.boolean(),
});
export type WatchlistItem = z.infer<typeof watchlistItemSchema>;

export const listWatchlist = defineEndpoint({
  method: 'get',
  path: '/admin/risk/watchlist',
  scope: 'STAFF',
  paginated: 'page',
  schema: {
    query: pageQuery.extend({ kind: z.enum(WATCHLIST_KINDS).optional() }),
    response: pagedSchema(watchlistItemSchema).extend({
      counts: z.record(z.enum(WATCHLIST_KINDS), z.number().int()),
    }),
  },
});

const entryAnswer = z.looseObject({
  id: z.uuid(),
  status: z.enum(WATCHLIST_STATUSES),
  awaitingApproval: z.boolean(),
});

export const addWatchlistEntry = defineEndpoint({
  method: 'post',
  path: '/admin/risk/watchlist',
  scope: 'STAFF',
  retryable: true,
  schema: {
    body: z.strictObject({
      kind: z.enum(WATCHLIST_KINDS),
      value: z.string().trim().min(1).max(64),
      effect: z.enum(WATCHLIST_EFFECTS),
      reason,
      expiresInDays: z.number().int().min(1).max(365),
    }),
    response: entryAnswer,
  },
});

const entryDecision = (action: 'approve' | 'reject' | 'remove') =>
  defineEndpoint({
    method: 'post',
    path: `/admin/risk/watchlist/:id/${action}`,
    scope: 'STAFF',
    retryable: true,
    schema: { params: idParams, body: reasonBody, response: entryAnswer },
  });
export const approveWatchlistEntry = entryDecision('approve');
export const rejectWatchlistEntry = entryDecision('reject');
export const removeWatchlistEntry = entryDecision('remove');

// --- OP-44 ---------------------------------------------------------------------------------------

export const screeningHitSchema = z.looseObject({
  id: z.number().int(),
  /** `SCR-000071`. */
  code: z.string(),
  at: z.string(),
  kind: z.enum(WATCHLIST_KINDS),
  entry: z.string(),
  effect: z.enum(WATCHLIST_EFFECTS),
  reason: z.string(),
  /** The person, masked. */
  subject: z.string(),
  outcome: z.string(),
});
export type ScreeningHit = z.infer<typeof screeningHitSchema>;

export const listComplianceHits = defineEndpoint({
  method: 'get',
  path: '/admin/risk/compliance',
  scope: 'STAFF',
  paginated: 'page',
  schema: {
    query: pageQuery,
    response: pagedSchema(screeningHitSchema).extend({
      /** What this view cannot show yet: data-subject and legal requests belong to compliance (M15). */
      notYetAvailable: z.array(z.enum(['DATA_REQUESTS', 'LEGAL_REQUESTS'])),
    }),
  },
});
