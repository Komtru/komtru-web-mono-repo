// M12 §6: the events reputation consumes. Each handler runs inside the bus's claim transaction, so a
// redelivery is a no-op and a handler that throws is retried whole.
import { eq, sql } from 'drizzle-orm';
import type { Tx } from '../../../platform/events/publish.js';
import { disputeCases } from '../../disputes/index.js';
import { trades } from '../../trades/index.js';
import { faultFor, type FaultOutcome } from '../domain/fault.js';
import { disputeRecords } from '../infrastructure/postgres/schema/index.js';
import { applyDelta, applyToBoth } from './counters.js';

const TRADE_EVENT = 'trades.trade.state_changed';

/**
 * A trade reached an end that reputation counts. SETTLED is a trade completed for both parties;
 * CANCELLED_REFUNDED is one that was funded and then did not complete, for both. A proposal that never
 * reached funding (declined, expired, cancelled before payment) is no one's failure to follow through.
 */
export async function onTradeStateChanged(tx: Tx, input: { tradeId: string; to: string }): Promise<void> {
  const delta =
    input.to === 'SETTLED'
      ? { completedTrades: 1 }
      : input.to === 'CANCELLED_REFUNDED'
        ? { cancelledTrades: 1 }
        : null;
  if (!delta) return;
  const [trade] = await tx
    .select({ buyer: trades.buyerUserId, seller: trades.sellerUserId })
    .from(trades)
    .where(eq(trades.id, input.tradeId));
  if (!trade) return;
  const parties = [trade.buyer, trade.seller].filter((id): id is string => id !== null);
  await applyToBoth(tx, parties, {
    delta,
    eventName: TRADE_EVENT,
    detail: { tradeId: input.tradeId, to: input.to },
  });
}

/** D3: opening a dispute is not evidence of anything. It is counted, and the score does not move. */
export async function onDisputeOpened(
  tx: Tx,
  input: { disputeId: string; buyerUserId: string; sellerUserId: string },
): Promise<void> {
  const inserted = await tx
    .insert(disputeRecords)
    .values({ disputeId: input.disputeId, buyerUserId: input.buyerUserId, sellerUserId: input.sellerUserId })
    .onConflictDoNothing()
    .returning({ disputeId: disputeRecords.disputeId });
  if (inserted.length === 0) return;
  await applyToBoth(tx, [input.buyerUserId, input.sellerUserId], {
    delta: { disputesInvolved: 1 },
    eventName: 'disputes.dispute.opened',
    detail: { disputeId: input.disputeId },
  });
}

/**
 * A case this module did not see open (it predates reputation): the record is made from the case itself.
 * Returned locked, so two decisions about one dispute are applied one after the other.
 */
async function lockedRecordFor(tx: Tx, disputeId: string) {
  const locked = () =>
    tx.select().from(disputeRecords).where(eq(disputeRecords.disputeId, disputeId)).for('update');
  const [existing] = await locked();
  if (existing) return existing;
  const [dispute] = await tx
    .select({ buyer: disputeCases.buyerUserId, seller: disputeCases.sellerUserId })
    .from(disputeCases)
    .where(eq(disputeCases.id, disputeId));
  if (!dispute) throw new Error(`reputation: dispute ${disputeId} is not a case this platform knows`);
  await onDisputeOpened(tx, { disputeId, buyerUserId: dispute.buyer, sellerUserId: dispute.seller });
  const [created] = await locked();
  if (!created) throw new Error(`reputation: the record for dispute ${disputeId} was not written`);
  return created;
}

/**
 * A decision, or an appeal's decision. The fault follows the outcome the case ENDED on: an overturn moves
 * it from one party to the other rather than counting it twice, which is why it is kept per dispute.
 *
 * The original and the appeal's decision arrive on separate queues, in no promised order, so the record is
 * locked and an appeal's decision is never undone by an original one that turns up late.
 */
export async function onDisputeDecided(
  tx: Tx,
  input: {
    disputeId: string;
    outcome: FaultOutcome;
    decisionType: 'ORIGINAL' | 'MEDIATED' | 'APPEAL';
    eventName: string;
    now: Date;
  },
): Promise<void> {
  const record = await lockedRecordFor(tx, input.disputeId);
  if (record.lastDecisionType === 'APPEAL' && input.decisionType !== 'APPEAL') return;
  const next = faultFor({
    outcome: input.outcome,
    decisionType: input.decisionType,
    buyerUserId: record.buyerUserId,
    sellerUserId: record.sellerUserId,
  });
  const previous = record.atFaultUserId;
  await tx
    .update(disputeRecords)
    .set({
      atFaultUserId: next,
      lastDecisionType: input.decisionType,
      resolvedAt: record.resolvedAt ?? input.now,
    })
    .where(eq(disputeRecords.disputeId, input.disputeId));
  if (previous === next) return;
  const detail = { disputeId: input.disputeId, outcome: input.outcome, decisionType: input.decisionType };
  // One profile row at a time, in a fixed order across the whole module (see applyToBoth).
  const moves = [
    ...(previous ? [{ userId: previous, delta: -1 }] : []),
    ...(next ? [{ userId: next, delta: 1 }] : []),
  ].sort((x, y) => x.userId.localeCompare(y.userId));
  for (const move of moves) {
    await applyDelta(tx, {
      userId: move.userId,
      delta: { disputesAtFault: move.delta },
      eventName: input.eventName,
      detail,
    });
  }
}

/** A case that closes without a decision (a withdrawal) is no longer unresolved, and nobody is at fault. */
export async function onDisputeClosed(tx: Tx, input: { disputeId: string; now: Date }): Promise<void> {
  await tx
    .update(disputeRecords)
    .set({ resolvedAt: sql`coalesce(${disputeRecords.resolvedAt}, ${input.now.toISOString()}::timestamptz)` })
    .where(eq(disputeRecords.disputeId, input.disputeId));
}
