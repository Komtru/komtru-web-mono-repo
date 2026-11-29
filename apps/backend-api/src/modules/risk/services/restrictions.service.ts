// Restrictions (M13 §3.5): what a rule or a reviewer decided a person may not do for a while. A restriction is a
// decision made from facts, so it always names its source (D2), and a rule's always ends (D1).
//
// Enforcement belongs to the module that does the thing (M13 §1: "M13 only requests a hold"): trades checks
// `isRestricted` before a proposal moves, and the ledger's own payout hold is placed here through a port, so a
// withdrawal in flight is refused where money moves.
import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import type { Db } from '../../../db/index.js';
import { publish, type Tx } from '../../../platform/events/publish.js';
import { riskRestrictionApplied, riskRestrictionLifted } from '../domain/events.js';
import {
  canApprove,
  expiryFor,
  isInForce,
  planReviewerRestriction,
  stopsPayouts,
  stopsTrading,
  type RestrictionType,
} from '../domain/restrictions.js';
import { accountRestrictions, type RestrictionRow } from '../infrastructure/postgres/schema/restrictions.js';
import { RISK_AUDIT, auditRisk } from './audit.js';
import { conflict, forbidden, invalid, notFound } from './errors.js';
import type { PayoutHoldKind, RiskPorts, StaffActor } from './ports.js';

type Reader = Pick<Db, 'select'>;

const asType = (value: string): RestrictionType => value as RestrictionType;

// --- reads (the gate) --------------------------------------------------------------------------

/** Every restriction in force on a person right now: approved, not lifted, not past its end. */
export async function activeRestrictions(
  db: Reader,
  userId: string,
  now: Date = new Date(),
): Promise<RestrictionRow[]> {
  const rows = await db
    .select()
    .from(accountRestrictions)
    .where(and(eq(accountRestrictions.userId, userId), isNull(accountRestrictions.liftedAt)))
    .orderBy(desc(accountRestrictions.createdAt));
  return rows.filter((row) =>
    isInForce({ status: row.status as 'ACTIVE', expiresAt: row.expiresAt, liftedAt: row.liftedAt }, now),
  );
}

/** The gate trades asks before a proposal is sent or accepted. A TRADE_HOLD or a FULL_FREEZE stops it. */
export async function isTradeRestricted(
  db: Reader,
  userId: string,
  now: Date = new Date(),
): Promise<boolean> {
  return (await activeRestrictions(db, userId, now)).some((row) => stopsTrading(asType(row.type)));
}

/** The same for a payout: the ledger enforces it with its own hold, this answers for anything that asks. */
export async function isPayoutRestricted(
  db: Reader,
  userId: string,
  now: Date = new Date(),
): Promise<boolean> {
  return (await activeRestrictions(db, userId, now)).some((row) => stopsPayouts(asType(row.type)));
}

// --- the ledger's hold --------------------------------------------------------------------------

async function placeLedgerHold(
  tx: Tx,
  ports: RiskPorts,
  row: Pick<RestrictionRow, 'id' | 'userId' | 'type' | 'sourceType' | 'sourceId' | 'reason'>,
  expiresAt: Date | null,
): Promise<string | null> {
  if (!stopsPayouts(asType(row.type)) || !ports.payoutHolds) return null;
  const hold = await ports.payoutHolds.place(tx, {
    userId: row.userId,
    holdType: row.type as PayoutHoldKind,
    source: row.sourceType === 'RULE' ? `RISK_RULE:${row.sourceId}` : `REVIEWER:${row.sourceId}`,
    reason: row.reason,
    expiresAt,
  });
  return hold.id;
}

async function takeEffect(tx: Tx, ports: RiskPorts, row: RestrictionRow, now: Date): Promise<RestrictionRow> {
  const expiresAt = row.expiresAt ?? expiryFor(row.requestedHours, now);
  const holdId = await placeLedgerHold(tx, ports, row, expiresAt);
  const [updated] = await tx
    .update(accountRestrictions)
    .set({ status: 'ACTIVE', appliedAt: now, expiresAt, ledgerHoldId: holdId })
    .where(eq(accountRestrictions.id, row.id))
    .returning();
  if (!updated) throw new Error('risk: a restriction vanished while taking effect');
  await publish(tx, riskRestrictionApplied, {
    payload: {
      userId: updated.userId,
      restrictionId: updated.id,
      type: asType(updated.type),
      sourceType: updated.sourceType as 'RULE' | 'REVIEWER',
      expiresAt: updated.expiresAt?.toISOString() ?? null,
    },
    aggregateType: 'risk.restriction',
    aggregateId: updated.id,
  });
  return updated;
}

// --- a rule applies one (D1: always time-boxed) --------------------------------------------------

export interface RuleRestrictionInput {
  userId: string;
  type: RestrictionType;
  /** The rule's code, or `WATCHLIST_BLOCK`. */
  sourceId: string;
  reason: string;
  expiresAt: Date;
  reviewCaseId: string | null;
  now: Date;
}

/** Idempotent per (person, source, type): a rule that fires again while its restriction stands adds nothing. */
export async function applyRuleRestriction(
  tx: Tx,
  ports: RiskPorts,
  input: RuleRestrictionInput,
): Promise<{ restriction: RestrictionRow; created: boolean }> {
  const standing = (await activeRestrictions(tx, input.userId, input.now)).find(
    (row) => row.sourceType === 'RULE' && row.sourceId === input.sourceId && row.type === input.type,
  );
  if (standing) return { restriction: standing, created: false };
  const [inserted] = await tx
    .insert(accountRestrictions)
    .values({
      userId: input.userId,
      type: input.type,
      sourceType: 'RULE',
      sourceId: input.sourceId,
      reason: input.reason,
      status: 'ACTIVE',
      reviewCaseId: input.reviewCaseId,
      appliedAt: input.now,
      expiresAt: input.expiresAt,
    })
    .returning();
  if (!inserted) throw new Error('risk: the restriction insert returned no row');
  const restriction = await takeEffect(tx, ports, inserted, input.now);
  return { restriction, created: true };
}

// --- a reviewer asks for one --------------------------------------------------------------------

export interface ReviewerRestrictionInput {
  actor: StaffActor;
  userId: string;
  type: RestrictionType;
  /** Null is indefinite. */
  hours: number | null;
  reason: string;
  reviewCaseId: string | null;
}

export interface ReviewerRestrictionDeps {
  db: Db;
  ports: RiskPorts;
  /** `risk.single_reviewer_max_hold_hours`. */
  singleReviewerMaxHours: () => Promise<number>;
  now?: () => Date;
}

export interface RestrictionResult {
  restriction: RestrictionRow;
  /** True when it waits for a second person and holds nothing yet. */
  awaitingApproval: boolean;
}

export async function requestReviewerRestriction(
  deps: ReviewerRestrictionDeps,
  input: ReviewerRestrictionInput,
): Promise<RestrictionResult> {
  const limit = await deps.singleReviewerMaxHours();
  return deps.db.transaction((tx) =>
    requestInTransaction(tx, deps, { ...input, singleReviewerMaxHours: limit }),
  );
}

/** The same inside a caller's transaction, for a decision that files one (resolving a case as confirmed fraud). */
export async function requestInTransaction(
  tx: Tx,
  deps: Pick<ReviewerRestrictionDeps, 'ports' | 'now'>,
  input: ReviewerRestrictionInput & { singleReviewerMaxHours: number },
): Promise<RestrictionResult> {
  if (input.userId === input.actor.userId) {
    throw forbidden('You cannot restrict your own account');
  }
  const now = deps.now?.() ?? new Date();
  const plan = planReviewerRestriction({
    type: input.type,
    hours: input.hours,
    singleReviewerMaxHours: input.singleReviewerMaxHours,
  });
  if (!plan.ok) throw invalid('hours', 'Use a whole number of hours, at most 90 days');

  await lockUser(tx, input.userId);
  const [inserted] = await tx
    .insert(accountRestrictions)
    .values({
      userId: input.userId,
      type: input.type,
      sourceType: 'REVIEWER',
      sourceId: input.actor.userId,
      reason: input.reason,
      status: plan.needsApproval ? 'PENDING_APPROVAL' : 'ACTIVE',
      reviewCaseId: input.reviewCaseId,
      requestedHours: input.hours,
      requestedBy: input.actor.userId,
      appliedAt: plan.needsApproval ? null : now,
      expiresAt: plan.needsApproval ? null : expiryFor(input.hours, now),
    })
    .returning();
  if (!inserted) throw new Error('risk: the restriction insert returned no row');
  await auditRisk(tx, input.actor, RISK_AUDIT.RESTRICTION_REQUESTED, {
    subjectUserId: input.userId,
    reason: input.reason,
    metadata: {
      restrictionId: inserted.id,
      type: input.type,
      hours: input.hours,
      needsApproval: plan.needsApproval,
      why: plan.reason,
      reviewCaseId: input.reviewCaseId,
    },
  });
  if (plan.needsApproval) return { restriction: inserted, awaitingApproval: true };
  return { restriction: await takeEffect(tx, deps.ports, inserted, now), awaitingApproval: false };
}

// --- a second person decides --------------------------------------------------------------------

async function lockRestriction(tx: Tx, id: string): Promise<RestrictionRow> {
  const [row] = await tx
    .select()
    .from(accountRestrictions)
    .where(eq(accountRestrictions.id, id))
    .for('update');
  if (!row) throw notFound('restriction');
  return row;
}

export async function approveRestriction(
  deps: { db: Db; ports: RiskPorts; now?: () => Date },
  input: { actor: StaffActor; id: string; reason: string },
): Promise<RestrictionRow> {
  const now = deps.now?.() ?? new Date();
  return deps.db.transaction(async (tx) => {
    const row = await lockRestriction(tx, input.id);
    if (row.status !== 'PENDING_APPROVAL' || row.liftedAt !== null) {
      throw conflict('This restriction is not waiting for approval');
    }
    if (row.userId === input.actor.userId)
      throw forbidden('You cannot decide a restriction on your own account');
    if (!row.requestedBy || !canApprove(row.requestedBy, input.actor.userId)) {
      throw forbidden(
        'A second person has to approve this',
        'The person who asked cannot approve their own request.',
      );
    }
    await lockUser(tx, row.userId);
    const approved = await takeEffect(tx, deps.ports, row, now);
    const [stamped] = await tx
      .update(accountRestrictions)
      .set({ approvedBy: input.actor.userId, approvedAt: now })
      .where(eq(accountRestrictions.id, row.id))
      .returning();
    await auditRisk(tx, input.actor, RISK_AUDIT.RESTRICTION_APPROVED, {
      subjectUserId: row.userId,
      reason: input.reason,
      metadata: { restrictionId: row.id, type: row.type, requestedBy: row.requestedBy },
    });
    return stamped ?? approved;
  });
}

export async function rejectRestriction(
  deps: { db: Db; now?: () => Date },
  input: { actor: StaffActor; id: string; reason: string },
): Promise<RestrictionRow> {
  const now = deps.now?.() ?? new Date();
  return deps.db.transaction(async (tx) => {
    const row = await lockRestriction(tx, input.id);
    if (row.status !== 'PENDING_APPROVAL') throw conflict('This restriction is not waiting for approval');
    if (row.userId === input.actor.userId)
      throw forbidden('You cannot decide a restriction on your own account');
    if (!row.requestedBy || !canApprove(row.requestedBy, input.actor.userId)) {
      throw forbidden(
        'A second person has to decide this',
        'The person who asked cannot decide their own request.',
      );
    }
    const [updated] = await tx
      .update(accountRestrictions)
      .set({
        status: 'REJECTED',
        approvedBy: null,
        liftedAt: now,
        liftedBy: input.actor.userId,
        liftReason: input.reason,
      })
      .where(eq(accountRestrictions.id, row.id))
      .returning();
    if (!updated) throw notFound('restriction');
    await auditRisk(tx, input.actor, RISK_AUDIT.RESTRICTION_REJECTED, {
      subjectUserId: row.userId,
      reason: input.reason,
      metadata: { restrictionId: row.id, type: row.type, requestedBy: row.requestedBy },
    });
    return updated;
  });
}

// --- lifting -------------------------------------------------------------------------------------

/** Lifts one inside the caller's transaction. Idempotent: a restriction already lifted stays as it is. */
export async function liftInTransaction(
  tx: Tx,
  ports: RiskPorts,
  input: { id: string; liftedBy: string; reason: string; now: Date },
): Promise<RestrictionRow> {
  const row = await lockRestriction(tx, input.id);
  if (row.liftedAt !== null || row.status !== 'ACTIVE') return row;
  if (row.ledgerHoldId && ports.payoutHolds) {
    await ports.payoutHolds.release(tx, { holdId: row.ledgerHoldId, releasedBy: input.liftedBy });
  }
  const [updated] = await tx
    .update(accountRestrictions)
    .set({ liftedAt: input.now, liftedBy: input.liftedBy, liftReason: input.reason })
    .where(eq(accountRestrictions.id, row.id))
    .returning();
  if (!updated) throw notFound('restriction');
  await publish(tx, riskRestrictionLifted, {
    payload: { userId: row.userId, restrictionId: row.id, type: asType(row.type) },
    aggregateType: 'risk.restriction',
    aggregateId: row.id,
  });
  return updated;
}

export async function liftRestriction(
  deps: { db: Db; ports: RiskPorts; now?: () => Date },
  input: { actor: StaffActor; id: string; reason: string },
): Promise<RestrictionRow> {
  const now = deps.now?.() ?? new Date();
  return deps.db.transaction(async (tx) => {
    const row = await lockRestriction(tx, input.id);
    if (row.userId === input.actor.userId)
      throw forbidden('You cannot decide a restriction on your own account');
    if (row.status !== 'ACTIVE' || row.liftedAt !== null) {
      throw conflict('This restriction is not in force', 'It was lifted, refused or never took effect.');
    }
    const lifted = await liftInTransaction(tx, deps.ports, {
      id: row.id,
      liftedBy: input.actor.userId,
      reason: input.reason,
      now,
    });
    await auditRisk(tx, input.actor, RISK_AUDIT.RESTRICTION_LIFTED, {
      subjectUserId: row.userId,
      reason: input.reason,
      metadata: { restrictionId: row.id, type: row.type },
    });
    return lifted;
  });
}

/**
 * Serialises everything that decides things about one person (a signal evaluating a rule, a reviewer restricting,
 * an approval), so two of them cannot each find "no restriction yet". The key is the person, so it is cheap.
 */
export async function lockUser(tx: Tx, userId: string): Promise<void> {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`risk:${userId}`}, 0))`);
}
