// Opening a fraud review (M13 §4): when a rule fires, a blocklist matches or a person opens one by hand, a human
// gets a case. One review is live per person at a time (a unique index says so): a second trigger adds to it.
// The case is also indexed in the universal case index as `FRAUD`, so it shows in My work and the work queue
// with a clock, and the advisory can speak to it.
import { and, eq, inArray, sql } from 'drizzle-orm';
import { publish, type Tx } from '../../../platform/events/publish.js';
import { registerCase, syncCaseFacts } from '../../cases/index.js';
import { reviewCode } from '../domain/cases.js';
import { riskRuleTriggered } from '../domain/events.js';
import type { SignalCategory } from '../domain/signals.js';
import { fraudReviewCases, type ReviewCaseRow } from '../infrastructure/postgres/schema/cases.js';
import { riskSignals } from '../infrastructure/postgres/schema/signals.js';

export const CASE_SUBJECT_TYPE = 'risk_review';

export const caseSubjectFor = (reviewCaseId: string) => ({
  type: 'FRAUD' as const,
  subjectType: CASE_SUBJECT_TYPE,
  subjectId: reviewCaseId,
});

/** What the advisory and the queue read: small, non-PII scalars. */
async function factsFor(tx: Tx, userId: string): Promise<{ signalCount: number }> {
  const [row] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(riskSignals)
    .where(and(eq(riskSignals.userId, userId), sql`${riskSignals.occurredAt} > now() - interval '30 days'`));
  return { signalCount: row?.n ?? 0 };
}

export interface OpenReviewInput {
  userId: string;
  category: SignalCategory;
  reason: string;
  /** A rule's code, `WATCHLIST_BLOCK` or `MANUAL`. */
  triggeredBy: string;
  openedBy?: string | null;
  priority?: 'NORMAL' | 'HIGH';
}

export async function liveReviewFor(tx: Tx, userId: string): Promise<ReviewCaseRow | undefined> {
  const [row] = await tx
    .select()
    .from(fraudReviewCases)
    .where(and(eq(fraudReviewCases.userId, userId), inArray(fraudReviewCases.status, ['OPEN', 'IN_REVIEW'])));
  return row;
}

/**
 * Opens the person's review, or returns the one already live (and refreshes its facts). Callers hold the
 * per-user lock (`lockUser`), which is what makes "find, else insert" safe; the unique index is the backstop.
 */
export async function openOrJoinReview(
  tx: Tx,
  input: OpenReviewInput,
): Promise<{ review: ReviewCaseRow; created: boolean }> {
  const existing = await liveReviewFor(tx, input.userId);
  const facts = await factsFor(tx, input.userId);
  if (existing) {
    await syncCaseFacts(tx, caseSubjectFor(existing.id), facts);
    return { review: existing, created: false };
  }
  const [inserted] = await tx
    .insert(fraudReviewCases)
    .values({
      userId: input.userId,
      category: input.category,
      openedReason: input.reason,
      triggeredBy: input.triggeredBy,
      openedBy: input.openedBy ?? null,
    })
    .returning();
  if (!inserted) throw new Error('risk: the review case insert returned no row');
  const registered = await registerCase(tx, {
    ...caseSubjectFor(inserted.id),
    // Neutral on purpose (D4): the universal case index is readable beyond risk staff, and a rule's name or
    // wording teaches a person what to change to evade it.
    title: `Fraud review ${reviewCode(inserted.caseNumber)}`,
    priority: input.priority ?? 'NORMAL',
    facts: { ...facts, category: input.category },
  });
  const [linked] = await tx
    .update(fraudReviewCases)
    .set({ caseIndexId: registered.case.id })
    .where(eq(fraudReviewCases.id, inserted.id))
    .returning();
  return { review: linked ?? inserted, created: true };
}

export async function publishRuleTriggered(
  tx: Tx,
  input: { userId: string; ruleCode: string; reviewCaseId: string | null },
): Promise<void> {
  await publish(tx, riskRuleTriggered, {
    payload: input,
    aggregateType: 'risk.user',
    aggregateId: input.userId,
  });
}
