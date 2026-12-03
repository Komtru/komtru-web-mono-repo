import { sql } from 'drizzle-orm';
import { check, index, numeric, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { park } from './columns.js';
import { hubStatus, lifecycleAction, operatingState } from './enums.js';

/**
 * A physical motor-park terminal and the custody location. It exists independently of the people who
 * run it. Created in the activation transaction, never by a request of its own.
 *
 * `park_hubs_one_live_claim` is the rule "no duplicate live hub for the same operator, branch and
 * address": the columns are compared in a normalised form, and the city rather than free text is part
 * of the key (T-090). Two reviewers approving two applications for one terminal cannot both win.
 */
export const parkHubs = park.table(
  'park_hubs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** `H-JIB-004`. */
    code: text('code').notNull(),
    /** Display name: PH1's "Terminal / branch name". */
    name: text('name').notNull(),
    /** The operator business, `God is Good Motors`. */
    operatorName: text('operator_name').notNull(),
    branch: text('branch').notNull(),
    /** Soft reference to geo.cities(id). */
    cityId: uuid('city_id').notNull(),
    addressLine: text('address_line').notNull(),
    landmark: text('landmark'),
    gpsLat: numeric('gps_lat', { precision: 9, scale: 6 }),
    gpsLng: numeric('gps_lng', { precision: 9, scale: 6 }),
    operatingHours: text('operating_hours'),
    status: hubStatus('status').notNull().default('PENDING'),
    operatingState: operatingState('operating_state').notNull().default('CLOSED'),
    verifiedAt: timestamp('verified_at', { withTimezone: true }),
    reviewDueAt: timestamp('review_due_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('park_hubs_code_unique').on(table.code),
    uniqueIndex('park_hubs_one_live_claim')
      .on(
        sql`lower(btrim(regexp_replace(${table.operatorName}, '\\s+', ' ', 'g')))`,
        sql`lower(btrim(regexp_replace(${table.branch}, '\\s+', ' ', 'g')))`,
        table.cityId,
        sql`lower(btrim(regexp_replace(${table.addressLine}, '\\s+', ' ', 'g')))`,
      )
      .where(sql`${table.status} IN ('PENDING', 'ACTIVE', 'SUSPENDED')`),
    // T-090: the coverage question "which cities have an active, open hub" is asked on every ship step.
    index('park_hubs_serving_city_idx')
      .on(table.cityId)
      .where(sql`${table.status} = 'ACTIVE' AND ${table.operatingState} = 'OPEN'`),
    index('park_hubs_city_status_idx').on(table.cityId, table.status),
    check('park_hubs_gps_together', sql`(${table.gpsLat} IS NULL) = (${table.gpsLng} IS NULL)`),
    check(
      'park_hubs_gps_range',
      sql`${table.gpsLat} IS NULL OR (${table.gpsLat} BETWEEN -90 AND 90 AND ${table.gpsLng} BETWEEN -180 AND 180)`,
    ),
    // A hub that is, or was, live has been verified: activation stamps it.
    check('park_hubs_active_verified', sql`${table.status} = 'PENDING' OR ${table.verifiedAt} IS NOT NULL`),
  ],
);

/**
 * "Every action needs a reason and keeps history" (TO-PA4). Append-only (migration 0062): the reason on a
 * suspension is worth nothing if the row can be edited afterwards.
 */
export const parkHubEvents = park.table(
  'park_hub_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    hubId: uuid('hub_id')
      .notNull()
      .references(() => parkHubs.id, { onDelete: 'restrict' }),
    action: lifecycleAction('action').notNull(),
    /** Soft reference to identity.users(id): the staff member. Null only for a system action. */
    actorUserId: uuid('actor_user_id'),
    reason: text('reason').notNull(),
    detail: text('detail'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('park_hub_events_hub_idx').on(table.hubId, table.createdAt),
    check('park_hub_events_reason_present', sql`length(btrim(${table.reason})) > 0`),
  ],
);

export type ParkHub = typeof parkHubs.$inferSelect;
export type ParkHubEvent = typeof parkHubEvents.$inferSelect;
