// The request and response shapes of the console's risk routes. `reason` is optional in the schema on purpose,
// as in merchant and trust: a schema failure is a 422, and the admin surface answers a missing reason with a 400
// (`requireReason`), which also reads `X-Admin-Reason`.
import { pageRequestSchema, pagedSchema } from '@komtru/shared-types';
import { z } from 'zod';
import { RESOLUTIONS, REVIEW_STATUSES, REVIEW_VIEWS } from '../domain/cases.js';
import { RESTRICTION_TYPES } from '../domain/restrictions.js';
import { SIGNAL_CATEGORIES } from '../domain/signals.js';
import { WATCHLIST_EFFECTS, WATCHLIST_KINDS, WATCHLIST_STATUSES } from '../domain/watchlist.js';

export const idParams = z.object({ id: z.uuid() });

export const reasonBody = z.strictObject({ reason: z.string().optional() });

// --- OP-17 / OP-18 ------------------------------------------------------------------------------

export const reviewQuery = pageRequestSchema.extend({ view: z.enum(REVIEW_VIEWS).default('open') });

const subject = z.object({ userId: z.uuid(), publicId: z.string(), username: z.string().nullable() });

export const reviewItem = z.object({
  id: z.uuid(),
  code: z.string(),
  status: z.enum(REVIEW_STATUSES),
  category: z.enum(SIGNAL_CATEGORIES),
  title: z.string(),
  triggeredBy: z.string(),
  subject,
  signals30d: z.number().int(),
  restrictionsInForce: z.number().int(),
  slaDueAt: z.string().nullable(),
  ownerUserId: z.uuid().nullable(),
  openedAt: z.string(),
  resolvedAt: z.string().nullable(),
});

export const reviewCounts = z.object({
  open: z.number().int(),
  identity: z.number().int(),
  payments: z.number().int(),
  behaviour: z.number().int(),
});

export const reviewListResponse = pagedSchema(reviewItem).extend({ counts: reviewCounts });

const restrictionView = z.object({
  id: z.uuid(),
  type: z.enum(RESTRICTION_TYPES),
  status: z.string(),
  sourceType: z.string(),
  reason: z.string(),
  requestedBy: z.uuid().nullable(),
  createdAt: z.string(),
  appliedAt: z.string().nullable(),
  expiresAt: z.string().nullable(),
  requestedHours: z.number().int().nullable(),
  canDecide: z.boolean(),
  canLift: z.boolean(),
});

export const reviewDetailResponse = reviewItem.extend({
  openedReason: z.string(),
  resolutionNotes: z.string().nullable(),
  advisory: z
    .object({ label: z.string(), suggestion: z.string(), rationale: z.array(z.string()) })
    .nullable(),
  timeline: z.array(
    z.object({
      at: z.string(),
      kind: z.enum(['SIGNAL', 'RULE', 'RESTRICTION', 'CASE', 'DECISION']),
      title: z.string(),
      detail: z.string().nullable(),
    }),
  ),
  evidence: z.array(
    z.object({
      check: z.string(),
      result: z.string(),
      tone: z.enum(['ok', 'watch', 'concern']),
      source: z.string(),
    }),
  ),
  restrictions: z.array(restrictionView),
  viewer: z.object({ canTake: z.boolean(), isOwner: z.boolean(), canDecide: z.boolean() }),
  singleReviewerMaxHours: z.number().int(),
});

export const openReviewBody = z.strictObject({
  /** A person's id or their `KMT-U-…` reference. */
  subject: z.string().trim().min(1).max(64),
  category: z.enum(SIGNAL_CATEGORIES).default('BEHAVIOUR'),
  reason: z.string().optional(),
});

export const reviewOpenedResponse = z.object({ id: z.uuid(), code: z.string() });

export const resolveBody = z.strictObject({
  outcome: z.enum(RESOLUTIONS),
  reason: z.string().optional(),
});

export const resolvedResponse = z.object({ id: z.uuid(), status: z.enum(REVIEW_STATUSES) });

export const restrictBody = z.strictObject({
  type: z.enum(RESTRICTION_TYPES),
  /** Whole hours; null is indefinite. */
  hours: z
    .number()
    .int()
    .min(1)
    .max(24 * 90)
    .nullable(),
  reason: z.string().optional(),
});

export const restrictionResponse = z.object({
  id: z.uuid(),
  type: z.enum(RESTRICTION_TYPES),
  status: z.string(),
  /** True when it holds nothing yet and waits for a second person. */
  awaitingApproval: z.boolean(),
  expiresAt: z.string().nullable(),
});

// --- OP-45 --------------------------------------------------------------------------------------

export const watchlistQuery = pageRequestSchema.extend({ kind: z.enum(WATCHLIST_KINDS).default('DEVICE') });

const watchlistItem = z.object({
  id: z.uuid(),
  kind: z.enum(WATCHLIST_KINDS),
  display: z.string(),
  effect: z.enum(WATCHLIST_EFFECTS),
  reason: z.string(),
  status: z.enum(WATCHLIST_STATUSES),
  expiresAt: z.string(),
  createdBy: z.uuid(),
  createdAt: z.string(),
  hits30d: z.number().int().nullable(),
  canDecide: z.boolean(),
});

export const watchlistResponse = pagedSchema(watchlistItem).extend({
  counts: z.record(z.enum(WATCHLIST_KINDS), z.number().int()),
});

export const addEntryBody = z.strictObject({
  kind: z.enum(WATCHLIST_KINDS),
  value: z.string().trim().min(1).max(64),
  effect: z.enum(WATCHLIST_EFFECTS),
  reason: z.string().optional(),
  expiresInDays: z.number().int().min(1).max(365),
});

export const entryResponse = z.object({
  id: z.uuid(),
  status: z.enum(WATCHLIST_STATUSES),
  awaitingApproval: z.boolean(),
});

// --- OP-44 --------------------------------------------------------------------------------------

export const complianceQuery = pageRequestSchema;

export const complianceResponse = pagedSchema(
  z.object({
    id: z.number().int(),
    code: z.string(),
    at: z.string(),
    kind: z.enum(WATCHLIST_KINDS),
    entry: z.string(),
    effect: z.enum(WATCHLIST_EFFECTS),
    reason: z.string(),
    subject: z.string(),
    outcome: z.string(),
  }),
).extend({
  /**
   * What this view cannot show yet, so a screen says so instead of drawing an empty table as if nothing were
   * waiting: data-subject and legal requests belong to the compliance module (M15), which is not built.
   */
  notYetAvailable: z.array(z.enum(['DATA_REQUESTS', 'LEGAL_REQUESTS'])),
});
