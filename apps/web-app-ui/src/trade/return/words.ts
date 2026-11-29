// What the return screens (F-033, T-199) may say about money, as pure functions.
//
// THE RULE THESE SCREENS FOLLOW. Q10 (design C13) records a "refund with return" as the agreed note on a full refund,
// with return shipping self-arranged, and F-035 settles that refund in the agreement's own transaction (M3 §6). So the
// refund never waits on the parcel. The reference's Track A draws the opposite — escrow held until the seller
// confirms the return — and nothing written down decides that, so no screen here says it.
import type { Refund } from '@komtru/api-client';
import { refundStage, type RefundStage } from '../cancel/words';

/** `refunds.reason` for a refund a dispute decided (ledger `DISPUTE_REFUND_REASON`). */
export const DISPUTE_REFUND_REASON = 'DISPUTE_DECISION';

/**
 * The case's refund, from the trade's refunds (newest first). Only a row the dispute decided: a trade's other
 * refunds are not this one, and showing one would put another refund's state on the case.
 */
export function disputeRefund(refunds: readonly Refund[]): {
  stage: RefundStage;
  refund: Refund | undefined;
} {
  const refund = refunds.find((row) => row.reason === DISPUTE_REFUND_REASON);
  return refund === undefined ? { stage: 'none', refund } : refundStage([refund]);
}

/** RX-01's banner title, from where the refund stands. "Issued" only of a PROCESSED refund. */
export function returnAgreedTitle(stage: RefundStage): string {
  switch (stage) {
    case 'issued':
      return 'Return agreed — refund issued';
    case 'on-its-way':
      return 'Return agreed — refund on its way';
    case 'held':
      return 'Return agreed — refund held';
    case 'none':
      return 'Return agreed';
  }
}

/** RX-01's refund step: what it is called and how far along it is. */
export function refundStep(stage: RefundStage): { title: string; detail: string; state: 'done' | 'active' } {
  switch (stage) {
    case 'issued':
      return { title: 'Refund released', detail: 'To your original payment method', state: 'done' };
    case 'held':
      return { title: 'Refund held', detail: 'It hasn’t completed — see your refund', state: 'active' };
    case 'on-its-way':
      return { title: 'Refund on its way', detail: 'To your original payment method', state: 'active' };
    case 'none':
      return { title: 'Refund', detail: 'Shows here as soon as the platform has it', state: 'active' };
  }
}

/** The line every return screen carries, because it is the whole of what Komtru does about the parcel. */
export const NOT_TRACKED = 'Komtru doesn’t track returns yet.';
