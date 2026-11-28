// Executing a dispute decision (F-035), the pure half: M3's two amounts become the three shares the
// split journal posts (`DisputeSplit`). No I/O, no rate, no live fee file.
//
// The rules, and where each is written down:
//
//   * the buyer's award is paid whole out of the escrowed item, and the platform commission comes out
//     of the SELLER's share, whole — not pro rata (owner ruling, RUN_LOG 2026-11-19);
//   * the commission is the one the trade froze at acceptance (design §6.5): never recomputed;
//   * a full refund takes no commission, because the seller is paid nothing to take it from — a reading
//     of the same ruling ("deducted from what remains to the seller"), reported with the owner question
//     below;
//   * the buyer protection fee is Q4's, decided by `feeTreatmentForSplit` from the trade's snapshot.
//
// The one case nothing on record decides: a seller share SMALLER than the frozen commission. Taking
// the whole commission would need money the seller is not getting; taking less is a pro-rata rule the
// owner ruled out; charging the buyer is the opposite of the ruling. Refused, and parked for the owner.
// Under Q14 the commission is 0%, so no trade reaches it today.
import type { Kobo } from '@komtru/shared-types';
import type { DisputeSplit, ReleaseAmounts } from './release.js';

/** M3 D4's four outcomes, as the ledger receives them. Mirrors `disputes/domain/types.ts`. */
export const DISPUTE_SETTLEMENT_OUTCOMES = [
  'REFUND_BUYER_FULL',
  'REFUND_BUYER_PARTIAL',
  'RELEASE_SELLER_FULL',
  'RELEASE_SELLER_PARTIAL',
] as const;
export type DisputeSettlementOutcome = (typeof DISPUTE_SETTLEMENT_OUTCOMES)[number];

export interface DisputeDecisionAmounts {
  outcome: DisputeSettlementOutcome;
  toBuyerMinor: Kobo;
  toSellerMinor: Kobo;
}

export type DisputeSettlementRefusal =
  'AMOUNTS_DO_NOT_SUM' | 'NEGATIVE_SHARE' | 'OUTCOME_MISMATCH' | 'COMMISSION_EXCEEDS_SELLER_SHARE';

export class DisputeSettlementError extends Error {
  readonly code = 'DISPUTE_SETTLEMENT_INVALID';
  constructor(
    readonly refusal: DisputeSettlementRefusal,
    readonly detail: string,
  ) {
    super(`The dispute decision cannot be settled: ${detail}`);
    this.name = 'DisputeSettlementError';
  }
}

/**
 * The three shares for one decision. Re-checks what M3 already checked (the amounts sum to the item,
 * the label matches them) because this is the ledger's own word on money it is about to move, and
 * `assertSplitSums` checks the result a third time when the lines are built.
 */
export function planDisputeSplit(amounts: ReleaseAmounts, decision: DisputeDecisionAmounts): DisputeSplit {
  const { outcome, toBuyerMinor, toSellerMinor } = decision;
  const item = amounts.itemAmountMinor;

  if (toBuyerMinor < 0n || toSellerMinor < 0n) {
    throw new DisputeSettlementError(
      'NEGATIVE_SHARE',
      `a share is negative (buyer ${toBuyerMinor}, seller ${toSellerMinor})`,
    );
  }
  if (toBuyerMinor + toSellerMinor !== item) {
    throw new DisputeSettlementError(
      'AMOUNTS_DO_NOT_SUM',
      `buyer ${toBuyerMinor} and seller ${toSellerMinor} do not sum to the escrowed item ${item}`,
    );
  }
  const labelHolds =
    outcome === 'REFUND_BUYER_FULL'
      ? toSellerMinor === 0n
      : outcome === 'RELEASE_SELLER_FULL'
        ? toBuyerMinor === 0n
        : toBuyerMinor > 0n && toSellerMinor > 0n;
  if (!labelHolds) {
    throw new DisputeSettlementError(
      'OUTCOME_MISMATCH',
      `${outcome} does not describe buyer ${toBuyerMinor} and seller ${toSellerMinor}`,
    );
  }

  if (toSellerMinor === 0n) {
    return { releaseToSellerMinor: 0n, commissionMinor: 0n, refundToBuyerMinor: toBuyerMinor };
  }

  const commission = amounts.commissionMinor;
  if (toSellerMinor < commission) {
    throw new DisputeSettlementError(
      'COMMISSION_EXCEEDS_SELLER_SHARE',
      `the seller's share ${toSellerMinor} is smaller than the commission ${commission} this trade froze, ` +
        'and no rule says who bears the difference',
    );
  }
  return {
    releaseToSellerMinor: toSellerMinor - commission,
    commissionMinor: commission,
    refundToBuyerMinor: toBuyerMinor,
  };
}

/** The refund row a split needs: FULL when the whole item goes back, PARTIAL for part, none for none. */
export function refundScopeForSplit(
  amounts: ReleaseAmounts,
  refundToBuyerMinor: Kobo,
): 'FULL' | 'PARTIAL' | null {
  if (refundToBuyerMinor <= 0n) return null;
  return refundToBuyerMinor === amounts.itemAmountMinor ? 'FULL' : 'PARTIAL';
}

/** Where the trade goes (design §6.2): the outcome's name decides, as M3 D4's note says, not the sums. */
export const resolvedTradeStatus = (
  outcome: DisputeSettlementOutcome,
): 'RESOLVED_REFUNDED' | 'RESOLVED_RELEASED' =>
  outcome.startsWith('REFUND_') ? 'RESOLVED_REFUNDED' : 'RESOLVED_RELEASED';

/** `refunds.reason` and the refunded event's reason for a refund a dispute decided. */
export const DISPUTE_REFUND_REASON = 'DISPUTE_DECISION';
/** M8 §7's `requested_by` for a refund that M3 decided. */
export const DISPUTE_REFUND_REQUESTER = 'M3_DISPUTE';
