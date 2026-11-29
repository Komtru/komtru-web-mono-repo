import { index, integer, jsonb, numeric, text, timestamp, uuid, bigserial } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { check } from 'drizzle-orm/pg-core';
import { risk } from './columns.js';

/** M13 §3.2. Append-only (migration 0061): a fact is recorded, never edited. */
export const riskSignals = risk.table(
  'signals',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull().defaultNow(),
    userId: uuid('user_id').notNull(),
    signalType: text('signal_type').notNull(),
    /** The domain event this was derived from. */
    sourceEvent: text('source_event').notNull(),
    detail: jsonb('detail').$type<Record<string, string | number | boolean | null>>().notNull().default({}),
  },
  (table) => [
    index('signals_user_idx').on(table.userId, table.occurredAt.desc().nullsFirst()),
    index('signals_type_idx').on(table.signalType, table.occurredAt.desc().nullsFirst()),
  ],
);

/** M13 §3.3. D4: internal only, never returned to the scored user. */
export const riskProfiles = risk.table(
  'profiles',
  {
    userId: uuid('user_id').primaryKey(),
    score: numeric('score', { precision: 5, scale: 2 }).notNull().default('0'),
    signalCount30d: integer('signal_count_30d').notNull().default(0),
    lastRecalculatedAt: timestamp('last_recalculated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check('profiles_score_range', sql`${table.score} BETWEEN 0 AND 100`),
    check('profiles_count_nonnegative', sql`${table.signalCount30d} >= 0`),
  ],
);

export type SignalRow = typeof riskSignals.$inferSelect;
export type ProfileRow = typeof riskProfiles.$inferSelect;
