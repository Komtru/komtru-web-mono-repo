// How risk is written on the TrustOps screens (F-052). The platform sends codes and ISO dates; these are the
// words a reviewer reads. No score appears anywhere: the platform does not send one (M13 D4).
import type {
  RestrictionType,
  ReviewItem,
  ReviewStatus,
  RiskCategory,
  WatchlistEffect,
  WatchlistKind,
  WatchlistStatus,
} from '@komtru/api-client';
import type { ChipTone } from '@komtru/ui-kit';

export const RISK_HREF = '/risk';
export const WATCHLISTS_HREF = '/risk/watchlists';
export const COMPLIANCE_HREF = '/risk/compliance';
export const riskHref = (id: string): string => `${RISK_HREF}/${id}`;

const STATUS_LABELS: Record<ReviewStatus, string> = {
  OPEN: 'Open',
  IN_REVIEW: 'Under review',
  CLEARED: 'Cleared',
  CONFIRMED_FRAUD: 'Fraud confirmed',
  ESCALATED: 'Escalated',
};
export const statusLabel = (status: ReviewStatus): string => STATUS_LABELS[status];

export function statusTone(status: ReviewStatus): ChipTone {
  switch (status) {
    case 'OPEN':
      return 'awaiting';
    case 'IN_REVIEW':
      return 'verifying';
    case 'CONFIRMED_FRAUD':
      return 'risk';
    default:
      return 'resolved';
  }
}

export const CATEGORY_LABELS: Record<RiskCategory, string> = {
  IDENTITY: 'Identity',
  PAYMENTS: 'Payments',
  BEHAVIOUR: 'Behaviour',
};

/** "9 signals in 30 days · 1 restriction in force": what a case touches, from the two counts the platform sends. */
export function touchesLabel(item: Pick<ReviewItem, 'signals30d' | 'restrictionsInForce'>): string {
  const signals = `${item.signals30d} signal${item.signals30d === 1 ? '' : 's'} in 30 days`;
  if (item.restrictionsInForce === 0) return signals;
  return `${signals} · ${item.restrictionsInForce} restriction${item.restrictionsInForce === 1 ? '' : 's'} in force`;
}

export const personLabel = (subject: { username: string | null; publicId: string }): string =>
  subject.username ?? subject.publicId;

export const RESTRICTION_LABELS: Record<RestrictionType, string> = {
  TRADE_HOLD: 'New trades paused',
  PAYOUT_HOLD: 'Payouts held',
  FULL_FREEZE: 'Account frozen',
};

const DAY = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'Africa/Lagos',
});
export const dayLabel = (iso: string): string => DAY.format(new Date(iso));

/** "Until 30 Nov, 09:00", or "No end date" for the indefinite one a second person has to sign off. */
export const untilLabel = (expiresAt: string | null): string =>
  expiresAt === null ? 'No end date' : `Until ${dayLabel(expiresAt)}`;

/** "90 days" or "4h": how long an entry has left, rounded down to what a person can act on. */
export function endsIn(expiresAt: string, now: Date = new Date()): string {
  const minutes = Math.floor((new Date(expiresAt).getTime() - now.getTime()) / 60_000);
  if (minutes <= 0) return 'Ended';
  const days = Math.floor(minutes / 1440);
  if (days >= 1) return days === 1 ? '1 day' : `${days} days`;
  const hours = Math.floor(minutes / 60);
  return hours >= 1 ? `${hours}h` : `${minutes}m`;
}

export const KIND_LABELS: Record<WatchlistKind, string> = {
  DEVICE: 'Devices',
  PHONE: 'Phone numbers',
  ACCOUNT: 'Accounts',
  HUB: 'Hubs',
};

export const KIND_NOUN: Record<WatchlistKind, string> = {
  DEVICE: 'device fingerprint',
  PHONE: 'phone number',
  ACCOUNT: 'account id',
  HUB: 'hub id',
};

export const EFFECT_LABELS: Record<WatchlistEffect, string> = { REVIEW: 'Review', BLOCK: 'Block' };
export const effectTone = (effect: WatchlistEffect): ChipTone => (effect === 'BLOCK' ? 'risk' : 'awaiting');

export const entryStatusLabel = (status: WatchlistStatus): string =>
  ({
    PENDING_APPROVAL: 'Waiting for a second approver',
    ACTIVE: 'On the list',
    REJECTED: 'Refused',
    REMOVED: 'Removed',
  })[status];

/** The reviewer's choices on OP-18, in the order the reference draws them, then the two it adds. */
export type Decision = 'PAUSE_TRADES' | 'HOLD_PAYOUTS' | 'FREEZE' | 'CLEAR' | 'CONFIRM_FRAUD' | 'ESCALATE';
