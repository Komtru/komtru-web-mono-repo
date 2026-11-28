// F-035's pure half: how a dispute decision's two amounts become the ledger's three shares.
//
// The amounts are named, not derived, for the reason release.test.ts gives: a test that recomputes
// the thing under test proves nothing.
import { describe, expect, it } from 'vitest';
import {
  DisputeSettlementError,
  planDisputeSplit,
  refundScopeForSplit,
  resolvedTradeStatus,
} from '../../../src/modules/ledger/domain/disputeSettlement.js';
import type { ReleaseAmounts } from '../../../src/modules/ledger/domain/release.js';

const ITEM = 45_000_000n;
const FEE = 675_000n;

const amounts = (commission = 0n): ReleaseAmounts => ({
  currency: 'NGN',
  feeScheduleVersion: 'test-fee-schedule',
  itemAmountMinor: ITEM,
  buyerProtectionFeeMinor: FEE,
  commissionMinor: commission,
  sellerProceedsMinor: ITEM - commission,
  feeSnapshot: {},
});

describe('planDisputeSplit (F-035)', () => {
  it('a full refund sends the whole item back and takes no commission', () => {
    expect(
      planDisputeSplit(amounts(900_000n), {
        outcome: 'REFUND_BUYER_FULL',
        toBuyerMinor: ITEM,
        toSellerMinor: 0n,
      }),
    ).toEqual({ releaseToSellerMinor: 0n, commissionMinor: 0n, refundToBuyerMinor: ITEM });
  });

  it('a full release pays the seller the item less the frozen commission', () => {
    expect(
      planDisputeSplit(amounts(900_000n), {
        outcome: 'RELEASE_SELLER_FULL',
        toBuyerMinor: 0n,
        toSellerMinor: ITEM,
      }),
    ).toEqual({ releaseToSellerMinor: 44_100_000n, commissionMinor: 900_000n, refundToBuyerMinor: 0n });
  });

  it('a partial pays the buyer their award whole and takes the whole commission from the seller', () => {
    // Owner, 2026-11-19: commission comes out of the seller's share, not pro rata.
    expect(
      planDisputeSplit(amounts(900_000n), {
        outcome: 'REFUND_BUYER_PARTIAL',
        toBuyerMinor: 15_000_000n,
        toSellerMinor: 30_000_000n,
      }),
    ).toEqual({
      releaseToSellerMinor: 29_100_000n,
      commissionMinor: 900_000n,
      refundToBuyerMinor: 15_000_000n,
    });
  });

  it('a partial under a zero commission pays both sides exactly the decided amounts', () => {
    expect(
      planDisputeSplit(amounts(0n), {
        outcome: 'RELEASE_SELLER_PARTIAL',
        toBuyerMinor: 5_000_000n,
        toSellerMinor: 40_000_000n,
      }),
    ).toEqual({ releaseToSellerMinor: 40_000_000n, commissionMinor: 0n, refundToBuyerMinor: 5_000_000n });
  });

  it('refuses a seller share smaller than the commission: no rule says what happens then', () => {
    expect(() =>
      planDisputeSplit(amounts(900_000n), {
        outcome: 'REFUND_BUYER_PARTIAL',
        toBuyerMinor: 44_500_000n,
        toSellerMinor: 500_000n,
      }),
    ).toThrow(DisputeSettlementError);
  });

  it('refuses amounts that do not sum to the escrowed item', () => {
    expect(() =>
      planDisputeSplit(amounts(), {
        outcome: 'REFUND_BUYER_PARTIAL',
        toBuyerMinor: 15_000_000n,
        toSellerMinor: 29_999_999n,
      }),
    ).toThrow(DisputeSettlementError);
  });

  it('refuses a negative share', () => {
    expect(() =>
      planDisputeSplit(amounts(), {
        outcome: 'REFUND_BUYER_PARTIAL',
        toBuyerMinor: ITEM + 1n,
        toSellerMinor: -1n,
      }),
    ).toThrow(DisputeSettlementError);
  });

  it('refuses an outcome whose label disagrees with its amounts', () => {
    expect(() =>
      planDisputeSplit(amounts(), {
        outcome: 'REFUND_BUYER_FULL',
        toBuyerMinor: 1n,
        toSellerMinor: ITEM - 1n,
      }),
    ).toThrow(DisputeSettlementError);
    expect(() =>
      planDisputeSplit(amounts(), {
        outcome: 'RELEASE_SELLER_FULL',
        toBuyerMinor: 1n,
        toSellerMinor: ITEM - 1n,
      }),
    ).toThrow(DisputeSettlementError);
    expect(() =>
      planDisputeSplit(amounts(), { outcome: 'REFUND_BUYER_PARTIAL', toBuyerMinor: ITEM, toSellerMinor: 0n }),
    ).toThrow(DisputeSettlementError);
  });
});

describe('refundScopeForSplit', () => {
  it('is FULL only when the whole item goes back, PARTIAL when part of it does, none otherwise', () => {
    expect(refundScopeForSplit(amounts(), ITEM)).toBe('FULL');
    expect(refundScopeForSplit(amounts(), 1n)).toBe('PARTIAL');
    expect(refundScopeForSplit(amounts(), 0n)).toBeNull();
  });
});

describe('resolvedTradeStatus', () => {
  it('reads the outcome, not the magnitudes', () => {
    expect(resolvedTradeStatus('REFUND_BUYER_FULL')).toBe('RESOLVED_REFUNDED');
    expect(resolvedTradeStatus('REFUND_BUYER_PARTIAL')).toBe('RESOLVED_REFUNDED');
    expect(resolvedTradeStatus('RELEASE_SELLER_FULL')).toBe('RESOLVED_RELEASED');
    expect(resolvedTradeStatus('RELEASE_SELLER_PARTIAL')).toBe('RESOLVED_RELEASED');
  });
});
