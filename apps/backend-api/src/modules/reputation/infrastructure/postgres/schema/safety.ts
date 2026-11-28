import { sql } from 'drizzle-orm';
import { check, index, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { reputation } from './columns.js';

export const REPORT_REASONS = ['IMPERSONATION', 'SUSPICIOUS_PRICING', 'OTHER'] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

/** I4: "Block - they can't propose Trades to me". Enforced where a proposal is sent. */
export const userBlocks = reputation.table(
  'user_blocks',
  {
    blockerUserId: uuid('blocker_user_id').notNull(),
    blockedUserId: uuid('blocked_user_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.blockerUserId, table.blockedUserId] }),
    check('user_blocks_not_self', sql`${table.blockerUserId} <> ${table.blockedUserId}`),
    index('user_blocks_blocked_idx').on(table.blockedUserId),
  ],
);

/** I4: a report that needs no trade, so it can be made before anyone risks money. */
export const userReports = reputation.table(
  'user_reports',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    reporterUserId: uuid('reporter_user_id').notNull(),
    subjectUserId: uuid('subject_user_id').notNull(),
    reason: text('reason').notNull(),
    details: text('details'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check('user_reports_reason', sql`${table.reason} IN ('IMPERSONATION', 'SUSPICIOUS_PRICING', 'OTHER')`),
    check('user_reports_not_self', sql`${table.reporterUserId} <> ${table.subjectUserId}`),
    check('user_reports_details_len', sql`${table.details} IS NULL OR length(${table.details}) <= 1000`),
    index('user_reports_subject_idx').on(table.subjectUserId, table.createdAt.desc().nullsFirst()),
  ],
);
