// Writing the admin action log (T-103, M14). One row per admin request, from the platform's
// `onAdminAction` hook — never called by a handler, because a handler that has to remember is a
// handler that will forget.
//
// **A failure here fails the request**, unlike the access-denial hook beside it. An administrative
// action that happened with nothing recording it is precisely what M14 exists to prevent, and "the
// log insert failed" is not a reason to let one through unrecorded. The route has usually already
// committed its own transaction by the time this runs — the hook is after the handler, with the
// real outcome — so the caller sees a 500 over work that did happen. That is the right way round:
// a 500 is investigated, a silent gap in the audit trail is not.
import type { Db } from '../../../db/index.js';
import type { AdminActionRecord } from '../../../platform/http/mount.js';
import { routeLabel } from '../../../platform/http/route.js';
import { adminActionLog } from '../infrastructure/postgres/schema/actionLog.js';
import type { Tx } from '../../../platform/events/publish.js';

/** What the request itself carries. Already run through `net.isIP` by the request helpers. */
export interface RequestFacts {
  ip: string | null;
  userAgent: string | null;
  correlationId: string | null;
}

export interface AdminActionRow {
  actorUserId: string;
  actorSessionId: string | null;
  action: string;
  route: string;
  outcome: 'SUCCESS' | 'FAILURE' | 'DENIED';
  reason: string | null;
  subjectType: string | null;
  subjectId: string | null;
  impersonatedUserId: string | null;
  ip: string | null;
  userAgent: string | null;
  correlationId: string | null;
  metadata: Record<string, unknown> | null;
}

/** The insert, on a caller's transaction when there is one. Nothing here decides anything. */
export const writeAdminAction = (tx: Pick<Tx, 'insert'>, row: AdminActionRow): Promise<unknown> =>
  tx.insert(adminActionLog).values(row).execute();

/**
 * Turns one request into one row.
 *
 * Separated from the insert so it can be tested as a pure function: what ends up in the log is a
 * decision ("a denial is recorded", "an impersonated request names both people"), and a decision
 * tested through a database is a decision tested slowly and incompletely.
 */
export function rowFor(record: AdminActionRecord, facts: RequestFacts): AdminActionRow | null {
  const principal = record.actor.principal;
  // No principal means no admin action: an anonymous caller is answered 401 before the route runs,
  // and a row with no actor would say an administrator did something when none was present.
  if (!principal) return null;
  // Who answers for this, and whose account it happened to.
  //
  // On an impersonated session the principal IS the subject, so reading `userId` as the actor would
  // file the staff member's work under the customer's name — the precise thing this log exists to
  // make impossible. The staff member is the actor; the subject is who it was done to. Off
  // impersonation the two collapse and `impersonated_user_id` stays null, which is why every
  // pre-existing admin row keeps its meaning.
  const staffDriving = principal.impersonatedByUserId ?? null;
  return {
    actorUserId: staffDriving ?? principal.userId,
    actorSessionId: principal.sessionId,
    action: record.action,
    route: routeLabel(record.route),
    outcome: record.outcome,
    reason: record.reason,
    subjectType: record.subject?.type ?? null,
    subjectId: record.subject?.id ?? null,
    // Set when the staff member is acting as somebody: the subject is this session's own user.
    // Reading it from the principal rather than from the handler means an impersonated request
    // cannot be written as an ordinary one.
    impersonatedUserId: staffDriving === null ? null : principal.userId,
    ip: facts.ip,
    userAgent: facts.userAgent,
    correlationId: facts.correlationId,
    metadata: record.metadata,
  };
}

/** The hook the platform calls. Returns without a write when there is no administrator to name. */
export const recordAdminAction =
  (db: () => Db, factsOf: (record: AdminActionRecord) => RequestFacts) =>
  async (record: AdminActionRecord): Promise<void> => {
    const row = rowFor(record, factsOf(record));
    if (row === null) return;
    await writeAdminAction(db(), row);
  };
