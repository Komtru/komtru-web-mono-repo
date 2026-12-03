import { sql } from 'drizzle-orm';
import { boolean, check, index, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { park } from './columns.js';
import { agentRoleLabel, agentStatus } from './enums.js';
import { parkHubs } from './hubs.js';

/**
 * Hub <-> member assignment (design §7.2). The permission flags are `can_receive`, `can_inspect`,
 * `can_release`, `can_add_staff` and nothing else: there is no `can_manage_payouts`, because there is
 * nothing to manage (C23). Rows are never deleted: removing an agent writes `REMOVED` and keeps the row.
 *
 *  - one live row per (hub, member), and one live PRIMARY_AGENT per hub, are partial unique indexes
 *  - `can_release` requires a TrustOps approver (CHECK): an agent can release a parcel only because a
 *    named staff member said so.
 */
export const parkHubAgents = park.table(
  'park_hub_agents',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    hubId: uuid('hub_id')
      .notNull()
      .references(() => parkHubs.id, { onDelete: 'restrict' }),
    /** Soft reference to logistics.logistics_company_members(id) on the Park company. */
    memberId: uuid('member_id').notNull(),
    /** Soft reference to identity.users(id), kept beside the member so a read needs no join across modules. */
    userId: uuid('user_id').notNull(),
    canReceive: boolean('can_receive').notNull().default(false),
    canInspect: boolean('can_inspect').notNull().default(false),
    canRelease: boolean('can_release').notNull().default(false),
    canAddStaff: boolean('can_add_staff').notNull().default(false),
    roleLabel: agentRoleLabel('role_label').notNull(),
    status: agentStatus('status').notNull().default('INVITED'),
    /** The TrustOps staff member who approved release rights. Required when `can_release`. */
    releaseApprovedBy: uuid('release_approved_by'),
    grantedBy: uuid('granted_by'),
    grantedAt: timestamp('granted_at', { withTimezone: true }).notNull().defaultNow(),
    revokedBy: uuid('revoked_by'),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    revokeReason: text('revoke_reason'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('park_hub_agents_one_live_per_member')
      .on(table.hubId, table.memberId)
      .where(sql`${table.status} <> 'REMOVED'`),
    uniqueIndex('park_hub_agents_one_live_primary')
      .on(table.hubId)
      .where(sql`${table.roleLabel} = 'PRIMARY_AGENT' AND ${table.status} <> 'REMOVED'`),
    index('park_hub_agents_user_idx').on(table.userId, table.status),
    index('park_hub_agents_hub_idx').on(table.hubId, table.status),
    check(
      'park_hub_agents_release_approved',
      sql`NOT ${table.canRelease} OR ${table.releaseApprovedBy} IS NOT NULL`,
    ),
    check(
      'park_hub_agents_revoked_together',
      sql`(${table.status} = 'REMOVED') = (${table.revokedAt} IS NOT NULL)`,
    ),
  ],
);

export type ParkHubAgent = typeof parkHubAgents.$inferSelect;
