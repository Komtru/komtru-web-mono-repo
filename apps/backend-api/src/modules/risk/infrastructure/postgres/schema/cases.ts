import { sql } from 'drizzle-orm';
import { check, index, integer, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { risk } from './columns.js';
import { REVIEW_STATUSES } from '../../../domain/cases.js';
import { SIGNAL_CATEGORIES } from '../../../domain/signals.js';

const list = (values: readonly string[]) =>
  sql.join(
    values.map((value) => sql.raw(`'${value}'`)),
    sql`, `,
  );

/**
 * M13 §3.6, the fraud review queue. The universal case index (cases module) holds the clock and the owner;
 * this row holds what is specific to a fraud review. One open review per person: a second trigger while a
 * review is live adds to it, it does not open another.
 */
export const fraudReviewCases = risk.table(
  'review_cases',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** `RSK-…`, printed from this. */
    caseNumber: integer('case_number').notNull().generatedAlwaysAsIdentity(),
    userId: uuid('user_id').notNull(),
    status: text('status').notNull().default('OPEN'),
    category: text('category').notNull(),
    openedReason: text('opened_reason').notNull(),
    /** A rule's code, `WATCHLIST_BLOCK` or `MANUAL`. */
    triggeredBy: text('triggered_by').notNull(),
    /** The universal case this is indexed as. Soft. */
    caseIndexId: uuid('case_index_id'),
    assignedReviewerId: uuid('assigned_reviewer_id'),
    openedBy: uuid('opened_by'),
    openedAt: timestamp('opened_at', { withTimezone: true }).notNull().defaultNow(),
    resolvedAt: timestamp('resolved_at', { withTimezone: true }),
    resolvedBy: uuid('resolved_by'),
    resolutionNotes: text('resolution_notes'),
  },
  (table) => [
    check('review_cases_status', sql`${table.status} IN (${list(REVIEW_STATUSES)})`),
    check('review_cases_category', sql`${table.category} IN (${list(SIGNAL_CATEGORIES)})`),
    check(
      'review_cases_resolved_pair',
      sql`(${table.resolvedAt} IS NULL) = (${table.status} NOT IN ('CLEARED', 'CONFIRMED_FRAUD', 'ESCALATED'))`,
    ),
    index('review_cases_status_idx')
      .on(table.status, table.openedAt)
      .where(sql`${table.status} IN ('OPEN', 'IN_REVIEW')`),
    index('review_cases_user_idx').on(table.userId, table.openedAt.desc().nullsFirst()),
    // One live review per person (the invariant two concurrent triggers could both pass).
    uniqueIndex('review_cases_one_live_per_user')
      .on(table.userId)
      .where(sql`${table.status} IN ('OPEN', 'IN_REVIEW')`),
  ],
);

export type ReviewCaseRow = typeof fraudReviewCases.$inferSelect;
