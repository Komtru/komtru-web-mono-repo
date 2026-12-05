// Starting, reading and ending an impersonation session (T-103, M14). Every judgement is in
// domain/impersonation.ts; this gathers the facts and carries out the answer.
import { and, eq, isNull } from 'drizzle-orm';
import type { Db } from '../../../db/index.js';
import { ApiError } from '../../../platform/errors.js';
import type { Tx } from '../../../platform/events/publish.js';
import { expiryFor, isLive, refuseStart, type ImpersonationRefusal } from '../domain/impersonation.js';
import { impersonationSessions } from '../infrastructure/postgres/schema/impersonation.js';

/** What the service needs. Narrow on purpose: this module owns no roster and reads one elsewhere. */
export interface ImpersonationDeps {
  db: Db;
  now: () => Date;
  /** `administration.impersonation_timeout_minutes`, read per start and then snapshotted. */
  windowMinutes: () => Promise<number>;
  /** Identity's answer, because identity owns the roster (decision C2). */
  subjectFacts: (
    tx: Tx,
    userId: string,
  ) => Promise<{ userId: string; status: string; isStaff: boolean } | null>;
  /**
   * Writes the row the SUBJECT sees in their own activity. Identity's audit log, not this
   * module's: "somebody looked at your account" is a fact about that account, and the person it
   * happened to reads it in the one place their own history lives.
   */
  tellTheSubject: (
    tx: Tx,
    input: { staffUserId: string; subjectUserId: string; reason: string; event: 'STARTED' | 'ENDED' },
  ) => Promise<void>;
}

export interface ImpersonationView {
  id: string;
  staffUserId: string;
  subjectUserId: string;
  reason: string;
  startedAt: string;
  expiresAt: string;
  endedAt: string | null;
  endedReason: string | null;
}

const REFUSALS: Record<ImpersonationRefusal, { title: string; detail: string }> = {
  SELF: {
    title: 'You cannot view your own account this way',
    detail: 'Impersonation shows you what somebody else sees. Your own account you can simply use.',
  },
  ALREADY_ACTIVE: {
    title: 'You are already viewing an account',
    detail:
      'One session at a time, so the record can always say who you were acting as. Stop the current one first.',
  },
  SUBJECT_IS_STAFF: {
    title: 'Staff accounts cannot be viewed this way',
    detail:
      'Impersonating a colleague would run their permissions under your name. Ask them, or use the audit trail.',
  },
  SUBJECT_NOT_ACTIVE: {
    title: 'There is nothing to view on this account',
    detail: 'It is closed or erased. Its history is in the audit trail; the account itself is not usable.',
  },
};

const refused = (refusal: ImpersonationRefusal): ApiError =>
  new ApiError(409, 'CONFLICT', REFUSALS[refusal].title, REFUSALS[refusal].detail, undefined, {
    refusal,
  });

const notFound = (): ApiError =>
  new ApiError(404, 'NOT_FOUND', 'No session', 'You are not viewing anybody’s account.');

const view = (row: typeof impersonationSessions.$inferSelect): ImpersonationView => ({
  id: row.id,
  staffUserId: row.staffUserId,
  subjectUserId: row.subjectUserId,
  reason: row.reason,
  startedAt: row.startedAt.toISOString(),
  expiresAt: row.expiresAt.toISOString(),
  endedAt: row.endedAt?.toISOString() ?? null,
  endedReason: row.endedReason,
});

/**
 * The live session for a staff member, or null.
 *
 * Liveness is decided against the clock, not against `ended_at` alone (domain/impersonation.ts):
 * an expired row that no sweep has reached yet is already dead, and nothing is allowed to depend
 * on the sweep having run.
 */
export async function liveSessionFor(
  tx: Pick<Tx, 'select'>,
  staffUserId: string,
  now: Date,
): Promise<ImpersonationView | null> {
  const [row] = await tx
    .select()
    .from(impersonationSessions)
    .where(and(eq(impersonationSessions.staffUserId, staffUserId), isNull(impersonationSessions.endedAt)))
    .limit(1);
  if (!row || !isLive(row, now)) return null;
  return view(row);
}

/** Begins one. Reason-required — the column refuses an empty one and so does the route's body. */
export async function startImpersonation(
  deps: ImpersonationDeps,
  input: {
    staffUserId: string;
    subjectUserId: string;
    reason: string;
    ip: string | null;
    userAgent: string | null;
  },
): Promise<ImpersonationView> {
  // Read before the transaction opens, as the convention is: the settings accessor goes to Redis.
  const windowMinutes = await deps.windowMinutes();

  return deps.db.transaction(async (tx) => {
    const subject = await deps.subjectFacts(tx, input.subjectUserId);
    if (!subject) {
      throw new ApiError(404, 'NOT_FOUND', 'No such person', 'That account does not exist.');
    }
    const live = await liveSessionFor(tx, input.staffUserId, deps.now());
    const refusal = refuseStart({
      staffUserId: input.staffUserId,
      subject,
      liveSessionCount: live ? 1 : 0,
    });
    if (refusal) throw refused(refusal);

    const startedAt = deps.now();
    const [row] = await tx
      .insert(impersonationSessions)
      .values({
        staffUserId: input.staffUserId,
        subjectUserId: input.subjectUserId,
        reason: input.reason,
        startedAt,
        expiresAt: expiryFor(startedAt, windowMinutes),
        ip: input.ip,
        userAgent: input.userAgent,
      })
      .returning();
    if (!row) throw new Error('impersonation: the insert returned nothing');

    await deps.tellTheSubject(tx, {
      staffUserId: input.staffUserId,
      subjectUserId: input.subjectUserId,
      reason: input.reason,
      event: 'STARTED',
    });
    return view(row);
  });
}

/**
 * Ends it. Idempotent: ending a session that already ended answers with it rather than refusing,
 * because a staff member pressing "stop" twice has not done anything wrong.
 */
export async function endImpersonation(
  deps: ImpersonationDeps,
  input: { staffUserId: string },
): Promise<ImpersonationView> {
  return deps.db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(impersonationSessions)
      .where(
        and(eq(impersonationSessions.staffUserId, input.staffUserId), isNull(impersonationSessions.endedAt)),
      )
      .for('update')
      .limit(1);
    if (!row) throw notFound();

    const now = deps.now();
    // An expired row is closed as EXPIRED even though a person pressed stop: the window had
    // already run out, and the record should say what actually ended it.
    const endedReason = isLive(row, now) ? 'ENDED_BY_STAFF' : 'EXPIRED';
    const [ended] = await tx
      .update(impersonationSessions)
      .set({ endedAt: now, endedReason })
      .where(eq(impersonationSessions.id, row.id))
      .returning();
    if (!ended) throw new Error('impersonation: the update returned nothing');

    if (endedReason === 'ENDED_BY_STAFF') {
      await deps.tellTheSubject(tx, {
        staffUserId: row.staffUserId,
        subjectUserId: row.subjectUserId,
        reason: row.reason,
        event: 'ENDED',
      });
    }
    return view(ended);
  });
}
