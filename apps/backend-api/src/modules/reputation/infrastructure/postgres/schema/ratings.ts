import { sql } from 'drizzle-orm';
import { check, index, smallint, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { reputation } from './columns.js';

/** M12 §3.2. One per party per trade (D2), in both directions independently. */
export const ratings = reputation.table(
  'ratings',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** Soft reference to trades.trades(id). */
    tradeId: uuid('trade_id').notNull(),
    raterUserId: uuid('rater_user_id').notNull(),
    rateeUserId: uuid('ratee_user_id').notNull(),
    stars: smallint('stars').notNull(),
    comment: text('comment'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check('ratings_stars_range', sql`${table.stars} BETWEEN 1 AND 5`),
    check('ratings_not_self', sql`${table.raterUserId} <> ${table.rateeUserId}`),
    check('ratings_comment_len', sql`${table.comment} IS NULL OR length(${table.comment}) <= 500`),
    uniqueIndex('ratings_one_per_party_per_trade').on(table.tradeId, table.raterUserId),
    index('ratings_ratee_idx').on(table.rateeUserId, table.createdAt.desc().nullsFirst(), table.id),
  ],
);

/** M12 §3.3: the one public response a rated party may post. The primary key is what makes it one. */
export const ratingResponses = reputation.table(
  'rating_responses',
  {
    ratingId: uuid('rating_id')
      .primaryKey()
      .references(() => ratings.id, { onDelete: 'cascade' }),
    /** Equal to ratings.ratee_user_id, enforced by the service. */
    responderId: uuid('responder_id').notNull(),
    body: text('body').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [check('rating_responses_body_len', sql`length(btrim(${table.body})) BETWEEN 1 AND 500`)],
);

export type Rating = typeof ratings.$inferSelect;
