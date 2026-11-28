import type { Passport, PassportBadge, ReportReason } from '@komtru/api-client';

/** Two letters for the hero's avatar: a business's first two words, a person's first and last. */
export function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '?';
  if (words.length === 1) return words[0]!.slice(0, 2).toUpperCase();
  return `${words[0]![0]}${words[1]![0]}`.toUpperCase();
}

/** "4 yrs", "1 yr", or "New" inside the first year: never "0 yrs", which reads as a failing record. */
export function activeSince(memberSince: string, now: Date = new Date()): string {
  const since = new Date(`${memberSince}T00:00:00Z`);
  if (Number.isNaN(since.getTime())) return 'New';
  let years = now.getUTCFullYear() - since.getUTCFullYear();
  const anniversary = Date.UTC(now.getUTCFullYear(), since.getUTCMonth(), since.getUTCDate());
  if (now.getTime() < anniversary) years -= 1;
  if (years < 1) return 'New';
  return years === 1 ? '1 yr' : `${String(years)} yrs`;
}

export const memberSinceYear = (memberSince: string): string => memberSince.slice(0, 4);

/** `98.7%`, or a dash while there is no finished trade to measure. */
export const fulfilmentLabel = (rate: number | null): string => (rate === null ? '–' : `${String(rate)}%`);

export const BADGE_COPY: Record<PassportBadge, { label: string; means: string }> = {
  EMAIL_VERIFIED: { label: 'Verified Email', means: 'They confirmed their email address with a code.' },
  PHONE_VERIFIED: { label: 'Verified Phone', means: 'They confirmed their phone number with a code.' },
  IDENTITY_VERIFIED: {
    label: 'Verified Identity',
    means: 'Komtru checked their government ID and a live selfie. Their real name is on file.',
  },
  BUSINESS_VERIFIED: {
    label: 'Verified Business',
    means: 'Komtru checked their business registration against the corporate register.',
  },
  ENHANCED_DUE_DILIGENCE: {
    label: 'Enhanced checks',
    means: 'They passed Komtru’s extra checks for higher-value trading.',
  },
};

/** The line under the name. Only what the platform knows: it does not know a category or a city. */
export function subtitleOf(passport: Pick<Passport, 'kind' | 'merchant' | 'memberSince'>): string {
  const since = `Member since ${memberSinceYear(passport.memberSince)}`;
  if (passport.kind === 'MERCHANT') {
    const type =
      passport.merchant?.businessType === 'REGISTERED_BUSINESS' ? 'Registered business' : 'Merchant';
    return `${type} · ${since}`;
  }
  return since;
}

export const REPORT_OPTIONS: readonly { id: 'BLOCK' | ReportReason; label: string }[] = [
  { id: 'BLOCK', label: 'Block — they can’t propose Trades to me' },
  { id: 'IMPERSONATION', label: 'Report — impersonating another business' },
  { id: 'SUSPICIOUS_PRICING', label: 'Report — suspicious pricing or urgency tactics' },
  { id: 'OTHER', label: 'Report — something else' },
];

/** The relative age a review is shown with: "3 days ago". */
export function ago(iso: string, now: Date = new Date()): string {
  const days = Math.floor((now.getTime() - new Date(iso).getTime()) / 86_400_000);
  if (days < 1) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 30) return `${String(days)} days ago`;
  const months = Math.floor(days / 30);
  if (months < 12) return months === 1 ? 'a month ago' : `${String(months)} months ago`;
  const years = Math.floor(months / 12);
  return years === 1 ? 'a year ago' : `${String(years)} years ago`;
}
