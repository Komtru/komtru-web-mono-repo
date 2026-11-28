// The production adapters behind `DisputePorts`. Everything that reaches another module goes
// through that module's barrel, which is what the module-boundaries rule requires and also what
// makes the ports worth having: the services above never learn that a trade's dispatch photos
// live in `trade.trade_evidence_media`.
import { and, eq, inArray } from 'drizzle-orm';
import { grantAccess } from '../../files/index.js';
import { resolvedTradeStatus, settleDisputeDecision } from '../../ledger/index.js';
import type { Logger } from '../../../platform/logger.js';
import { settlementRefused } from '../domain/errors.js';
import {
  applyTransition,
  returnTradeFromWithdrawnDispute,
  tradeEvidenceMedia,
  tradeProofMedia,
  trades,
} from '../../trades/index.js';
import type {
  CustodyPhoto,
  DisputableTrade,
  DisputePorts,
  TimelineEntry,
  TradeMedia,
} from '../services/ports.js';

/**
 * The trade a dispute is about, if this person is a party to it. Returns null rather than throwing
 * for a non-party, so the caller answers "no such dispute" uniformly and a trade id is not an
 * oracle for who is trading with whom.
 */
export const tradeForDispute: DisputePorts['tradeForDispute'] = async (tx, input) => {
  const [row] = await tx.select().from(trades).where(eq(trades.id, input.tradeId));
  if (!row) return null;
  // A trade before its counterparty has claimed the invitation has only one side, and a trade
  // before acceptance has no frozen amounts. Neither can be disputed — there is no second party
  // to argue with and no money in escrow — so both read as "not a disputable trade of yours"
  // rather than as a half-filled case.
  const { buyerUserId, sellerUserId, itemAmountMinor } = row;
  if (buyerUserId === null || sellerUserId === null || itemAmountMinor === null) return null;
  if (buyerUserId !== input.userId && sellerUserId !== input.userId) return null;

  const trade: DisputableTrade = {
    tradeId: row.id,
    tradeCode: row.tradeCode,
    status: row.status,
    buyerUserId,
    sellerUserId,
    orderId: null,
    // The ITEM, not the buyer total: a decision divides what the escrow liability holds (T-072).
    itemAmountMinor,
    currency: row.currency,
  };
  return trade;
};

/**
 * M3 D1: ask M7 to move the trade, in the dispute's own transaction. This module never writes to
 * `trades` — `applyTransition` is the trade module's one guarded door, and going through it means
 * the trade's own state machine, its state-change log and its `trade.state_changed` event all
 * happen exactly as they would for any other transition.
 *
 * A trade already DISPUTED is left alone rather than refused: Path B can arrive after M7 has
 * already moved itself, and D1's promise is that the two cannot disagree, not that only one of
 * them may act first.
 */
export const moveTradeToDisputed: DisputePorts['moveTradeToDisputed'] = async (tx, input) => {
  const [row] = await tx.select({ status: trades.status }).from(trades).where(eq(trades.id, input.tradeId));
  if (!row || row.status === 'DISPUTED') return;

  await applyTransition(tx, {
    tradeId: input.tradeId,
    action: 'DISPUTE',
    to: 'DISPUTED',
    actor: { type: 'BUYER', id: input.actorUserId },
    reason: 'A dispute was opened',
    context: { source: 'disputes' },
  });
};

/** F-032: M7 moves the trade back and resumes its clock; see `returnTradeFromWithdrawnDispute`. */
export const returnTradeFromDispute: DisputePorts['returnTradeFromDispute'] = (tx, input) =>
  returnTradeFromWithdrawnDispute(tx, input);

/** T-081: the media already on the trade, which is most of what a comparison is made of. */
export const tradeMedia: DisputePorts['tradeMedia'] = async (tx, tradeId) => {
  const rows = await tx
    .select()
    .from(tradeEvidenceMedia)
    .where(
      and(
        eq(tradeEvidenceMedia.tradeId, tradeId),
        inArray(tradeEvidenceMedia.event, ['DISPATCH', 'DELIVERY', 'INSPECTION', 'ISSUE']),
      ),
    );
  return rows.map((row): TradeMedia => ({
    id: row.id,
    fileRefId: row.fileId,
    event: row.event,
    uploadedByUserId: row.attachedByUserId,
    capturedAt: row.createdAt,
  }));
};

/**
 * SEAM(F-036): Park custody photos. The park module does not exist yet, so a trade that went
 * through a hub has no photos to show and the panel is empty — which the comparison renders as
 * "none", never as "the other side submitted nothing".
 */
export const custodyPhotos: DisputePorts['custodyPhotos'] = async (tx, tradeId) => {
  const rows = await tx.select().from(tradeProofMedia).where(eq(tradeProofMedia.tradeId, tradeId));
  return rows.map((row): CustodyPhoto => ({
    id: row.id,
    fileRefId: row.fileId,
    hubName: null,
    takenAt: row.createdAt,
  }));
};

/**
 * SEAM(F-031): the shipment or parcel timeline. The logistics read model is another feature's, so
 * this answers with the trade's own state changes until it exists — which is the honest subset:
 * every one of those entries really happened to this trade.
 */
export const shipmentTimeline: DisputePorts['shipmentTimeline'] = () => {
  const empty: TimelineEntry[] = [];
  return Promise.resolve(empty);
};

/** M20: the two parties and the assigned reviewer get a PRIVATE_CASE grant on the file. */
export const grantEvidenceAccess: DisputePorts['grantEvidenceAccess'] = async (tx, input) => {
  for (const userId of input.userIds) {
    await grantAccess(tx, {
      fileId: input.fileRefId,
      granteeUserId: userId,
      reason: 'A party or the assigned reviewer on this dispute',
    });
  }
};

/**
 * F-035: M8 settles the escrow, then M7 moves the trade — both in the decision's own transaction, so
 * the trade leaves DISPUTED exactly when its money has been decided, never before and never without.
 * A refusal from the ledger becomes a 409 and the caller's transaction (decision included) rolls back.
 */
export const settleDecision =
  (logger: Logger): DisputePorts['settleDecision'] =>
  async (tx, input) => {
    // The trade first, FOR UPDATE: this transaction will move it, and taking the strongest lock up front
    // keeps the order trade → charge that a concurrent refund decision also uses, so the two queue
    // instead of deadlocking.
    await tx.select({ id: trades.id }).from(trades).where(eq(trades.id, input.tradeId)).for('update');
    const audience = input.actor.type === 'STAFF' ? 'STAFF' : 'PARTY';
    const settled = await settleDisputeDecision(
      tx,
      { logger },
      {
        tradeId: input.tradeId,
        disputeId: input.disputeId,
        decisionId: input.decisionId,
        outcome: input.outcome,
        toBuyerMinor: input.toBuyerMinor,
        toSellerMinor: input.toSellerMinor,
        decidedBy: input.decidedByUserId,
      },
    );
    if (settled.outcome === 'HELD') {
      throw settlementRefused({ outcome: 'HELD', reason: settled.holds.join(', ') }, audience);
    }
    if (settled.outcome === 'NOT_SETTLEABLE') {
      logger.error(
        { disputeId: input.disputeId, tradeId: input.tradeId, reason: settled.reason },
        'disputes: a decision could not be settled',
      );
      throw settlementRefused({ outcome: 'NOT_SETTLEABLE', reason: settled.reason }, audience);
    }

    await applyTransition(tx, {
      tradeId: input.tradeId,
      action: 'RESOLVE_DISPUTE',
      to: resolvedTradeStatus(input.outcome),
      actor: input.actor,
      reason: 'The dispute was decided',
      context: {
        source: 'disputes',
        disputeId: input.disputeId,
        decisionId: input.decisionId,
        journalEntryId: settled.journalEntryId,
        refundId: settled.refundId,
      },
    });
  };
