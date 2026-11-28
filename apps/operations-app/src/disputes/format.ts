// How a dispute is written on the TrustOps screens (F-035). The platform sends codes, ids and kobo as
// digit strings; these are the words and the naira a reviewer reads. No arithmetic on money happens
// here except one subtraction in bigint, for the share the reviewer did not type.
import type { DecisionOutcome, DisputeMoney, DisputeStatus, StaffDispute } from '@komtru/api-client';
import { formatNaira, koboSchema, nairaToKobo } from '@komtru/shared-types';
import type { ChipTone } from '@komtru/ui-kit';
import { humanise } from '../cases/format';

export const DISPUTES_HREF = '/disputes';
export const SETTLEMENTS_HREF = '/disputes/settlements';
export const disputeHref = (id: string): string => `${DISPUTES_HREF}/${id}`;

/** Kobo off the wire to naira on the screen. Never a JavaScript number in between. */
export const naira = (kobo: string): string => formatNaira(koboSchema.parse(kobo), { showKobo: false });

const CATEGORY_LABELS: Record<string, string> = {
  ITEM_NOT_RECEIVED: 'Item not received',
  ITEM_NOT_AS_DESCRIBED: 'Item not as described',
  PAYMENT_ISSUE: 'Payment issue',
  OTHER: 'Something else',
};
export const categoryLabel = (category: string): string => CATEGORY_LABELS[category] ?? humanise(category);

const STATUS_LABELS: Record<DisputeStatus, string> = {
  MEDIATION: 'Settling directly',
  OPEN_EVIDENCE_COLLECTION: 'Collecting evidence',
  UNDER_REVIEW: 'Needs a decision',
  DECIDED: 'Decided',
  APPEALED: 'Appeal filed',
  APPEAL_UNDER_REVIEW: 'Appeal under review',
  CLOSED: 'Closed',
};
export const statusLabel = (status: DisputeStatus): string => STATUS_LABELS[status];

export function statusTone(status: DisputeStatus): ChipTone {
  switch (status) {
    case 'UNDER_REVIEW':
    case 'APPEALED':
    case 'APPEAL_UNDER_REVIEW':
      return 'awaiting';
    case 'DECIDED':
    case 'CLOSED':
      return 'resolved';
    default:
      return 'verifying';
  }
}

export const OUTCOME_LABELS: Record<DecisionOutcome, string> = {
  REFUND_BUYER_FULL: 'Full refund to the buyer',
  REFUND_BUYER_PARTIAL: 'Partial settlement',
  RELEASE_SELLER_FULL: 'Rule in the seller’s favour',
  RELEASE_SELLER_PARTIAL: 'Partial settlement, in the seller’s favour',
};
export const outcomeLabel = (outcome: DecisionOutcome): string => OUTCOME_LABELS[outcome];

/** The three choices OP-20 offers. A partial is decided by naming what goes back to the buyer. */
export type Choice = 'REFUND_BUYER_FULL' | 'REFUND_BUYER_PARTIAL' | 'RELEASE_SELLER_FULL';
export const CHOICES: readonly { value: Choice; label: string; note: string }[] = [
  {
    value: 'REFUND_BUYER_FULL',
    label: 'Full refund to the buyer',
    note: 'The whole item amount goes back to the buyer, with the Buyer Protection Fee where the trade’s terms refund it.',
  },
  {
    value: 'REFUND_BUYER_PARTIAL',
    label: 'Partial settlement',
    note: 'Name what goes back to the buyer. The seller is paid the rest, less the trade’s commission.',
  },
  {
    value: 'RELEASE_SELLER_FULL',
    label: 'Rule in the seller’s favour',
    note: 'The seller is paid the item amount, less the trade’s commission. The buyer gets nothing back.',
  },
];

export type Split =
  { ok: true; outcome: Choice; toBuyerMinor: bigint; toSellerMinor: bigint } | { ok: false; message: string };

/** What the reviewer's choice means in kobo, or why it is not a decision yet. */
export function splitFor(choice: Choice, escrowMinor: string, buyerNaira: string): Split {
  const total = koboSchema.parse(escrowMinor);
  if (choice === 'REFUND_BUYER_FULL')
    return { ok: true, outcome: choice, toBuyerMinor: total, toSellerMinor: 0n };
  if (choice === 'RELEASE_SELLER_FULL')
    return { ok: true, outcome: choice, toBuyerMinor: 0n, toSellerMinor: total };
  if (buyerNaira.trim() === '') return { ok: false, message: 'Enter what goes back to the buyer.' };
  let buyer: bigint;
  try {
    buyer = nairaToKobo(buyerNaira);
  } catch {
    return { ok: false, message: 'Enter an amount in naira, with at most two decimal places.' };
  }
  if (buyer <= 0n || buyer >= total) {
    return {
      ok: false,
      message: `A partial settlement gives the buyer more than ₦0 and less than ${formatNaira(total, { showKobo: false })}.`,
    };
  }
  return { ok: true, outcome: choice, toBuyerMinor: buyer, toSellerMinor: total - buyer };
}

const REFUND_LABELS: Record<string, string> = {
  REQUESTED: 'Refund requested',
  PROCESSING: 'Refund on its way',
  PROCESSED: 'Refunded',
  FAILED: 'Refund failed',
  NEEDS_REVIEW: 'Refund needs a person',
};

/** One line on what the money did, in the order a reviewer asks: is it settled, is the buyer paid. */
export function moneyLabel(money: DisputeMoney): { label: string; tone: ChipTone } {
  if (money.settledJournalId === null) return { label: 'Not settled', tone: 'awaiting' };
  if (money.refund === null) return { label: 'Released to the seller', tone: 'resolved' };
  const status = money.refund.status;
  const tone: ChipTone =
    status === 'PROCESSED'
      ? 'resolved'
      : status === 'FAILED' || status === 'NEEDS_REVIEW'
        ? 'risk'
        : 'verifying';
  return { label: REFUND_LABELS[status] ?? humanise(status), tone };
}

export const needsAPerson = (money: DisputeMoney): boolean =>
  money.refund !== null && (money.refund.status === 'FAILED' || money.refund.status === 'NEEDS_REVIEW');

/** The parties, by name where the platform has one. */
export const partyName = (party: StaffDispute['buyer'], fallback: string): string =>
  party.displayName ?? `${fallback} …${party.userId.slice(-6)}`;

const DAY = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'Africa/Lagos' });
export const dayLabel = (iso: string): string => DAY.format(new Date(iso));

/** "1h 40m left", from the platform's own remaining time. */
export function clockLabel(window: StaffDispute['window']): string | null {
  if (window.kind === 'NONE' || window.remaining === null) return null;
  if (window.remaining.expired) return 'Window closed';
  const { hours, minutes } = window.remaining;
  return hours >= 48 ? `${Math.floor(hours / 24)}d ${hours % 24}h left` : `${hours}h ${minutes}m left`;
}

const WINDOW_NAMES = {
  MEDIATION: 'Settle-directly window',
  EVIDENCE: 'Evidence window',
  APPEAL: 'Appeal window',
};
export const windowName = (window: StaffDispute['window']): string | null =>
  window.kind === 'NONE' ? null : WINDOW_NAMES[window.kind];

const ACTION_LABELS: Record<string, string> = {
  OPEN: 'Issue reported, case opened',
  AGREE: 'Settled directly between the parties',
  WITHDRAW: 'Withdrawn',
  MEDIATION_LAPSED: 'Direct settlement tried, no agreement',
  CLOSE_EVIDENCE: 'Evidence closed, sent for review',
  REOPEN_EVIDENCE: 'Evidence reopened',
  DECIDE: 'Decided',
  APPEAL: 'Appeal filed',
  ASSIGN_APPEAL: 'Appeal taken by a lead',
  DECIDE_APPEAL: 'Appeal decided',
  LAPSE: 'Appeal window closed',
};
export const actionLabel = (action: string): string => ACTION_LABELS[action] ?? humanise(action);
