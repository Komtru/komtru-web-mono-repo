import { sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  jsonb,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import type { ChangeItem } from '../../../domain/application.js';
import { park } from './columns.js';
import { applicationOrigin, applicationStatus, documentType, eventActorType } from './enums.js';
import { parkHubs } from './hubs.js';

/**
 * One onboarding case (design §7.2). The form fields are nullable because a DRAFT is a form half filled
 * in; `submit` refuses an incomplete one (422), not the column. No bank, account or payout column: hubs
 * are never paid through Komtru (C23).
 *
 * `park_applications_one_live` is "at most one live application per applicant", enforced here and not
 * only in the service: two tabs submitting at once cannot both win.
 */
export const parkHubApplications = park.table(
  'park_hub_applications',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** Soft reference to identity.users(id): the person who will run the hub. */
    applicantUserId: uuid('applicant_user_id').notNull(),
    origin: applicationOrigin('origin').notNull().default('SELF_SERVE'),
    /** Soft reference: the staff member who registered it, for TRUSTOPS_REGISTERED. */
    registeredByUserId: uuid('registered_by_user_id'),
    status: applicationStatus('status').notNull().default('DRAFT'),
    operatorName: text('operator_name'),
    branchName: text('branch_name'),
    addressLine: text('address_line'),
    landmark: text('landmark'),
    stateId: uuid('state_id'),
    cityId: uuid('city_id'),
    operatingHours: text('operating_hours'),
    contactPhone: text('contact_phone'),
    applicantFullName: text('applicant_full_name'),
    /** A reviewer's confirmation that the authorization evidence is genuine. */
    authorityConfirmedAt: timestamp('authority_confirmed_at', { withTimezone: true }),
    authorityConfirmedBy: uuid('authority_confirmed_by'),
    changesRequested: jsonb('changes_requested')
      .$type<ChangeItem[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    /** Soft reference to cases.cases(id): the case for the CURRENT submission. */
    caseId: uuid('case_id'),
    /** The hub the approval created. */
    hubId: uuid('hub_id').references(() => parkHubs.id, { onDelete: 'restrict' }),
    submissionCount: integer('submission_count').notNull().default(0),
    submittedAt: timestamp('submitted_at', { withTimezone: true }),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('park_applications_one_live')
      .on(table.applicantUserId)
      .where(sql`${table.status} IN ('DRAFT', 'SUBMITTED', 'IN_REVIEW', 'CHANGES_REQUESTED')`),
    uniqueIndex('park_applications_case_unique')
      .on(table.caseId)
      .where(sql`${table.caseId} IS NOT NULL`),
    uniqueIndex('park_applications_hub_unique')
      .on(table.hubId)
      .where(sql`${table.hubId} IS NOT NULL`),
    index('park_applications_user_idx').on(table.applicantUserId, table.createdAt),
    index('park_applications_status_idx').on(table.status, table.submittedAt),
    index('park_applications_city_idx').on(table.cityId, table.status),
    check(
      'park_applications_case_after_draft',
      sql`${table.status} = 'DRAFT' OR ${table.caseId} IS NOT NULL`,
    ),
    check(
      'park_applications_submitted_count',
      sql`(${table.status} = 'DRAFT') = (${table.submissionCount} = 0)`,
    ),
    check(
      'park_applications_registered_by',
      sql`(${table.origin} = 'TRUSTOPS_REGISTERED') = (${table.registeredByUserId} IS NOT NULL)`,
    ),
    check(
      'park_applications_hub_when_approved',
      sql`${table.status} <> 'APPROVED' OR ${table.hubId} IS NOT NULL`,
    ),
  ],
);

/** Up to `MAX_SLOTS` files per type. A replacement overwrites the slot; the event log keeps the history. */
export const parkApplicationDocuments = park.table(
  'park_application_documents',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    applicationId: uuid('application_id')
      .notNull()
      .references(() => parkHubApplications.id, { onDelete: 'restrict' }),
    docType: documentType('doc_type').notNull(),
    slot: smallint('slot').notNull().default(1),
    /** Soft reference to files.file_records(id): a KYC_DOCUMENT someone uploaded. */
    fileId: uuid('file_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('park_application_documents_slot_unique').on(table.applicationId, table.docType, table.slot),
    check('park_application_documents_slot_range', sql`${table.slot} BETWEEN 1 AND 3`),
  ],
);

/**
 * The status and decision log. Append-only (migration 0062). A staff decision is not a row without its
 * reason and its policy citation: the CHECK says so, so a code path that forgets cannot write one.
 */
export const parkApplicationEvents = park.table(
  'park_application_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    applicationId: uuid('application_id')
      .notNull()
      .references(() => parkHubApplications.id, { onDelete: 'restrict' }),
    fromStatus: applicationStatus('from_status'),
    toStatus: applicationStatus('to_status').notNull(),
    actorType: eventActorType('actor_type').notNull(),
    actorUserId: uuid('actor_user_id'),
    reason: text('reason'),
    policyCitation: text('policy_citation'),
    detail: jsonb('detail').$type<Record<string, unknown>>(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('park_application_events_application_idx').on(table.applicationId, table.createdAt),
    check(
      'park_application_events_staff_decision',
      sql`${table.actorType} <> 'STAFF'
          OR ${table.toStatus} NOT IN ('APPROVED', 'REJECTED', 'CHANGES_REQUESTED')
          OR (length(btrim(coalesce(${table.reason}, ''))) > 0
              AND length(btrim(coalesce(${table.policyCitation}, ''))) > 0)`,
    ),
    check(
      'park_application_events_staff_actor',
      sql`(${table.actorType} = 'STAFF') = (${table.actorUserId} IS NOT NULL)
          OR ${table.actorType} = 'APPLICANT'`,
    ),
  ],
);

export type ParkHubApplication = typeof parkHubApplications.$inferSelect;
export type ParkApplicationDocument = typeof parkApplicationDocuments.$inferSelect;
export type ParkApplicationEvent = typeof parkApplicationEvents.$inferSelect;
