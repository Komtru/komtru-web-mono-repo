import { sql } from 'drizzle-orm';
import { check, index, integer, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { risk } from './columns.js';
import {
  RESTRICTION_SOURCES,
  RESTRICTION_STATUSES,
  RESTRICTION_TYPES,
} from '../../../domain/restrictions.js';

const list = (values: readonly string[]) =>
  sql.join(
    values.map((value) => sql.raw(`'${value}'`)),
    sql`, `,
  );

/** M13 §3.5. D1 and D2 are CHECKs, so a bug in a service cannot write a restriction that traces to nothing. */
export const accountRestrictions = risk.table(
  'restrictions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull(),
    type: text('type').notNull(),
    sourceType: text('source_type').notNull(),
    /** The rule's code, or the reviewer's user id (D2). */
    sourceId: text('source_id').notNull(),
    reason: text('reason').notNull(),
    status: text('status').notNull().default('ACTIVE'),
    /** The review case this came from, when one did. Soft: the case outlives nothing it needs. */
    reviewCaseId: uuid('review_case_id'),
    /** The payout hold the ledger placed for this, so lifting this releases that. Soft. */
    ledgerHoldId: uuid('ledger_hold_id'),
    /** How long it lasts once it takes effect; null is indefinite. Kept so a second approver's clock starts at approval. */
    requestedHours: integer('requested_hours'),
    requestedBy: uuid('requested_by'),
    approvedBy: uuid('approved_by'),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    /** When it took effect: at creation, or on approval. */
    appliedAt: timestamp('applied_at', { withTimezone: true }),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    liftedAt: timestamp('lifted_at', { withTimezone: true }),
    liftedBy: uuid('lifted_by'),
    liftReason: text('lift_reason'),
  },
  (table) => [
    check('restrictions_type', sql`${table.type} IN (${list(RESTRICTION_TYPES)})`),
    check('restrictions_source_type', sql`${table.sourceType} IN (${list(RESTRICTION_SOURCES)})`),
    check('restrictions_status', sql`${table.status} IN (${list(RESTRICTION_STATUSES)})`),
    // D1: a rule can only time-box.
    check(
      'restrictions_rule_must_expire',
      sql`${table.sourceType} <> 'RULE' OR ${table.expiresAt} IS NOT NULL`,
    ),
    // D2: every restriction traces to a rule or a reviewer.
    check(
      'restrictions_reviewer_is_named',
      sql`${table.sourceType} <> 'REVIEWER' OR ${table.requestedBy} IS NOT NULL`,
    ),
    check('restrictions_hours_positive', sql`${table.requestedHours} IS NULL OR ${table.requestedHours} > 0`),
    check('restrictions_reason_present', sql`length(btrim(${table.reason})) > 0`),
    // Nobody approves their own request.
    check(
      'restrictions_distinct_approver',
      sql`${table.approvedBy} IS NULL OR ${table.requestedBy} IS NULL OR ${table.approvedBy} <> ${table.requestedBy}`,
    ),
    check('restrictions_lift_pair', sql`(${table.liftedAt} IS NULL) = (${table.liftedBy} IS NULL)`),
    check(
      'restrictions_active_has_applied_at',
      sql`${table.status} <> 'ACTIVE' OR ${table.appliedAt} IS NOT NULL`,
    ),
    index('restrictions_user_open_idx')
      .on(table.userId)
      .where(sql`${table.liftedAt} IS NULL AND ${table.status} IN ('ACTIVE', 'PENDING_APPROVAL')`),
    index('restrictions_case_idx').on(table.reviewCaseId),
  ],
);

export type RestrictionRow = typeof accountRestrictions.$inferSelect;
