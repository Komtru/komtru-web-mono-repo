// Recording a risk signal and what follows from it (M13 §4):
//
//   signal inserted -> the person's score is recalculated -> each active rule on that signal type is evaluated
//   (window and threshold) -> if met: the firing is recorded, a time-boxed restriction is applied (D1), and a
//   review case is opened.
//
// A signal is a fact and never edited; everything after it is a decision traced to a rule (D2). Callers are the
// event subscribers, inside the bus's claim transaction, so a redelivery does nothing twice.
import { and, eq, gt, sql } from 'drizzle-orm';
import { publish, type Tx } from '../../../platform/events/publish.js';
import { riskSignalRecorded } from '../domain/events.js';
import { expiryFor } from '../domain/restrictions.js';
import { riskScore, SCORE_WINDOW_DAYS, type SignalCount } from '../domain/score.js';
import { categoryOf, MAX_DETAIL_KEYS } from '../domain/signals.js';
import { riskRules, riskRuleTriggers, type RuleRow } from '../infrastructure/postgres/schema/rules.js';
import { riskProfiles, riskSignals } from '../infrastructure/postgres/schema/signals.js';
import type { RestrictionType } from '../domain/restrictions.js';
import type { RiskPorts } from './ports.js';
import { lockUser, applyRuleRestriction } from './restrictions.service.js';
import { openOrJoinReview, publishRuleTriggered } from './reviewCases.js';

export interface RecordSignalInput {
  userId: string;
  signalType: string;
  /** The domain event this was derived from. */
  sourceEvent: string;
  detail?: Record<string, string | number | boolean | null>;
  now?: Date;
}

const trimmed = (detail: RecordSignalInput['detail']) =>
  Object.fromEntries(Object.entries(detail ?? {}).slice(0, MAX_DETAIL_KEYS));

/** Counts of the last 30 days by type: what the score is made of. */
async function recentCounts(tx: Tx, userId: string, now: Date): Promise<SignalCount[]> {
  const since = new Date(now.getTime() - SCORE_WINDOW_DAYS * 86_400_000);
  const rows = await tx
    .select({ signalType: riskSignals.signalType, count: sql<number>`count(*)::int` })
    .from(riskSignals)
    .where(and(eq(riskSignals.userId, userId), gt(riskSignals.occurredAt, since)))
    .groupBy(riskSignals.signalType);
  return rows;
}

async function recalculateProfile(tx: Tx, userId: string, now: Date): Promise<void> {
  const counts = await recentCounts(tx, userId, now);
  const total = counts.reduce((sum, row) => sum + row.count, 0);
  const score = riskScore(counts);
  await tx
    .insert(riskProfiles)
    .values({ userId, score: String(score), signalCount30d: total, lastRecalculatedAt: now })
    .onConflictDoUpdate({
      target: riskProfiles.userId,
      set: { score: String(score), signalCount30d: total, lastRecalculatedAt: now },
    });
}

async function evaluateRule(
  tx: Tx,
  ports: RiskPorts,
  rule: RuleRow,
  input: { userId: string; now: Date },
): Promise<void> {
  const since = new Date(input.now.getTime() - rule.windowMinutes * 60_000);
  const matched = await tx
    .select({ id: riskSignals.id })
    .from(riskSignals)
    .where(
      and(
        eq(riskSignals.userId, input.userId),
        eq(riskSignals.signalType, rule.signalType),
        gt(riskSignals.occurredAt, since),
      ),
    );
  if (matched.length < rule.thresholdCount) return;

  const reason = `${rule.description} (${matched.length} in ${rule.windowMinutes} minutes)`;
  const hours = rule.actionHours;
  const { created } = await applyRuleRestriction(tx, ports, {
    userId: input.userId,
    type: rule.actionType as RestrictionType,
    sourceId: rule.code,
    reason,
    expiresAt: expiryFor(hours, input.now) as Date,
    reviewCaseId: null,
    now: input.now,
  });
  // A rule whose restriction already stands has already been answered; it does not fire again.
  if (!created) return;
  await tx.insert(riskRuleTriggers).values({
    ruleCode: rule.code,
    userId: input.userId,
    matchedSignalIds: matched.map((row) => row.id),
  });
  const { review } = await openOrJoinReview(tx, {
    userId: input.userId,
    category: categoryOf(rule.signalType),
    reason: rule.description,
    triggeredBy: rule.code,
    priority: 'HIGH',
  });
  await publishRuleTriggered(tx, { userId: input.userId, ruleCode: rule.code, reviewCaseId: review.id });
}

export async function recordSignal(
  tx: Tx,
  ports: RiskPorts,
  input: RecordSignalInput,
): Promise<{ signalId: number }> {
  const now = input.now ?? new Date();
  await lockUser(tx, input.userId);
  const [signal] = await tx
    .insert(riskSignals)
    .values({
      userId: input.userId,
      signalType: input.signalType,
      sourceEvent: input.sourceEvent,
      detail: trimmed(input.detail),
      occurredAt: now,
    })
    .returning({ id: riskSignals.id });
  if (!signal) throw new Error('risk: the signal insert returned no row');
  await publish(tx, riskSignalRecorded, {
    payload: { userId: input.userId, signalType: input.signalType, signalId: String(signal.id) },
    aggregateType: 'risk.user',
    aggregateId: input.userId,
  });
  await recalculateProfile(tx, input.userId, now);

  const rules = await tx
    .select()
    .from(riskRules)
    .where(and(eq(riskRules.signalType, input.signalType), eq(riskRules.active, true)));
  for (const rule of rules) await evaluateRule(tx, ports, rule, { userId: input.userId, now });
  return { signalId: signal.id };
}
