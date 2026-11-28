// The TrustOps side of disputes (F-035): the reviewer queue, one case as staff see it, the
// settlements list, and the decision and appeal calls. Mirrors the `/admin/disputes` routes in
// `apps/backend-api/src/modules/disputes/http/routes.ts`; kept apart from `disputes.ts`, which is the
// consumer client and is pinned to carry no staff route.
import { cursorPageRequestSchema, koboJsonSchema, paginatedSchema } from '@komtru/shared-types';
import { z } from 'zod';
import { defineEndpoint } from './contracts.js';
import {
  APPEAL_OUTCOMES,
  MAX_REASON_LENGTH,
  decisionOutcomeSchema,
  decisionSchema,
  disputeEvidenceSchema,
  disputeSchema,
  proposalSchema,
  timelineEntrySchema,
} from './disputes.js';

const disputeParams = z.object({ id: z.uuid() });

/** The queue's views: every live case, mine, nobody's yet, and appeals. */
export const REVIEWER_QUEUE_VIEWS = ['all', 'mine', 'unassigned', 'appeals'] as const;
export type ReviewerQueueView = (typeof REVIEWER_QUEUE_VIEWS)[number];

/** Every category, staff escalation's included: the console reads cases it did not file. */
const staffCategorySchema = z.string();

const moneySchema = z.looseObject({
  /** The settlement posting; null until the escrow is settled. */
  settledJournalId: z.uuid().nullable(),
  settledAt: z.string().nullable(),
  /** The refund the decision queued; null when the buyer was owed nothing. */
  refund: z
    .looseObject({
      id: z.uuid(),
      status: z.string(),
      scope: z.enum(['FULL', 'PARTIAL']),
      amountMinor: koboJsonSchema,
      requestedAt: z.string(),
      completedAt: z.string().nullable(),
    })
    .nullable(),
});
export type DisputeMoney = z.infer<typeof moneySchema>;

const staffPartySchema = z.looseObject({ userId: z.uuid(), displayName: z.string().nullable() });

export const staffDisputeSchema = disputeSchema.extend({
  category: staffCategorySchema,
  tradeCode: z.string().nullable(),
  tradeStatus: z.string().nullable(),
  buyer: staffPartySchema,
  seller: staffPartySchema,
  assignedReviewerId: z.uuid().nullable(),
  assignedAppealLeadId: z.uuid().nullable(),
  decisions: z.array(decisionSchema),
  proposals: z.array(proposalSchema),
  evidence: z.array(disputeEvidenceSchema),
  evidenceTruncated: z.boolean(),
  timeline: z.array(timelineEntrySchema),
  appeal: z
    .looseObject({
      filedByRole: z.enum(['BUYER', 'SELLER']),
      reason: z.string().nullable(),
      filedAt: z.string(),
    })
    .nullable(),
  money: moneySchema,
});
export type StaffDispute = z.infer<typeof staffDisputeSchema>;

export const settlementRowSchema = disputeSchema.extend({
  category: staffCategorySchema,
  tradeCode: z.string().nullable(),
  decision: decisionSchema.nullable(),
  money: moneySchema,
});
export type SettlementRow = z.infer<typeof settlementRowSchema>;

const staffQueueRowSchema = disputeSchema.extend({ category: staffCategorySchema });
export type StaffQueueRow = z.infer<typeof staffQueueRowSchema>;

export const listDisputeQueue = defineEndpoint({
  method: 'get',
  path: '/admin/disputes/queue',
  scope: 'STAFF',
  paginated: 'cursor',
  schema: {
    query: cursorPageRequestSchema.extend({
      view: z.enum(REVIEWER_QUEUE_VIEWS).optional(),
      q: z.string().trim().min(1).max(20).optional(),
    }),
    response: paginatedSchema(staffQueueRowSchema),
  },
});

export const getStaffDispute = defineEndpoint({
  method: 'get',
  path: '/admin/disputes/:id',
  scope: 'STAFF',
  schema: { params: disputeParams, response: staffDisputeSchema },
});

export const listDisputeSettlements = defineEndpoint({
  method: 'get',
  path: '/admin/disputes/settlements',
  scope: 'STAFF',
  paginated: 'cursor',
  schema: { query: cursorPageRequestSchema, response: paginatedSchema(settlementRowSchema) },
});

export const getDisputeSettlementSummary = defineEndpoint({
  method: 'get',
  path: '/admin/disputes/settlements/summary',
  scope: 'STAFF',
  schema: {
    response: z.looseObject({
      inProgress: z.number().int(),
      needsYou: z.number().int(),
      agreedThisMonth: z.number().int(),
    }),
  },
});

const decisionResultSchema = z.looseObject({ dispute: staffQueueRowSchema, decision: decisionSchema });

/** OP-20. The money moves in the same request: a refusal means nothing was recorded. */
export const decideDispute = defineEndpoint({
  method: 'post',
  path: '/admin/disputes/:id/decide',
  scope: 'STAFF',
  retryable: true,
  schema: {
    params: disputeParams,
    body: z.object({
      outcome: decisionOutcomeSchema,
      amountToBuyerMinor: koboJsonSchema,
      amountToSellerMinor: koboJsonSchema,
      rationale: z.string().trim().min(1).max(MAX_REASON_LENGTH),
    }),
    response: decisionResultSchema,
  },
});

/** OP-22. Only UPHOLD is accepted today; the platform refuses OVERTURN (see the decide-appeal route). */
export const decideDisputeAppeal = defineEndpoint({
  method: 'post',
  path: '/admin/disputes/:id/appeal-decide',
  scope: 'STAFF',
  retryable: true,
  schema: {
    params: disputeParams,
    body: z.object({
      appealOutcome: z.enum(APPEAL_OUTCOMES),
      rationale: z.string().trim().min(1).max(MAX_REASON_LENGTH),
    }),
    response: decisionResultSchema,
  },
});

/** A lead picks up an appeal (APPEALED → APPEAL_UNDER_REVIEW) by assigning it to themself. */
export const assignDispute = defineEndpoint({
  method: 'post',
  path: '/admin/disputes/:id/assign',
  scope: 'STAFF',
  retryable: true,
  schema: {
    params: disputeParams,
    body: z.object({ reviewerId: z.uuid() }),
    response: staffQueueRowSchema,
  },
});
