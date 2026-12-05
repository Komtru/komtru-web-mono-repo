// DX-13, the counter-proposal comparison: what you asked, what they countered, and what the agreement
// becomes if you accept.
//
// This is pure, so the rule about which two versions are compared — and which terms actually changed — is
// tested without rendering. Everything it needs comes from `GET /trades/:id/terms/versions` (O2); before
// that route existed the platform returned only the version the trade points at, so the reference's first
// column could not be drawn at all and the screen showed a single list of terms instead.
import type { TradeView } from '@komtru/api-client';
import type { TradeTermsVersion } from '@komtru/shared-types';
import type { VersionStep } from '@komtru/ui-kit';
import { addressLine, hoursLabel, naira, nairaShort } from '../format';

const record = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
const str = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;

/**
 * How the item travels, read off ONE version rather than off the trade. `readRequest` answers the same
 * question for the current terms; a superseded version needs the same reading of its own snapshot, because
 * the whole point of the comparison is that the two can differ.
 */
export function versionDelivery(version: TradeTermsVersion): string {
  const spec = record(version.itemSpec);
  const parkName = str(spec.parkName);
  if (spec.deliveryMode === 'PARK') return `Park · ${parkName ?? 'the chosen Park'}`;
  const charge = str(spec.deliveryChargeMinor);
  if (spec.deliveryMode === 'COURIER') {
    return ['Courier', charge === undefined ? undefined : naira(charge)].filter(Boolean).join(' · ');
  }
  return version.deliveryAddress === null ? 'To be arranged' : addressLine(version.deliveryAddress);
}

/** The three terms the reference compares, in its order. */
export const versionTerms = (version: TradeTermsVersion): { label: string; value: string }[] => [
  { label: 'Item price', value: nairaShort(version.itemAmountMinor) },
  { label: 'Delivery', value: versionDelivery(version) },
  { label: 'Inspection', value: hoursLabel(version.inspectionWindowHours) },
];

export interface ComparisonRow {
  label: string;
  /** The reader's own value, set ONLY where the counter changed it: an unchanged row is not a diff. */
  before: string | undefined;
  after: string;
}

export interface Comparison {
  /** The reader's most recent version below the one on screen. */
  yours: TradeTermsVersion;
  /** The version the trade points at: the counter waiting to be answered. */
  theirs: TradeTermsVersion;
  rows: ComparisonRow[];
  /** Oldest first, as the reference's "Version history" draws it. */
  steps: VersionStep[];
}

const roleWord = (role: 'BUYER' | 'SELLER'): string => (role === 'BUYER' ? 'Buyer' : 'Seller');

/**
 * The pair to compare, or `undefined` when there is nothing to compare: an opening proposal answers nothing,
 * and a version the reader wrote themselves is not a counter TO them. The screen falls back to the plain
 * terms list in both cases rather than drawing an empty column.
 */
export function counterComparison(
  versions: readonly TradeTermsVersion[],
  trade: TradeView,
): Comparison | undefined {
  const current = trade.terms;
  if (current === null || current.versionNumber < 2) return undefined;
  const ordered = [...versions].sort((a, b) => b.versionNumber - a.versionNumber);
  const theirs = ordered.find((version) => version.versionNumber === current.versionNumber);
  if (theirs === undefined || theirs.proposedByYou) return undefined;
  const yours = ordered.find(
    (version) => version.versionNumber < theirs.versionNumber && version.proposedByYou,
  );
  if (yours === undefined) return undefined;

  const mine = versionTerms(yours);
  const rows = versionTerms(theirs).map((row, index) => {
    const before = mine[index]?.value;
    return { label: row.label, before: before === row.value ? undefined : before, after: row.value };
  });

  const oldest = [...ordered].reverse();
  const steps: VersionStep[] = oldest.map((version) => ({
    id: String(version.versionNumber),
    title: `Version ${String(version.versionNumber)} · ${
      version.proposedByYou
        ? version.versionNumber === 1
          ? 'Your proposal'
          : 'Your counter'
        : `${roleWord(version.proposedByRole)} ${version.versionNumber === 1 ? 'proposal' : 'counter'}`
    }`,
    detail: version.current
      ? `${nairaShort(version.itemAmountMinor)} · awaiting you`
      : nairaShort(version.itemAmountMinor),
    state: version.current ? 'active' : 'done',
  }));

  return { yours, theirs, rows, steps };
}
