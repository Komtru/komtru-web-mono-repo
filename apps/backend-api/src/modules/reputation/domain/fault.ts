// M12 D3: a dispute moves the score only when it ends with someone at fault, never when it opens.
//
// "At fault" is read from the outcome, and only a reviewer's FULL outcome says it: a full refund means the
// seller failed, a full release means the buyer's claim failed. A split is two people each partly right.
// A mediated outcome is one the parties agreed between themselves, so nobody was found at fault whatever
// the money did. M3 documents the outcome vocabulary but not this mapping; it is the conservative reading
// and is raised with the owner.
export type FaultOutcome =
  'REFUND_BUYER_FULL' | 'REFUND_BUYER_PARTIAL' | 'RELEASE_SELLER_FULL' | 'RELEASE_SELLER_PARTIAL';

export interface FaultInput {
  outcome: FaultOutcome;
  decisionType: 'ORIGINAL' | 'MEDIATED' | 'APPEAL';
  buyerUserId: string;
  sellerUserId: string;
}

export const faultFor = (input: FaultInput): string | null => {
  if (input.decisionType === 'MEDIATED') return null;
  if (input.outcome === 'REFUND_BUYER_FULL') return input.sellerUserId;
  if (input.outcome === 'RELEASE_SELLER_FULL') return input.buyerUserId;
  return null;
};
