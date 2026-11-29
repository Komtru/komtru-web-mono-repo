// OP-45: devices, numbers, accounts and hubs that deserve a closer look (REVIEW) or a stop (BLOCK). Every
// entry has a reason and an end date, "so nothing stays on a list by accident", and blocking needs a second
// approver.
//
// D1's one exception to "never automated": a hard blocklist match freezes the account pending review. The
// freeze is rule-sourced, so it must expire, and it expires with the entry that caused it.
export const WATCHLIST_KINDS = ['DEVICE', 'PHONE', 'ACCOUNT', 'HUB'] as const;
export type WatchlistKind = (typeof WATCHLIST_KINDS)[number];

export const WATCHLIST_EFFECTS = ['REVIEW', 'BLOCK'] as const;
export type WatchlistEffect = (typeof WATCHLIST_EFFECTS)[number];

export const WATCHLIST_STATUSES = ['PENDING_APPROVAL', 'ACTIVE', 'REJECTED', 'REMOVED'] as const;
export type WatchlistStatus = (typeof WATCHLIST_STATUSES)[number];

/** The longest an entry may stand. M13 sets none; a year is the platform's own ceiling for a temporary grant. */
export const MAX_ENTRY_DAYS = 365;
const DAY_MS = 86_400_000;

export const entryNeedsApproval = (effect: WatchlistEffect): boolean => effect === 'BLOCK';

export const entryExpiry = (days: number, now: Date): Date | null =>
  Number.isInteger(days) && days >= 1 && days <= MAX_ENTRY_DAYS
    ? new Date(now.getTime() + days * DAY_MS)
    : null;

/** Kinds an event can match today. A phone number or a hub has no event carrying it yet, so nothing counts a hit. */
export const MATCHABLE_KINDS: readonly WatchlistKind[] = ['DEVICE', 'ACCOUNT'];
export const isMatchable = (kind: WatchlistKind): boolean => MATCHABLE_KINDS.includes(kind);

/** "device •••• 7f3a": enough to recognise the entry, never the whole value. */
export function maskValue(kind: WatchlistKind, value: string): string {
  const tail = value
    .replace(/[^0-9a-zA-Z]/g, '')
    .slice(-4)
    .toLowerCase();
  const prefix = { DEVICE: 'device', PHONE: 'number', ACCOUNT: 'account', HUB: 'hub' }[kind];
  return `${prefix} •••• ${tail}`;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HEX = /^[0-9a-f]{16,128}$/i;
const PHONE = /^\+?[0-9][0-9 ()-]{6,20}$/;

/** A value the entry kind can hold, normalised; null when it is not one. */
export function normaliseValue(kind: WatchlistKind, raw: string): string | null {
  const value = raw.trim();
  switch (kind) {
    case 'DEVICE':
      return HEX.test(value) ? value.toLowerCase() : null;
    case 'ACCOUNT':
    case 'HUB':
      return UUID.test(value) ? value.toLowerCase() : null;
    case 'PHONE':
      return PHONE.test(value) ? value.replace(/[^0-9+]/g, '') : null;
  }
}
