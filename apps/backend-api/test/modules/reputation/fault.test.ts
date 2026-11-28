import { describe, expect, it } from 'vitest';
import { faultFor } from '../../../src/modules/reputation/domain/fault.js';

const buyer = '00000000-0000-4000-8000-000000000001';
const seller = '00000000-0000-4000-8000-000000000002';
const parties = { buyerUserId: buyer, sellerUserId: seller };

describe('who a dispute outcome faults', () => {
  it('faults the seller when the buyer is refunded in full by a reviewer', () => {
    expect(faultFor({ ...parties, outcome: 'REFUND_BUYER_FULL', decisionType: 'ORIGINAL' })).toBe(seller);
  });

  it('faults the buyer when the seller is released in full by a reviewer', () => {
    expect(faultFor({ ...parties, outcome: 'RELEASE_SELLER_FULL', decisionType: 'ORIGINAL' })).toBe(buyer);
  });

  it('attributes nothing on a split: neither side lost outright', () => {
    expect(faultFor({ ...parties, outcome: 'REFUND_BUYER_PARTIAL', decisionType: 'ORIGINAL' })).toBeNull();
    expect(faultFor({ ...parties, outcome: 'RELEASE_SELLER_PARTIAL', decisionType: 'ORIGINAL' })).toBeNull();
  });

  /* The parties agreed it between themselves; nobody was found at fault (D3, good faith). */
  it('attributes nothing to a mediated outcome, even a full one', () => {
    expect(faultFor({ ...parties, outcome: 'REFUND_BUYER_FULL', decisionType: 'MEDIATED' })).toBeNull();
  });

  it('follows an appeal to the outcome it ended on', () => {
    expect(faultFor({ ...parties, outcome: 'RELEASE_SELLER_FULL', decisionType: 'APPEAL' })).toBe(buyer);
  });
});
