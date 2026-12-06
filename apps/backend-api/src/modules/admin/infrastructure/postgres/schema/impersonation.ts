// `admin.impersonation_sessions` (T-103, M14): a staff member looking at the product as a user.
//
// Not append-only — a session ends, and ending it is an UPDATE. Everything about *starting* one is
// immutable in practice because nothing writes those columns again, and the act of starting and
// the act of ending each leave their own `admin_action_log` row, which is append-only. So the
// evidence is in the log and this table is the live state.
//
// The window is snapshotted onto the row rather than read from config at check time: a session
// keeps the length it was opened under, however the setting moves afterwards. That is the same
// rule the funding deadline and the inspection window follow.
import { sql } from 'drizzle-orm';
import { check, index, inet, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { admin } from './columns.js';

export const impersonationSessions = admin.table(
  'impersonation_sessions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    staffUserId: uuid('staff_user_id').notNull(),
    subjectUserId: uuid('subject_user_id').notNull(),
    /**
     * Not null, with no default and no empty string (the CHECK below). "Reason-required" is the
     * whole control: an impersonation nobody has to justify is a back door with a log beside it.
     */
    reason: text('reason').notNull(),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    /** `started_at` plus the window in force when it opened. The only expiry anything reads. */
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    /** Set when a staff member stops, or when the sweep finds the window closed. */
    endedAt: timestamp('ended_at', { withTimezone: true }),
    /** `ENDED_BY_STAFF` | `EXPIRED`. Null while live. */
    endedReason: text('ended_reason'),
    /**
     * The consumer session this start minted for the subject (revised 2026-12-06). Ending the
     * impersonation revokes it, so the admin's tab stops working at once rather than lingering
     * until the window lapses.
     *
     * Soft: `identity.sessions` is another schema. Nullable because a row written before the
     * session exists, or by a future start that mints none, is still a valid record of the act.
     */
    sessionId: uuid('session_id'),
    ip: inet('ip'),
    userAgent: text('user_agent'),
  },
  (table) => [
    check('impersonation_reason_present', sql`length(btrim(${table.reason})) > 0`),
    // Nobody impersonates themselves. It would be a pointless row, and a harmless-looking way to
    // put an "impersonating" banner on your own session.
    check('impersonation_not_self', sql`${table.staffUserId} <> ${table.subjectUserId}`),
    check('impersonation_window_forward', sql`${table.expiresAt} > ${table.startedAt}`),
    // The live-session lookup, run on every request an impersonated principal makes.
    index('impersonation_staff_idx').on(table.staffUserId, table.endedAt),
    index('impersonation_subject_idx').on(table.subjectUserId, table.startedAt.desc().nullsFirst()),
  ],
);
