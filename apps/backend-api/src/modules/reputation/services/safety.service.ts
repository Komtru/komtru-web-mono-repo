// I4: block someone, or report them, from their profile and before any trade exists. A block is enforced
// where a proposal is sent (`isBlockedBy`, wired into trades by the registry); a report is a record
// TrustOps reads, and the person reported is never told.
import { and, eq } from 'drizzle-orm';
import type { Db } from '../../../db/index.js';
import { ApiError } from '../../../platform/errors.js';
import { publish } from '../../../platform/events/publish.js';
import { reputationUserReported } from '../domain/events.js';
import { userBlocks, userReports, type ReportReason } from '../infrastructure/postgres/schema/index.js';
import { findSubjectBySlug } from './subject.js';

const notFound = (): ApiError => new ApiError(404, 'NOT_FOUND', 'No Trust Passport here');

async function target(db: Db, me: string, slug: string): Promise<string> {
  const subject = await findSubjectBySlug(db, slug);
  if (!subject) throw notFound();
  if (subject.userId === me) {
    throw new ApiError(422, 'VALIDATION_FAILED', 'That is your own profile');
  }
  return subject.userId;
}

export async function relationship(db: Db, me: string, slug: string): Promise<{ blocked: boolean }> {
  const other = await target(db, me, slug);
  return { blocked: await isBlockedBy(db, me, other) };
}

export async function blockUser(db: Db, me: string, slug: string): Promise<{ blocked: true }> {
  const other = await target(db, me, slug);
  await db.insert(userBlocks).values({ blockerUserId: me, blockedUserId: other }).onConflictDoNothing();
  return { blocked: true };
}

export async function unblockUser(db: Db, me: string, slug: string): Promise<{ blocked: false }> {
  const other = await target(db, me, slug);
  await db
    .delete(userBlocks)
    .where(and(eq(userBlocks.blockerUserId, me), eq(userBlocks.blockedUserId, other)));
  return { blocked: false };
}

export async function reportUser(
  db: Db,
  input: { userId: string; slug: string; reason: ReportReason; details: string | null },
): Promise<{ reportId: string }> {
  const subjectUserId = await target(db, input.userId, input.slug);
  return db.transaction(async (tx) => {
    const [row] = await tx
      .insert(userReports)
      .values({
        reporterUserId: input.userId,
        subjectUserId,
        reason: input.reason,
        details: input.details,
      })
      .returning({ id: userReports.id });
    if (!row) throw new Error('reputation: the report insert returned no row');
    await publish(tx, reputationUserReported, {
      payload: {
        reportId: row.id,
        reporterUserId: input.userId,
        subjectUserId,
        reason: input.reason,
      },
      aggregateType: 'reputation.user',
      aggregateId: subjectUserId,
      actor: { type: 'CONSUMER', id: input.userId },
    });
    return { reportId: row.id };
  });
}

/** True when `blocker` has blocked `blocked`. Trades asks this before a proposal reaches a person. */
export async function isBlockedBy(
  db: Pick<Db, 'select'>,
  blockerUserId: string,
  blockedUserId: string,
): Promise<boolean> {
  const [row] = await db
    .select({ blocker: userBlocks.blockerUserId })
    .from(userBlocks)
    .where(and(eq(userBlocks.blockerUserId, blockerUserId), eq(userBlocks.blockedUserId, blockedUserId)))
    .limit(1);
  return row !== undefined;
}
