'use client';

// DX-13 (and TX-08 at tablet width): the counter-proposal comparison. Three panels side by side on a
// desktop, stacked on a phone — what you asked, what they countered, and the agreement you would be
// accepting — with the version history under them.
//
// Every figure here comes from `GET /trades/:id/terms/versions` (O2). Nothing is inferred: a version the
// platform has not sent is not drawn, and when the read fails the screen says so and still shows the terms
// on offer, because a failed comparison must never hide what is being proposed.
import type { TradeView } from '@komtru/api-client';
import { useTradeTermsVersions } from '@komtru/api-client/react';
import { CounterDiffRow, SectionLabel, Skeleton, TermList, TermRow, VersionTimeline } from '@komtru/ui-kit';
import { Panel } from '../workspace/layout';
import { TermsRows } from '../parts';
import { counterComparison, type Comparison } from './compare';

const roleWord = (role: 'BUYER' | 'SELLER'): string => (role === 'BUYER' ? 'Buyer' : 'Seller');

/**
 * The comparison this trade's versions make, or `undefined` while it cannot be drawn — still loading, failed,
 * nothing to compare. `TradeScreen` reads it too, so the banner only promises differences when there are rows
 * on screen to read them in; both calls share one query, so asking twice costs nothing.
 */
export function useComparison(trade: TradeView): Comparison | undefined {
  const enabled = (trade.terms?.versionNumber ?? 1) > 1;
  const versions = useTradeTermsVersions(trade.id, enabled);
  if (!enabled || versions.data === undefined) return undefined;
  return counterComparison(
    versions.data.pages.flatMap((page) => page.items),
    trade,
  );
}

/**
 * The comparison, or the plain terms list when there is nothing to compare — an opening proposal, a trade
 * whose current version the reader wrote themselves, or a platform that has not sent the earlier version.
 */
export function CounterComparison({ trade }: { trade: TradeView }): React.JSX.Element {
  // A first proposal answers nothing, so it never asks: the plain list is the whole screen.
  const enabled = (trade.terms?.versionNumber ?? 1) > 1;
  const versions = useTradeTermsVersions(trade.id, enabled);
  const comparison = useComparison(trade);
  const plain = (
    <>
      <SectionLabel>
        {trade.yourRole === 'SELLER' ? 'Their proposed terms' : 'Terms of this trade'}
      </SectionLabel>
      <TermsRows trade={trade} />
    </>
  );

  if (!enabled) return plain;
  if (versions.isPending) {
    return (
      <>
        {plain}
        <div role="status" aria-label="Loading the earlier versions" aria-busy="true" className="mb-[16px]">
          <Skeleton width="full" lines={3} />
        </div>
      </>
    );
  }
  if (versions.isError) {
    return (
      <>
        {plain}
        <p role="alert" className="mb-[16px] text-[12px] leading-[1.6] text-risk-on-soft">
          We couldn&apos;t load what was proposed before this version.{' '}
          <button
            type="button"
            className="underline"
            onClick={() => {
              void versions.refetch();
            }}
          >
            Try again
          </button>
        </p>
      </>
    );
  }

  if (comparison === undefined) return plain;
  const { theirs, yourTerms, theirTerms, rows, steps } = comparison;
  const theirSide = `${roleWord(theirs.proposedByRole)}’s counter`;

  return (
    <>
      <div className="mb-[16px] grid gap-[16px] md:grid-cols-2 lg:grid-cols-3">
        <Panel title="Your proposal">
          <TermList aria-label="Your proposal">
            {yourTerms.map((row) => (
              <TermRow key={row.label} label={row.label}>
                {row.value}
              </TermRow>
            ))}
          </TermList>
        </Panel>
        <Panel title={theirSide}>
          {/* Not a `TermList`: a changed row is a `CounterDiffRow`, which is not a `dt`/`dd` pair, and a
              description list may not hold one. A list of rows carries the same meaning and nests both. */}
          <ul aria-label={theirSide} className="m-0 list-none p-0">
            {rows.map((row) => (
              <li key={row.label}>
                {row.before === undefined ? (
                  <div className="flex items-start justify-between gap-[10px] border-b border-solid border-border-hairline py-[10px] text-[12.5px] last:border-b-0">
                    <span className="shrink-0 font-semibold">{row.label}</span>
                    <span className="max-w-[55%] text-right text-slate">{row.after}</span>
                  </div>
                ) : (
                  <CounterDiffRow label={row.label} before={row.before} after={row.after} />
                )}
              </li>
            ))}
          </ul>
        </Panel>
        <Panel title="If you accept">
          <TermList aria-label="If you accept">
            {theirTerms.map((row) => (
              <TermRow key={row.label} label={row.label}>
                {row.value}
              </TermRow>
            ))}
          </TermList>
          <p className="mt-[6px] text-[11.5px] leading-[1.6] text-trust-gray">
            Version {String(theirs.versionNumber)} becomes the agreement.
          </p>
        </Panel>
      </div>
      <Panel title="Version history" className="mb-[16px]">
        <VersionTimeline aria-label="Versions of this proposal" steps={steps} />
        {versions.hasNextPage && (
          <button
            type="button"
            className="mt-[10px] text-[11.5px] font-semibold text-trust-indigo underline"
            onClick={() => {
              void versions.fetchNextPage();
            }}
            disabled={versions.isFetchingNextPage}
          >
            {versions.isFetchingNextPage ? 'Loading…' : 'Show earlier versions'}
          </button>
        )}
      </Panel>
    </>
  );
}
