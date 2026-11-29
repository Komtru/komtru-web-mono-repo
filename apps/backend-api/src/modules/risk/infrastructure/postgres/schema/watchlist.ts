import { sql } from 'drizzle-orm';
import { bigint, check, index, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { risk } from './columns.js';
import { WATCHLIST_EFFECTS, WATCHLIST_KINDS, WATCHLIST_STATUSES } from '../../../domain/watchlist.js';

const list = (values: readonly string[]) =>
  sql.join(
    values.map((value) => sql.raw(`'${value}'`)),
    sql`, `,
  );

/**
 * OP-45. Every entry has a reason and an end date, and a block needs a second approver. `value` is what an
 * event is matched against (a device fingerprint hash, an account id, a hub id, or, for a phone number, a
 * keyed hash: the number itself is never kept). `display` is the masked form staff read.
 */
export const watchlistEntries = risk.table(
  'watchlist_entries',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    kind: text('kind').notNull(),
    value: text('value').notNull(),
    display: text('display').notNull(),
    effect: text('effect').notNull(),
    reason: text('reason').notNull(),
    status: text('status').notNull().default('ACTIVE'),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdBy: uuid('created_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    approvedBy: uuid('approved_by'),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    removedBy: uuid('removed_by'),
    removedAt: timestamp('removed_at', { withTimezone: true }),
    removalReason: text('removal_reason'),
  },
  (table) => [
    check('watchlist_kind', sql`${table.kind} IN (${list(WATCHLIST_KINDS)})`),
    check('watchlist_effect', sql`${table.effect} IN (${list(WATCHLIST_EFFECTS)})`),
    check('watchlist_status', sql`${table.status} IN (${list(WATCHLIST_STATUSES)})`),
    check('watchlist_reason_present', sql`length(btrim(${table.reason})) > 0`),
    // A block is two people's decision; the database repeats it.
    check(
      'watchlist_block_has_second_approver',
      sql`${table.status} <> 'ACTIVE' OR ${table.effect} <> 'BLOCK' OR (${table.approvedBy} IS NOT NULL AND ${table.approvedBy} <> ${table.createdBy})`,
    ),
    uniqueIndex('watchlist_one_live_entry')
      .on(table.kind, table.value)
      .where(sql`${table.status} IN ('PENDING_APPROVAL', 'ACTIVE')`),
    index('watchlist_kind_idx').on(table.kind, table.status, table.expiresAt),
  ],
);

/** A match between an event and an entry. Counted over 30 days for the list's "Hits" column. */
export const watchlistHits = risk.table(
  'watchlist_hits',
  {
    id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
    occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull().defaultNow(),
    entryId: uuid('entry_id')
      .notNull()
      .references(() => watchlistEntries.id, { onDelete: 'restrict' }),
    userId: uuid('user_id').notNull(),
    sourceEvent: text('source_event').notNull(),
  },
  (table) => [
    index('watchlist_hits_entry_idx').on(table.entryId, table.occurredAt.desc().nullsFirst()),
    index('watchlist_hits_recent_idx').on(table.occurredAt.desc().nullsFirst()),
  ],
);

export type WatchlistEntryRow = typeof watchlistEntries.$inferSelect;
export type WatchlistHitRow = typeof watchlistHits.$inferSelect;
