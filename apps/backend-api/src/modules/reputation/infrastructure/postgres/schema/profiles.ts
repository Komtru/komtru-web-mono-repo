import { sql } from 'drizzle-orm';
import { bigserial, check, index, integer, jsonb, numeric, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { reputation } from './columns.js';

/**
 * M12 §3.1: one row per user, and the only place the counters live. `score` is derived from them by
 * `domain/score.ts` and written by the services alone; no route sets it (D1).
 */
export const reputationProfiles = reputation.table(
  'reputation_profiles',
  {
    /** Soft reference to identity.users(id). */
    userId: uuid('user_id').primaryKey(),
    completedTrades: integer('completed_trades').notNull().default(0),
    cancelledTrades: integer('cancelled_trades').notNull().default(0),
    disputesInvolved: integer('disputes_involved').notNull().default(0),
    disputesAtFault: integer('disputes_at_fault').notNull().default(0),
    ratingCount: integer('rating_count').notNull().default(0),
    ratingSum: integer('rating_sum').notNull().default(0),
    /** 0-100, and 50 for someone with no history: "unproven" is not "bad" (M12 §4). */
    score: numeric('score', { precision: 5, scale: 2 }).notNull().default('50'),
    lastRecalculatedAt: timestamp('last_recalculated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check(
      'reputation_profiles_counters_nonnegative',
      sql`${table.completedTrades} >= 0 AND ${table.cancelledTrades} >= 0 AND ${table.disputesInvolved} >= 0
          AND ${table.disputesAtFault} >= 0 AND ${table.ratingCount} >= 0 AND ${table.ratingSum} >= 0`,
    ),
    check('reputation_profiles_score_range', sql`${table.score} BETWEEN 0 AND 100`),
  ],
);

/**
 * M12 §3.4, append-only (migration 0060): what moved a score and why. Internal: the derivation log is
 * not public (D4), only the score and the ratings are.
 */
export const reputationScoreEvents = reputation.table(
  'reputation_score_events',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull().defaultNow(),
    userId: uuid('user_id').notNull(),
    /** The event that caused it, e.g. `trades.trade.state_changed`, `disputes.dispute.resolved`. */
    eventName: text('event_name').notNull(),
    deltaDetail: jsonb('delta_detail').notNull(),
    scoreBefore: numeric('score_before', { precision: 5, scale: 2 }).notNull(),
    scoreAfter: numeric('score_after', { precision: 5, scale: 2 }).notNull(),
  },
  (table) => [
    index('reputation_score_events_user_idx').on(table.userId, table.occurredAt.desc().nullsFirst()),
  ],
);

export type ReputationProfile = typeof reputationProfiles.$inferSelect;
