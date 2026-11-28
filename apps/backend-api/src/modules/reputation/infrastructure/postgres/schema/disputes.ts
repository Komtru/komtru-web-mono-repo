import { index, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { reputation } from './columns.js';

/**
 * One row per dispute this module has heard of: who was in it, whether it is still open, and who (if
 * anyone) it found at fault. It exists so an appeal that overturns the original MOVES the fault from one
 * party to the other instead of counting it twice, and so "unresolved disputes" on a passport is a count
 * of rows rather than a guess from two counters.
 */
export const disputeRecords = reputation.table(
  'dispute_records',
  {
    /** Soft reference to disputes.dispute_cases(id). */
    disputeId: uuid('dispute_id').primaryKey(),
    buyerUserId: uuid('buyer_user_id').notNull(),
    sellerUserId: uuid('seller_user_id').notNull(),
    /** Null until a decision; set again, possibly to the other party, by an appeal. */
    atFaultUserId: uuid('at_fault_user_id'),
    /**
     * The kind of the decision last applied. An appeal's decision outranks an original one: the two handlers are
     * separate queues with no order between them, so an original decision that arrives after the appeal's must
     * not put the fault back.
     */
    lastDecisionType: text('last_decision_type'),
    /** Set by a decision or by the case closing without one (a withdrawal). */
    resolvedAt: timestamp('resolved_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('dispute_records_buyer_idx').on(table.buyerUserId, table.resolvedAt),
    index('dispute_records_seller_idx').on(table.sellerUserId, table.resolvedAt),
  ],
);
