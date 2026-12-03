import { sql } from 'drizzle-orm';
import { check, index, integer, jsonb, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { park } from './columns.js';
import { custodyEventKind, parcelStatus, pinLeg, sealState } from './enums.js';
import { parkHubs } from './hubs.js';
import { parkHubAgents } from './agents.js';

/** One custody record per trade routed through Park (design §7.1). The trade is a soft reference. */
export const parkParcels = park.table(
  'park_parcels',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** Soft reference to trades.trades(id). */
    tradeId: uuid('trade_id').notNull(),
    originHubId: uuid('origin_hub_id').references(() => parkHubs.id, { onDelete: 'restrict' }),
    destinationHubId: uuid('destination_hub_id')
      .notNull()
      .references(() => parkHubs.id, { onDelete: 'restrict' }),
    waybill: text('waybill'),
    transitCarrier: text('transit_carrier'),
    driverPhone: text('driver_phone'),
    vehiclePlate: text('vehicle_plate'),
    status: parcelStatus('status').notNull().default('AWAITING_SOURCE_DROPOFF'),
    /** Where an EXCEPTION resumes to. Set when it is raised, cleared when it is cleared. */
    statusBeforeException: parcelStatus('status_before_exception'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('park_parcels_trade_unique').on(table.tradeId),
    index('park_parcels_destination_idx').on(table.destinationHubId, table.status),
    index('park_parcels_origin_idx').on(table.originHubId, table.status),
    check(
      'park_parcels_exception_prior',
      sql`(${table.status} = 'EXCEPTION') = (${table.statusBeforeException} IS NOT NULL)`,
    ),
    check(
      'park_parcels_prior_not_exception',
      sql`${table.statusBeforeException} IS DISTINCT FROM 'EXCEPTION'`,
    ),
  ],
);

/** Append-only (migration 0062): the custody history of a parcel, with actor, server time, hub and photo. */
export const parkCustodyEvents = park.table(
  'park_custody_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    parcelId: uuid('parcel_id')
      .notNull()
      .references(() => parkParcels.id, { onDelete: 'restrict' }),
    hubId: uuid('hub_id')
      .notNull()
      .references(() => parkHubs.id, { onDelete: 'restrict' }),
    /** The assignment that acted; null for a system action such as ageing. */
    actorAgentId: uuid('actor_agent_id').references(() => parkHubAgents.id, { onDelete: 'restrict' }),
    kind: custodyEventKind('kind').notNull(),
    sealState: sealState('seal_state'),
    /** Soft reference to files.file_records(id): a TRADE_ASSET photo, PRIVATE_CASE. */
    photoFileId: uuid('photo_file_id'),
    detail: jsonb('detail').$type<Record<string, unknown>>(),
    occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('park_custody_events_parcel_idx').on(table.parcelId, table.occurredAt)],
);

/**
 * One per parcel and leg. `pin_hash` is a domain-separated HMAC; `pin_enc` is AES-GCM, shown only to the
 * leg's rightful party. Never plaintext. One live PIN per (parcel, leg): a locked or replaced one is
 * superseded, and the partial unique index lets the next one in.
 */
export const parkHandoverPins = park.table(
  'park_handover_pins',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    parcelId: uuid('parcel_id')
      .notNull()
      .references(() => parkParcels.id, { onDelete: 'restrict' }),
    leg: pinLeg('leg').notNull(),
    pinHash: text('pin_hash').notNull(),
    pinEnc: text('pin_enc').notNull(),
    attemptsCount: integer('attempts_count').notNull().default(0),
    maxAttempts: integer('max_attempts').notNull().default(3),
    lockedAt: timestamp('locked_at', { withTimezone: true }),
    verifiedAt: timestamp('verified_at', { withTimezone: true }),
    supersededAt: timestamp('superseded_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('park_handover_pins_one_live')
      .on(table.parcelId, table.leg)
      .where(sql`${table.supersededAt} IS NULL`),
    check('park_handover_pins_attempts_range', sql`${table.attemptsCount} >= 0 AND ${table.maxAttempts} > 0`),
  ],
);

export type ParkParcel = typeof parkParcels.$inferSelect;
export type ParkCustodyEvent = typeof parkCustodyEvents.$inferSelect;
export type ParkHandoverPin = typeof parkHandoverPins.$inferSelect;
