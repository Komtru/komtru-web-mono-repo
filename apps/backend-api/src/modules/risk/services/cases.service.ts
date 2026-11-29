// The fraud review queue (OP-17) and one review (OP-18). The universal case index holds the clock and the owner;
// this is what is specific to fraud: the pattern, the evidence from what the platform already knows, the
// restrictions, and the one decision a person records.
import { and, asc, count, desc, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import type { Db } from '../../../db/index.js';
import { publish, type Tx } from '../../../platform/events/publish.js';
import { adviseOnCase, caseIndex, closeCaseForSubject, decideCase, takeCase } from '../../cases/index.js';
import { users } from '../../identity/index.js';
import { reputationProfiles, userReports } from '../../reputation/index.js';
import {
  MANUAL,
  canTransition,
  reviewCode,
  type Resolution,
  type ReviewStatus,
  type ReviewView,
} from '../domain/cases.js';
import { riskCaseResolved } from '../domain/events.js';
import { isInForce, type RestrictionType } from '../domain/restrictions.js';
import { kindOf, type SignalCategory } from '../domain/signals.js';
import { fraudReviewCases, type ReviewCaseRow } from '../infrastructure/postgres/schema/cases.js';
import { accountRestrictions, type RestrictionRow } from '../infrastructure/postgres/schema/restrictions.js';
import { riskRules, riskRuleTriggers } from '../infrastructure/postgres/schema/rules.js';
import { riskProfiles, riskSignals } from '../infrastructure/postgres/schema/signals.js';
import { RISK_AUDIT, auditRisk } from './audit.js';
import type {
  EvidenceRow,
  RestrictionView,
  ReviewCounts,
  ReviewDetail,
  ReviewListItem,
  SubjectView,
  TimelineEntry,
} from './caseViews.js';
import { forbidden, invalidTransition, notFound } from './errors.js';
import type { RiskPorts, StaffActor } from './ports.js';
import { liftInTransaction, lockUser, requestInTransaction } from './restrictions.service.js';
import { caseSubjectFor, openOrJoinReview } from './reviewCases.js';

type Reader = Pick<Db, 'select'>;

/** Every decision on a fraud case cites the module's own rule: flag and hold, never silently ban (M13 D1). */
export const POLICY_CITATION = 'M13 D1';

const isoOrNull = (value: Date | null): string | null => value?.toISOString() ?? null;

// --- the queue ----------------------------------------------------------------------------------

const LIVE = ['OPEN', 'IN_REVIEW'] as const;

function viewWhere(view: ReviewView) {
  switch (view) {
    case 'open':
      return inArray(fraudReviewCases.status, [...LIVE]);
    case 'resolved':
      return inArray(fraudReviewCases.status, ['CLEARED', 'CONFIRMED_FRAUD', 'ESCALATED']);
    default:
      return and(
        inArray(fraudReviewCases.status, [...LIVE]),
        eq(fraudReviewCases.category, view.toUpperCase() as SignalCategory),
      );
  }
}

export async function reviewCounts(db: Reader): Promise<ReviewCounts> {
  const rows = await db
    .select({ category: fraudReviewCases.category, n: count() })
    .from(fraudReviewCases)
    .where(inArray(fraudReviewCases.status, [...LIVE]))
    .groupBy(fraudReviewCases.category);
  const by = (category: SignalCategory) => rows.find((row) => row.category === category)?.n ?? 0;
  return {
    open: rows.reduce((sum, row) => sum + row.n, 0),
    identity: by('IDENTITY'),
    payments: by('PAYMENTS'),
    behaviour: by('BEHAVIOUR'),
  };
}

export async function listReviews(
  db: Reader,
  input: { view: ReviewView; page: number; limit: number; now?: Date },
) {
  const now = input.now ?? new Date();
  const where = viewWhere(input.view);
  const [totalRow] = await db.select({ n: count() }).from(fraudReviewCases).where(where);
  const rows = await db
    .select({
      review: fraudReviewCases,
      slaDueAt: caseIndex.slaDueAt,
      ownerUserId: caseIndex.ownerUserId,
      publicId: users.publicId,
      username: users.username,
      signals30d: riskProfiles.signalCount30d,
    })
    .from(fraudReviewCases)
    .leftJoin(caseIndex, eq(caseIndex.id, fraudReviewCases.caseIndexId))
    .leftJoin(users, eq(users.id, fraudReviewCases.userId))
    .leftJoin(riskProfiles, eq(riskProfiles.userId, fraudReviewCases.userId))
    .where(where)
    // "Ranked by what they put at risk": the clock that runs out first, then the louder person.
    .orderBy(
      input.view === 'resolved' ? desc(fraudReviewCases.resolvedAt) : asc(caseIndex.slaDueAt),
      desc(riskProfiles.score),
      asc(fraudReviewCases.openedAt),
    )
    .limit(input.limit)
    .offset((input.page - 1) * input.limit);

  const userIds = [...new Set(rows.map((row) => row.review.userId))];
  const standing = userIds.length
    ? await db
        .select()
        .from(accountRestrictions)
        .where(and(inArray(accountRestrictions.userId, userIds), isNull(accountRestrictions.liftedAt)))
    : [];
  const inForce = (userId: string): number =>
    standing.filter(
      (row) =>
        row.userId === userId &&
        isInForce({ status: row.status as 'ACTIVE', expiresAt: row.expiresAt, liftedAt: row.liftedAt }, now),
    ).length;

  const items: ReviewListItem[] = rows.map((row) => ({
    id: row.review.id,
    code: reviewCode(row.review.caseNumber),
    status: row.review.status as ReviewStatus,
    category: row.review.category as SignalCategory,
    title: row.review.openedReason,
    subject: { userId: row.review.userId, publicId: row.publicId ?? '', username: row.username ?? null },
    signals30d: row.signals30d ?? 0,
    restrictionsInForce: inForce(row.review.userId),
    slaDueAt: isoOrNull(row.slaDueAt),
    ownerUserId: row.ownerUserId,
    openedAt: row.review.openedAt.toISOString(),
    resolvedAt: isoOrNull(row.review.resolvedAt),
  }));
  return { items, page: input.page, limit: input.limit, total: totalRow?.n ?? 0 };
}

// --- one review ---------------------------------------------------------------------------------

async function findReview(db: Reader, id: string): Promise<ReviewCaseRow> {
  const [row] = await db.select().from(fraudReviewCases).where(eq(fraudReviewCases.id, id));
  if (!row) throw notFound('review');
  return row;
}

async function subjectOf(db: Reader, userId: string): Promise<SubjectView> {
  const [row] = await db
    .select({
      publicId: users.publicId,
      username: users.username,
      status: users.status,
      verificationLevel: users.verificationLevel,
    })
    .from(users)
    .where(eq(users.id, userId));
  if (!row) throw notFound('person');
  return { userId, ...row };
}

const LEVEL_LABEL: Record<string, string> = {
  UNVERIFIED: 'Not verified',
  BASIC: 'Basic',
  STANDARD: 'Standard',
  ENHANCED: 'Enhanced',
  BUSINESS: 'Business',
};

async function evidenceFor(db: Reader, subject: SubjectView): Promise<EvidenceRow[]> {
  const [profile] = await db
    .select()
    .from(reputationProfiles)
    .where(eq(reputationProfiles.userId, subject.userId));
  const [reports] = await db
    .select({ n: count() })
    .from(userReports)
    .where(
      and(
        eq(userReports.subjectUserId, subject.userId),
        sql`${userReports.createdAt} > now() - interval '30 days'`,
      ),
    );
  const [shared] = await db
    .select({ n: count() })
    .from(riskSignals)
    .where(and(eq(riskSignals.userId, subject.userId), eq(riskSignals.signalType, 'DEVICE_SHARED')));

  const completed = profile?.completedTrades ?? 0;
  const cancelled = profile?.cancelledTrades ?? 0;
  const atFault = profile?.disputesAtFault ?? 0;
  const reportCount = reports?.n ?? 0;
  const sharedCount = shared?.n ?? 0;
  const verified = subject.verificationLevel !== 'UNVERIFIED';
  return [
    {
      check: 'Identity',
      result: LEVEL_LABEL[subject.verificationLevel] ?? subject.verificationLevel,
      tone: verified ? 'ok' : 'watch',
      source: 'Provider',
    },
    {
      check: 'Account standing',
      result: subject.status === 'ACTIVE' ? 'Active' : subject.status.toLowerCase().replaceAll('_', ' '),
      tone: subject.status === 'ACTIVE' ? 'ok' : 'concern',
      source: 'Accounts',
    },
    {
      check: 'Trade history',
      result: `${completed} completed · ${cancelled} cancelled`,
      tone: cancelled > completed ? 'concern' : cancelled > 0 ? 'watch' : 'ok',
      source: 'Trades',
    },
    {
      check: 'Disputes lost',
      result: atFault === 0 ? 'None' : `${atFault} at fault`,
      tone: atFault === 0 ? 'ok' : 'concern',
      source: 'Disputes',
    },
    {
      check: 'Reports from members',
      result: reportCount === 0 ? 'None in 30 days' : `${reportCount} in 30 days`,
      tone: reportCount === 0 ? 'ok' : 'concern',
      source: 'Reports',
    },
    {
      check: 'Shared devices',
      result:
        sharedCount === 0
          ? 'None seen'
          : `Seen on ${sharedCount} shared-device sign-up${sharedCount === 1 ? '' : 's'}`,
      tone: sharedCount === 0 ? 'ok' : 'watch',
      source: 'Devices',
    },
  ];
}

async function timelineFor(db: Reader, review: ReviewCaseRow): Promise<TimelineEntry[]> {
  const signals = await db
    .select()
    .from(riskSignals)
    .where(eq(riskSignals.userId, review.userId))
    .orderBy(desc(riskSignals.occurredAt))
    .limit(40);
  const triggers = await db
    .select({ at: riskRuleTriggers.occurredAt, description: riskRules.description, code: riskRules.code })
    .from(riskRuleTriggers)
    .innerJoin(riskRules, eq(riskRules.code, riskRuleTriggers.ruleCode))
    .where(eq(riskRuleTriggers.userId, review.userId))
    .orderBy(desc(riskRuleTriggers.occurredAt))
    .limit(10);
  const restrictions = await db
    .select()
    .from(accountRestrictions)
    .where(eq(accountRestrictions.userId, review.userId))
    .orderBy(desc(accountRestrictions.createdAt))
    .limit(10);

  const entries: TimelineEntry[] = [
    ...signals.map<TimelineEntry>((signal) => ({
      at: signal.occurredAt.toISOString(),
      kind: 'SIGNAL',
      title: kindOf(signal.signalType).label,
      detail: null,
    })),
    ...triggers.map<TimelineEntry>((trigger) => ({
      at: trigger.at.toISOString(),
      kind: 'RULE',
      title: 'Pattern flagged',
      detail: trigger.description,
    })),
    ...restrictions.map<TimelineEntry>((row) => ({
      at: row.createdAt.toISOString(),
      kind: 'RESTRICTION',
      title:
        row.status === 'PENDING_APPROVAL'
          ? 'A restriction was asked for'
          : row.status === 'REJECTED'
            ? 'A restriction was refused'
            : 'A restriction was applied',
      detail: row.reason,
    })),
    {
      at: review.openedAt.toISOString(),
      kind: 'CASE',
      title: 'Review opened',
      detail: review.openedReason,
    },
    ...(review.resolvedAt
      ? [
          {
            at: review.resolvedAt.toISOString(),
            kind: 'DECISION' as const,
            title: `Resolved: ${review.status.toLowerCase().replaceAll('_', ' ')}`,
            detail: review.resolutionNotes,
          },
        ]
      : []),
  ];
  return entries.sort((a, b) => a.at.localeCompare(b.at));
}

export async function restrictionViews(
  db: Reader,
  userId: string,
  viewerUserId: string,
  now: Date,
): Promise<RestrictionView[]> {
  const rows = await db
    .select()
    .from(accountRestrictions)
    .where(
      and(
        eq(accountRestrictions.userId, userId),
        or(isNull(accountRestrictions.liftedAt), sql`${accountRestrictions.status} = 'PENDING_APPROVAL'`),
      ),
    )
    .orderBy(desc(accountRestrictions.createdAt));
  return rows
    .filter((row) => row.status !== 'REJECTED')
    .map((row) => toRestrictionView(row, viewerUserId, now))
    .filter((row) => row.status === 'PENDING_APPROVAL' || row.canLift);
}

export function toRestrictionView(row: RestrictionRow, viewerUserId: string, now: Date): RestrictionView {
  const live = isInForce(
    { status: row.status as 'ACTIVE', expiresAt: row.expiresAt, liftedAt: row.liftedAt },
    now,
  );
  return {
    id: row.id,
    type: row.type as RestrictionType,
    status: row.status,
    sourceType: row.sourceType,
    reason: row.reason,
    requestedBy: row.requestedBy,
    createdAt: row.createdAt.toISOString(),
    appliedAt: isoOrNull(row.appliedAt),
    expiresAt: isoOrNull(row.expiresAt),
    requestedHours: row.requestedHours,
    canDecide:
      row.status === 'PENDING_APPROVAL' && row.requestedBy !== null && row.requestedBy !== viewerUserId,
    canLift: live,
  };
}

export async function getReview(
  db: Db,
  input: { id: string; viewerUserId: string; singleReviewerMaxHours: number; now?: Date },
): Promise<ReviewDetail> {
  const now = input.now ?? new Date();
  const review = await findReview(db, input.id);
  const subject = await subjectOf(db, review.userId);
  const [list] = (await listReviewsById(db, [review.id], now)).slice(0, 1);
  if (!list) throw notFound('review');

  const advisory = review.caseIndexId
    ? await adviseOnCase(db, review.caseIndexId, undefined, now)
        .then((a) => ({ label: a.label, suggestion: a.suggestion, rationale: a.rationale }))
        .catch(() => null)
    : null;
  const live = review.status === 'OPEN' || review.status === 'IN_REVIEW';
  const isOwner = review.assignedReviewerId === input.viewerUserId;
  return {
    ...list,
    openedReason: review.openedReason,
    resolutionNotes: review.resolutionNotes,
    advisory,
    timeline: await timelineFor(db, review),
    evidence: await evidenceFor(db, subject),
    restrictions: await restrictionViews(db, review.userId, input.viewerUserId, now),
    viewer: {
      canTake:
        review.status === 'OPEN' &&
        review.assignedReviewerId === null &&
        review.userId !== input.viewerUserId,
      isOwner,
      canDecide: live && review.status === 'IN_REVIEW' && isOwner,
    },
    singleReviewerMaxHours: input.singleReviewerMaxHours,
  };
}

async function listReviewsById(db: Reader, ids: string[], now: Date): Promise<ReviewListItem[]> {
  const rows = await db
    .select({
      review: fraudReviewCases,
      slaDueAt: caseIndex.slaDueAt,
      ownerUserId: caseIndex.ownerUserId,
      publicId: users.publicId,
      username: users.username,
      signals30d: riskProfiles.signalCount30d,
    })
    .from(fraudReviewCases)
    .leftJoin(caseIndex, eq(caseIndex.id, fraudReviewCases.caseIndexId))
    .leftJoin(users, eq(users.id, fraudReviewCases.userId))
    .leftJoin(riskProfiles, eq(riskProfiles.userId, fraudReviewCases.userId))
    .where(inArray(fraudReviewCases.id, ids));
  const standing = await db
    .select()
    .from(accountRestrictions)
    .where(
      and(
        inArray(
          accountRestrictions.userId,
          rows.map((row) => row.review.userId),
        ),
        isNull(accountRestrictions.liftedAt),
      ),
    );
  return rows.map((row) => ({
    id: row.review.id,
    code: reviewCode(row.review.caseNumber),
    status: row.review.status as ReviewStatus,
    category: row.review.category as SignalCategory,
    title: row.review.openedReason,
    subject: { userId: row.review.userId, publicId: row.publicId ?? '', username: row.username ?? null },
    signals30d: row.signals30d ?? 0,
    restrictionsInForce: standing.filter(
      (s) =>
        s.userId === row.review.userId &&
        isInForce({ status: s.status as 'ACTIVE', expiresAt: s.expiresAt, liftedAt: s.liftedAt }, now),
    ).length,
    slaDueAt: isoOrNull(row.slaDueAt),
    ownerUserId: row.ownerUserId,
    openedAt: row.review.openedAt.toISOString(),
    resolvedAt: isoOrNull(row.review.resolvedAt),
  }));
}

// --- opening by hand ----------------------------------------------------------------------------

/** A staff member opens a review on a person: a UUID, or the `KMT-U-…` reference they can read off a screen. */
export async function openManualReview(
  deps: { db: Db },
  input: { actor: StaffActor; subject: string; category: SignalCategory; reason: string },
): Promise<ReviewCaseRow> {
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(input.subject);
  const [target] = await deps.db
    .select({ id: users.id })
    .from(users)
    .where(isUuid ? eq(users.id, input.subject.toLowerCase()) : eq(users.publicId, input.subject.trim()));
  if (!target) throw notFound('person');
  if (target.id === input.actor.userId) throw forbidden('You cannot open a review on your own account');
  return deps.db.transaction(async (tx) => {
    await lockUser(tx, target.id);
    const { review, created } = await openOrJoinReview(tx, {
      userId: target.id,
      category: input.category,
      reason: input.reason,
      triggeredBy: MANUAL,
      openedBy: input.actor.userId,
    });
    await auditRisk(tx, input.actor, RISK_AUDIT.CASE_OPENED, {
      subjectUserId: target.id,
      reason: input.reason,
      metadata: { reviewCaseId: review.id, created },
    });
    return review;
  });
}

// --- taking and deciding ------------------------------------------------------------------------

export async function takeReview(
  deps: { db: Db },
  input: { actor: StaffActor; id: string },
): Promise<ReviewCaseRow> {
  const review = await findReview(deps.db, input.id);
  if (review.userId === input.actor.userId) throw forbidden('You cannot review your own account');
  if (review.assignedReviewerId === input.actor.userId && review.status === 'IN_REVIEW') return review;
  if (!canTransition(review.status as ReviewStatus, 'IN_REVIEW') || !review.caseIndexId) {
    throw invalidTransition(
      'This review cannot be taken',
      `It is ${review.status.toLowerCase().replace('_', ' ')}.`,
    );
  }
  // The universal case first: it is idempotent for the same person and refuses a case someone else holds.
  await takeCase(deps.db, { actor: input.actor, caseId: review.caseIndexId });
  return deps.db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(fraudReviewCases)
      .where(eq(fraudReviewCases.id, input.id))
      .for('update');
    if (!row) throw notFound('review');
    if (row.status === 'IN_REVIEW' && row.assignedReviewerId === input.actor.userId) return row;
    if (!canTransition(row.status as ReviewStatus, 'IN_REVIEW')) {
      throw invalidTransition(
        'This review cannot be taken',
        `It is ${row.status.toLowerCase().replace('_', ' ')}.`,
      );
    }
    const [updated] = await tx
      .update(fraudReviewCases)
      .set({ status: 'IN_REVIEW', assignedReviewerId: input.actor.userId })
      .where(eq(fraudReviewCases.id, input.id))
      .returning();
    await auditRisk(tx, input.actor, RISK_AUDIT.CASE_TAKEN, {
      subjectUserId: row.userId,
      reason: 'Took the review',
      metadata: { reviewCaseId: row.id },
    });
    return updated ?? row;
  });
}

/** The live review a decision is about, locked, and proven to be this person's to decide. */
async function lockOwnedReview(tx: Tx, id: string, actor: StaffActor): Promise<ReviewCaseRow> {
  const [row] = await tx.select().from(fraudReviewCases).where(eq(fraudReviewCases.id, id)).for('update');
  if (!row) throw notFound('review');
  if (row.status !== 'IN_REVIEW') {
    throw invalidTransition(
      'This review is not open for a decision',
      `It is ${row.status.toLowerCase().replace('_', ' ')}.`,
    );
  }
  if (row.assignedReviewerId !== actor.userId) {
    throw forbidden('Take this review first', 'Only the person who took it can decide it.');
  }
  return row;
}

export interface CaseRestrictionInput {
  actor: StaffActor;
  id: string;
  type: RestrictionType;
  hours: number | null;
  reason: string;
}

/** A restriction asked for from inside a review (OP-18 "Your action"). */
export async function restrictFromReview(
  deps: { db: Db; ports: RiskPorts; singleReviewerMaxHours: () => Promise<number>; now?: () => Date },
  input: CaseRestrictionInput,
) {
  const limit = await deps.singleReviewerMaxHours();
  return deps.db.transaction(async (tx) => {
    const review = await lockOwnedReview(tx, input.id, input.actor);
    return requestInTransaction(tx, deps, {
      actor: input.actor,
      userId: review.userId,
      type: input.type,
      hours: input.hours,
      reason: input.reason,
      reviewCaseId: review.id,
      singleReviewerMaxHours: limit,
    });
  });
}

export async function resolveReview(
  deps: {
    db: Db;
    ports: RiskPorts;
    singleReviewerMaxHours: () => Promise<number>;
    now?: () => Date;
  },
  input: { actor: StaffActor; id: string; outcome: Resolution; reason: string },
): Promise<ReviewCaseRow> {
  const now = deps.now?.() ?? new Date();
  const limit = await deps.singleReviewerMaxHours();
  return deps.db.transaction(async (tx) => {
    const review = await lockOwnedReview(tx, input.id, input.actor);
    if (!canTransition(review.status as ReviewStatus, input.outcome) || !review.caseIndexId) {
      throw invalidTransition('That outcome is not available');
    }
    // Same order as a signal (person, then case) so the two cannot deadlock.
    await lockUser(tx, review.userId);
    await decideCase(tx, {
      actor: input.actor,
      caseId: review.caseIndexId,
      outcome: input.outcome,
      reason: input.reason,
      policyCitation: POLICY_CITATION,
    });

    if (input.outcome === 'CLEARED') {
      // M13 §4: "CLEARED (restriction lifted early)". Only what a rule applied: a reviewer's own decision is
      // theirs to lift, on its own record.
      const ruleApplied = await tx
        .select({ id: accountRestrictions.id })
        .from(accountRestrictions)
        .where(
          and(
            eq(accountRestrictions.userId, review.userId),
            eq(accountRestrictions.sourceType, 'RULE'),
            eq(accountRestrictions.status, 'ACTIVE'),
            isNull(accountRestrictions.liftedAt),
            sql`${accountRestrictions.expiresAt} > ${now.toISOString()}::timestamptz`,
          ),
        );
      for (const row of ruleApplied) {
        await liftInTransaction(tx, deps.ports, {
          id: row.id,
          liftedBy: input.actor.userId,
          reason: `Review ${reviewCode(review.caseNumber)} cleared: ${input.reason}`,
          now,
        });
      }
    }
    if (input.outcome !== 'CONFIRMED_FRAUD') {
      // A request filed from a review that ended without fraud must not be approvable later.
      await tx
        .update(accountRestrictions)
        .set({
          status: 'REJECTED',
          liftedAt: now,
          liftedBy: input.actor.userId,
          liftReason: `Review ${reviewCode(review.caseNumber)} ended: ${input.outcome.toLowerCase()}`,
        })
        .where(
          and(
            eq(accountRestrictions.reviewCaseId, review.id),
            eq(accountRestrictions.status, 'PENDING_APPROVAL'),
          ),
        );
    }
    if (input.outcome === 'CONFIRMED_FRAUD') {
      // D1: a confirmed fraud is an indefinite freeze, by a human, and a second human approves it.
      const [standing] = await tx
        .select({ id: accountRestrictions.id })
        .from(accountRestrictions)
        .where(
          and(
            eq(accountRestrictions.userId, review.userId),
            eq(accountRestrictions.type, 'FULL_FREEZE'),
            // Only an indefinite reviewer freeze stands in for D1's: a time-boxed rule freeze ends on its own.
            eq(accountRestrictions.sourceType, 'REVIEWER'),
            isNull(accountRestrictions.expiresAt),
            isNull(accountRestrictions.liftedAt),
            inArray(accountRestrictions.status, ['ACTIVE', 'PENDING_APPROVAL']),
          ),
        );
      if (!standing) {
        await requestInTransaction(tx, deps, {
          actor: input.actor,
          userId: review.userId,
          type: 'FULL_FREEZE',
          hours: null,
          reason: `Review ${reviewCode(review.caseNumber)} confirmed fraud: ${input.reason}`,
          reviewCaseId: review.id,
          singleReviewerMaxHours: limit,
        });
      }
    }

    const [updated] = await tx
      .update(fraudReviewCases)
      .set({
        status: input.outcome,
        resolvedAt: now,
        resolvedBy: input.actor.userId,
        resolutionNotes: input.reason,
      })
      .where(eq(fraudReviewCases.id, review.id))
      .returning();
    await closeCaseForSubject(tx, caseSubjectFor(review.id), input.outcome);
    await publish(tx, riskCaseResolved, {
      payload: { userId: review.userId, reviewCaseId: review.id, outcome: input.outcome },
      aggregateType: 'risk.review_case',
      aggregateId: review.id,
    });
    await auditRisk(tx, input.actor, RISK_AUDIT.CASE_RESOLVED, {
      subjectUserId: review.userId,
      reason: input.reason,
      metadata: { reviewCaseId: review.id, outcome: input.outcome },
    });
    return updated ?? review;
  });
}
