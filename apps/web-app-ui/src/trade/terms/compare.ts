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
import { addressLine, hoursLabel, nairaShort } from '../format';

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
 *
 * It says it in `readRequest`'s own words — "Courier · <street, landmark>", the street alone when no mode
 * was chosen — because `TermsRows` draws that same trade's delivery as the street too, and a comparison that
 * worded it differently would read as a change where there is none. The address is not decoration here: a
 * counter may change it (`counterBodySchema` takes an `addressId`), and a line that left it out rendered two
 * different addresses as the same string, so a moved delivery produced no difference to see.
 */
export function versionDelivery(version: TradeTermsVersion): string {
  const spec = record(version.itemSpec);
  const parkName = str(spec.parkName);
  if (spec.deliveryMode === 'PARK') return `Park · ${parkName ?? 'the chosen Park'}`;
  const charge = str(spec.deliveryChargeMinor);
  if (spec.deliveryMode === 'COURIER') {
    // The quoted charge, when the seller has named one, after the address it is being charged to reach.
    return [
      'Courier',
      addressLine(version.deliveryAddress),
      charge === undefined ? undefined : nairaShort(charge),
    ]
      .filter(Boolean)
      .join(' · ');
  }
  return version.deliveryAddress === null ? 'To be arranged' : addressLine(version.deliveryAddress);
}

/** Where the seller is sending it from, as `readRequest`'s `sellerLocation` words it. */
const versionShipsFrom = (version: TradeTermsVersion): string =>
  version.shipsFromAddress === null ? 'Not given yet' : addressLine(version.shipsFromAddress);

/**
 * The three terms the reference compares, in its order — plus "Ships from" when the pair being compared
 * disagree about it.
 *
 * Why those three and not every field on a version:
 * - `inspectionWindowHours` and `deliveryGraceHours` are copied forward verbatim by the platform
 *   (`insertNextVersion` in `proposal.service.ts`), so no counter can ever move them. Inspection is still
 *   drawn, because the reference draws it; grace hours are left out — a row that can never differ in a
 *   comparison is noise. If a later ticket lets a counter change either, this is the function to revisit.
 * - `shipsFromAddress` CAN move: a seller's counter sends an `addressId`, and the platform snapshots it as
 *   the seller's own side of the terms. So it is compared — but only when it actually changed, so the usual
 *   counter keeps the reference's three rows.
 * - `itemSpec` is free-form beyond the delivery keys read above, so a change to, say, the condition shows
 *   up only in the item card, not as a row here. That is the reference's shape, not an oversight.
 */
export const versionTerms = (
  version: TradeTermsVersion,
  options: { shipsFrom?: boolean } = {},
): { label: string; value: string }[] => [
  { label: 'Item price', value: nairaShort(version.itemAmountMinor) },
  { label: 'Delivery', value: versionDelivery(version) },
  { label: 'Inspection', value: hoursLabel(version.inspectionWindowHours) },
  ...(options.shipsFrom === true ? [{ label: 'Ships from', value: versionShipsFrom(version) }] : []),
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
  /**
   * The outer two columns, built here rather than in the screen so all three columns carry the same labels
   * in the same order: a "Ships from" row on one side and not the other would put the rows out of step.
   */
  yourTerms: { label: string; value: string }[];
  theirTerms: { label: string; value: string }[];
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

  // Only when the seller's counter moved their own side; see `versionTerms`.
  const shipsFrom = versionShipsFrom(yours) !== versionShipsFrom(theirs);
  const yourTerms = versionTerms(yours, { shipsFrom });
  const theirTerms = versionTerms(theirs, { shipsFrom });
  const rows = theirTerms.map((row, index) => {
    const before = yourTerms[index]?.value;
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

  return { yours, theirs, yourTerms, theirTerms, rows, steps };
}
