// The one writer of a reputation profile (M12 D1). Every counter change goes through `applyDelta`, which
// recomputes the score from the counters, appends the derivation log (D4) and, when the number moved,
// publishes `reputation.score.changed` - all in the caller's transaction, so none of the three can happen
// without the others.
import { eq, sql } from 'drizzle-orm';
import { publish, type Tx } from '../../../platform/events/publish.js';
import { computeScore, type Counters } from '../domain/score.js';
import { reputationScoreChanged } from '../domain/events.js';
import { reputationProfiles, reputationScoreEvents } from '../infrastructure/postgres/schema/index.js';

export type CounterDelta = Partial<Counters>;

const COUNTER_KEYS = [
  'completedTrades',
  'cancelledTrades',
  'disputesInvolved',
  'disputesAtFault',
  'ratingCount',
  'ratingSum',
] as const satisfies readonly (keyof Counters)[];

export interface DeltaResult {
  counters: Counters;
  scoreBefore: number;
  scoreAfter: number;
}

const toCounters = (row: typeof reputationProfiles.$inferSelect): Counters => ({
  completedTrades: row.completedTrades,
  cancelledTrades: row.cancelledTrades,
  disputesInvolved: row.disputesInvolved,
  disputesAtFault: row.disputesAtFault,
  ratingCount: row.ratingCount,
  ratingSum: row.ratingSum,
});

/** Pure: the counters after a delta, never below zero (a reversal cannot take a count negative). */
export const applyToCounters = (counters: Counters, delta: CounterDelta): Counters => {
  const next = { ...counters };
  for (const key of COUNTER_KEYS) next[key] = Math.max(0, counters[key] + (delta[key] ?? 0));
  return next;
};

export async function applyDelta(
  tx: Tx,
  input: { userId: string; delta: CounterDelta; eventName: string; detail?: Record<string, unknown> },
): Promise<DeltaResult> {
  // A row for everyone who has a history; created on first touch so a user with none is simply absent.
  await tx.insert(reputationProfiles).values({ userId: input.userId }).onConflictDoNothing();
  const [row] = await tx
    .select()
    .from(reputationProfiles)
    .where(eq(reputationProfiles.userId, input.userId))
    .for('update');
  if (!row) throw new Error(`reputation: the profile for ${input.userId} vanished mid-transaction`);

  const before = toCounters(row);
  const after = applyToCounters(before, input.delta);
  const scoreBefore = Number(row.score);
  const scoreAfter = computeScore(after);

  await tx
    .update(reputationProfiles)
    .set({ ...after, score: scoreAfter.toFixed(2), lastRecalculatedAt: sql`now()` })
    .where(eq(reputationProfiles.userId, input.userId));

  await tx.insert(reputationScoreEvents).values({
    userId: input.userId,
    eventName: input.eventName,
    deltaDetail: { delta: input.delta, before, after, ...input.detail },
    scoreBefore: scoreBefore.toFixed(2),
    scoreAfter: scoreAfter.toFixed(2),
  });

  if (scoreAfter !== scoreBefore) {
    await publish(tx, reputationScoreChanged, {
      payload: { userId: input.userId, oldScore: scoreBefore, newScore: scoreAfter, reason: input.eventName },
      aggregateType: 'reputation.user',
      aggregateId: input.userId,
    });
  }
  return { counters: after, scoreBefore, scoreAfter };
}

/**
 * Both parties of a trade or dispute, one after the other in a fixed order. Two events about the same pair
 * arriving together would otherwise lock the two profile rows in opposite orders and deadlock.
 */
export async function applyToBoth(
  tx: Tx,
  userIds: readonly string[],
  input: Omit<Parameters<typeof applyDelta>[1], 'userId'>,
): Promise<void> {
  for (const userId of [...new Set(userIds)].sort()) await applyDelta(tx, { ...input, userId });
}
