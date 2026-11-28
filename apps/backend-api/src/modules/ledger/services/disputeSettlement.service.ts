// Executing a dispute decision (F-035). M3 decides who gets what; this posts it, in the caller's
// transaction — the same one that records the decision — so a decision is never on the record without
// its money, and money never moves for a decision that did not commit (M3 §6: `dispute.resolved` →
// M8 executes).
//
// One journal settles the trade's escrow: T-080's split, under `trade:<id>:release`, the key every
// settlement of a trade shares, so a dispute settlement and a release can never both post. When the
// buyer is owed money, a refund row is written against the trade's settled charge and
// `payment.escrow_refunded` is published, which is what queues the provider-side refund (M8 §7: the
// ledger records the decision first; the provider call executes it and may fail and retry on its own).
//
// Lock order: the caller holds the trade row FOR UPDATE before calling (the disputes adapter does), so
// this function's FOR SHARE on the trade and FOR UPDATE on the charge can never deadlock against a
// concurrent `decideRefund`, which takes the same two in the same order.
//
// Everything that must be true is checked before the first write, and every refusal is RETURNED, not
// thrown: the caller turns it into a 409 that rolls the decision back. A database guard refusing (the
// cumulative refund trigger, the one-live-full-refund index) still throws, and rolls back the same way.
import { koboToJson } from '@komtru/shared-types';
import { publish, type Tx } from '../../../platform/events/publish.js';
import type { Logger } from '../../../platform/logger.js';
import {
  DISPUTE_REFUND_REASON,
  DISPUTE_REFUND_REQUESTER,
  DisputeSettlementError,
  planDisputeSplit,
  refundScopeForSplit,
  type DisputeDecisionAmounts,
} from '../domain/disputeSettlement.js';
import { paymentEscrowRefundedEvent } from '../domain/events.js';
import { IdempotencyKeyConflictError } from '../domain/journal.js';
import { refundReference, type RefundFeeTreatment } from '../domain/refunds.js';
import {
  releaseAmounts,
  ReleaseSnapshotError,
  ReleaseSplitError,
  type ReleaseAmounts,
  type SettlementShares,
} from '../domain/release.js';
import {
  findLiveFullRefund,
  insertRefund,
  lockSettledCharge,
} from '../infrastructure/postgres/refundsRepository.js';
import type { PaymentAttemptRow } from '../infrastructure/postgres/schema/payments.js';
import { lockTradeForRefund } from '../infrastructure/postgres/tradeRefund.js';
import { randomUUID } from 'node:crypto';
import { releaseEscrow } from './release.service.js';

export interface DisputeSettlementDeps {
  logger: Logger;
}

export interface DisputeSettlementInput extends DisputeDecisionAmounts {
  tradeId: string;
  disputeId: string;
  /** The decision log row being executed, for the journal's history. */
  decisionId: string;
  /** The reviewer or lead; null for an outcome the parties agreed in mediation. */
  decidedBy: string | null;
  correlationId?: string;
  causationId?: string;
}

export type DisputeSettlementResult =
  | {
      outcome: 'SETTLED';
      journalEntryId: string;
      /** Null when the buyer gets nothing back. */
      refundId: string | null;
      shares: SettlementShares;
    }
  /** A hold on the trade blocks it. Nothing written. */
  | { outcome: 'HELD'; holds: string[] }
  /** The trade, its charge or its books are not in a shape where this decision is money. */
  | { outcome: 'NOT_SETTLEABLE'; reason: string; refusal?: DisputeSettlementError['refusal'] };

const notSettleable = (
  reason: string,
  refusal?: DisputeSettlementError['refusal'],
): Extract<DisputeSettlementResult, { outcome: 'NOT_SETTLEABLE' }> => ({
  outcome: 'NOT_SETTLEABLE',
  reason,
  ...(refusal === undefined ? {} : { refusal }),
});

export async function settleDisputeDecision(
  tx: Tx,
  deps: DisputeSettlementDeps,
  input: DisputeSettlementInput,
): Promise<DisputeSettlementResult> {
  const trade = await lockTradeForRefund(tx, input.tradeId);
  if (!trade) return notSettleable('the trade does not exist');
  if (!trade.buyerUserId) return notSettleable('the trade has no buyer');

  let amounts: ReleaseAmounts;
  let split;
  try {
    amounts = releaseAmounts(trade);
    split = planDisputeSplit(amounts, input);
  } catch (error) {
    if (error instanceof DisputeSettlementError) return notSettleable(error.detail, error.refusal);
    if (error instanceof ReleaseSnapshotError) return notSettleable(error.detail);
    throw error;
  }

  // The charge first, under its own lock, so a refund racing this one queues behind it (T-075).
  const scope = refundScopeForSplit(amounts, split.refundToBuyerMinor);
  let charge: { row: PaymentAttemptRow; reference: string } | undefined;
  if (scope !== null) {
    const row = await lockSettledCharge(tx, trade.tradeId);
    if (!row) return notSettleable('the trade has no settled charge to refund');
    if (!row.providerReference) return notSettleable('the settled charge has no provider reference');
    if (
      row.currency !== amounts.currency ||
      row.itemAmountMinor !== amounts.itemAmountMinor ||
      row.buyerProtectionFeeMinor !== amounts.buyerProtectionFeeMinor
    ) {
      return notSettleable("the settled charge's amounts are not the trade's snapshot");
    }
    const live = await findLiveFullRefund(tx, trade.tradeId);
    if (live) return notSettleable(`the trade already has a whole-trade refund (${live.id})`);
    charge = { row, reference: row.providerReference };
  }

  const released = await releaseEscrow(tx, deps, {
    tradeId: trade.tradeId,
    settlement: { kind: 'DISPUTE_SPLIT', split },
    ...(input.decidedBy ? { createdBy: input.decidedBy } : {}),
    ...(input.correlationId ? { correlationId: input.correlationId } : {}),
    ...(input.causationId ? { causationId: input.causationId } : {}),
  }).catch((error: unknown) => {
    if (error instanceof IdempotencyKeyConflictError) return null;
    // Q4's flag is read from the stored snapshot only on a full refund, inside the planning step, so an
    // unreadable snapshot surfaces here rather than in the checks above. A finding, not a crash.
    if (error instanceof ReleaseSnapshotError || error instanceof ReleaseSplitError) {
      return { outcome: 'NOT_RELEASABLE' as const, reason: error.detail };
    }
    throw error;
  });

  if (released === null) return notSettleable("the trade's escrow was already settled another way");
  if (released.outcome === 'HELD') return { outcome: 'HELD', holds: released.holds };
  if (released.outcome === 'NOT_RELEASABLE') return notSettleable(released.reason);
  // A decision is recorded once, in this transaction; an escrow already settled under this key means
  // something settled it first, and this decision did not.
  if (released.outcome === 'ALREADY_SETTLED') return notSettleable("the trade's escrow is already settled");

  if (scope === null || charge === undefined) {
    return {
      outcome: 'SETTLED',
      journalEntryId: released.journalEntryId,
      refundId: null,
      shares: released.shares,
    };
  }

  // What the refund row says about the fee: Q4's treatment as the split applied it. On a partial the
  // split RECOGNISED the fee (the release event says so, and is the authority); the row says RETAIN only
  // because migration 0049 allows nothing else on a PARTIAL row — the fee was retained, not refunded. A partial refund
  // row is always RETAIN (migration 0049's rule, and Q4's "retained on partial outcomes").
  const feeRefunded = released.shares.feeTreatment === 'REFUND';
  const feeTreatment: RefundFeeTreatment = feeRefunded ? 'REFUND' : scope === 'FULL' ? 'RECOGNISE' : 'RETAIN';
  const feeAmountMinor = feeRefunded ? amounts.buyerProtectionFeeMinor : 0n;
  const itemAmountMinor = split.refundToBuyerMinor;

  const refundId = randomUUID();
  const refund = await insertRefund(tx, {
    id: refundId,
    tradeId: trade.tradeId,
    buyerUserId: trade.buyerUserId,
    paymentAttemptId: charge.row.id,
    provider: charge.row.provider,
    chargeReference: charge.reference,
    reference: refundReference(refundId),
    scope,
    reason: DISPUTE_REFUND_REASON,
    requestedBy: DISPUTE_REFUND_REQUESTER,
    currency: amounts.currency,
    itemAmountMinor,
    feeAmountMinor,
    amountMinor: itemAmountMinor + feeAmountMinor,
    feeTreatment,
    decisionJournalId: released.journalEntryId,
  });

  await publish(tx, paymentEscrowRefundedEvent, {
    aggregateType: 'ledger_refund',
    aggregateId: refund.id,
    ...(input.correlationId ? { correlationId: input.correlationId } : {}),
    ...(input.causationId ? { causationId: input.causationId } : {}),
    payload: {
      tradeId: trade.tradeId,
      refundId: refund.id,
      journalEntryId: released.journalEntryId,
      buyerUserId: trade.buyerUserId,
      reason: DISPUTE_REFUND_REASON,
      scope,
      currency: amounts.currency,
      itemAmountMinor: koboToJson(itemAmountMinor),
      feeAmountMinor: koboToJson(feeAmountMinor),
      amountMinor: koboToJson(itemAmountMinor + feeAmountMinor),
      buyerProtectionFeeTreatment: feeTreatment,
      refundedAt: refund.requestedAt.toISOString(),
    },
  });

  deps.logger.info(
    { tradeId: trade.tradeId, disputeId: input.disputeId, decisionId: input.decisionId, refundId },
    'ledger: settled a dispute decision',
  );
  return { outcome: 'SETTLED', journalEntryId: released.journalEntryId, refundId, shares: released.shares };
}
