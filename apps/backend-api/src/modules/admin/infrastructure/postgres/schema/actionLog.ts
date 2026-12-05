// `admin.admin_action_log` (T-103, M14): one row per admin request — who, what, on whom, and why.
//
// Append-only, like `identity.identity_audit_log`, and for the same reason: a row written by
// mistake cannot be taken back, which is the point of an audit log rather than a defect in it.
//
// **No foreign keys at all**, also like identity's. An admin row has to outlive the account it
// describes — a deleted user is exactly the case an investigation cares about — and a cascade
// would erase the evidence. The ids are plain uuids and may point at nothing.
//
// This table and `identity_audit_log` are deliberately not the same table. Identity's answers
// "what happened to this account": one row per auth-sensitive event, written by whichever service
// did the thing, with no reason column because most events have none to give. This one answers
// "what did this staff member do, and why": one row per *request*, written by shared middleware so
// no route can forget, with a reason the actor supplied. A staff action writes both, and the
// duplication is the point — the subject sees their row, TrustOps answers to this one.
import { bigserial, index, inet, jsonb, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { admin } from './columns.js';

export const adminActionLog = admin.table(
  'admin_action_log',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull().defaultNow(),
    /**
     * Never null. A system job is not an admin action, and a request with no principal never
     * reaches a STAFF route — so a null here would mean the middleware ran somewhere it should
     * not have, which is a bug rather than a row.
     */
    actorUserId: uuid('actor_user_id').notNull(),
    actorSessionId: uuid('actor_session_id'),
    /** The declared name, or the route label when the route declared none. */
    action: text('action').notNull(),
    /** `POST /admin/users/:id/roles` — the route, not the filled-in path, so rows group. */
    route: text('route').notNull(),
    /** SUCCESS | FAILURE | DENIED. A refusal is an administrative act and is recorded as one. */
    outcome: text('outcome').notNull(),
    /**
     * Why the actor says they did it. Null on a read, which declares `reason: 'NONE'`; required on
     * a mutating route, where the middleware refuses the request without one.
     */
    reason: text('reason'),
    /** What was acted on: `USER`, `TRADE`, `PARK_HUB`, … Set by the handler; never inferred. */
    subjectType: text('subject_type'),
    subjectId: text('subject_id'),
    /** Set when the request was made while impersonating, so the two records join up. */
    impersonatedUserId: uuid('impersonated_user_id'),
    ip: inet('ip'),
    userAgent: text('user_agent'),
    correlationId: uuid('correlation_id'),
    metadata: jsonb('metadata'),
  },
  (table) => [
    // nullsFirst() for the same reason identity's audit indexes carry it: `ORDER BY occurred_at
    // DESC` means DESC NULLS FIRST, and drizzle's bare .desc() emits NULLS LAST, whose pathkeys do
    // not match — every timeline then sorts the whole match set instead of walking the index.
    index('admin_action_actor_idx').on(table.actorUserId, table.occurredAt.desc().nullsFirst()),
    index('admin_action_subject_idx').on(
      table.subjectType,
      table.subjectId,
      table.occurredAt.desc().nullsFirst(),
    ),
    index('admin_action_action_idx').on(table.action, table.occurredAt.desc().nullsFirst()),
  ],
);
