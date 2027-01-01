import { sql } from 'drizzle-orm';
import { bigint, check, index, integer, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { merchant } from './columns.js';
import { listingStatus } from './enums.js';
import { merchantProfiles } from './profiles.js';

export const listings = merchant.table(
  'listings',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    sellerUserId: uuid('seller_user_id')
      .notNull()
      .references(() => merchantProfiles.userId),
    title: text('title').notNull(),
    description: text('description').notNull(),
    category: text('category').notNull(),
    priceMinor: bigint('price_minor', { mode: 'bigint' }).notNull(),
    currency: text('currency').notNull().default('NGN'),
    status: listingStatus('status').notNull().default('DRAFT'),
    /** NULL means untracked; zero is tracked and sold out. */
    stockQuantity: integer('stock_quantity'),
    videoFileRefId: uuid('video_file_ref_id'),
    pausedReason: text('paused_reason'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check('listings_title_nonempty', sql`length(trim(${table.title})) > 0`),
    check('listings_description_nonempty', sql`length(trim(${table.description})) > 0`),
    check('listings_price_positive', sql`${table.priceMinor} > 0`),
    check('listings_stock_nonnegative', sql`${table.stockQuantity} IS NULL OR ${table.stockQuantity} >= 0`),
    index('listings_seller_idx').on(table.sellerUserId, table.status),
    index('listings_category_active_idx')
      .on(table.category)
      .where(sql`${table.status} = 'ACTIVE'`),
  ],
);

export const listingImages = merchant.table(
  'listing_images',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    listingId: uuid('listing_id')
      .notNull()
      .references(() => listings.id, { onDelete: 'cascade' }),
    fileRefId: uuid('file_ref_id').notNull(),
    sortOrder: integer('sort_order').notNull().default(0),
  },
  (table) => [
    uniqueIndex('listing_images_file_unique').on(table.listingId, table.fileRefId),
    index('listing_images_listing_idx').on(table.listingId, table.sortOrder),
  ],
);

export const listingStatusChanges = merchant.table(
  'listing_status_changes',
  {
    id: integer('id').generatedAlwaysAsIdentity().primaryKey(),
    occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull().defaultNow(),
    listingId: uuid('listing_id')
      .notNull()
      .references(() => listings.id, { onDelete: 'cascade' }),
    fromStatus: listingStatus('from_status'),
    toStatus: listingStatus('to_status').notNull(),
    source: text('source').notNull(),
  },
  (table) => [index('listing_status_changes_listing_idx').on(table.listingId, table.occurredAt)],
);

export const listingStockReservations = merchant.table(
  'listing_stock_reservations',
  {
    /** Soft reference to trades.trades; one listing unit can be reserved per trade. */
    tradeId: uuid('trade_id').primaryKey(),
    listingId: uuid('listing_id')
      .notNull()
      .references(() => listings.id, { onDelete: 'restrict' }),
    status: text('status').notNull(),
    reservedAt: timestamp('reserved_at', { withTimezone: true }).notNull().defaultNow(),
    releasedAt: timestamp('released_at', { withTimezone: true }),
  },
  (table) => [
    check('listing_stock_reservations_status', sql`${table.status} IN ('RESERVED', 'UNTRACKED', 'RELEASED')`),
    check(
      'listing_stock_reservations_release_time',
      sql`(${table.status} = 'RELEASED') = (${table.releasedAt} IS NOT NULL)`,
    ),
    index('listing_stock_reservations_listing_idx').on(table.listingId),
  ],
);

export type Listing = typeof listings.$inferSelect;
