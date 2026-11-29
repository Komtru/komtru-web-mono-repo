'use client';

import type { TradeListItem } from '@komtru/shared-types';
import { useTradeList } from '@komtru/api-client/react';
import { Button, EmptyState, ScreenColumn, ScreenHeader, SectionLabel, TradeRow } from '@komtru/ui-kit';
import { useEffect, useState } from 'react';
import { Loading, LoadProblem } from '../../account/states';
import { describeTrade, initialsOf, nairaShort, partyName } from '../format';

type Outcome = 'ALL' | 'COMPLETED' | 'CANCELLED' | 'DISPUTED';

const OUTCOMES: readonly { id: Outcome; label: string }[] = [
  { id: 'ALL', label: 'All' },
  { id: 'COMPLETED', label: 'Completed' },
  { id: 'CANCELLED', label: 'Cancelled' },
  { id: 'DISPUTED', label: 'Disputed' },
];

const OUTCOME_STATUSES: Record<Exclude<Outcome, 'ALL'>, readonly string[]> = {
  COMPLETED: ['COMPLETED', 'SETTLED'],
  CANCELLED: ['CANCELLED', 'CANCELLED_REFUNDED', 'EXPIRED', 'DECLINED', 'REJECTED'],
  DISPUTED: ['DISPUTED', 'RESOLVED_REFUNDED', 'RESOLVED_RELEASED'],
};

const LAGOS = 'Africa/Lagos';
const monthOf = (iso: string): string =>
  new Intl.DateTimeFormat('en-US', { timeZone: LAGOS, month: 'long', year: 'numeric' }).format(new Date(iso));
const dayOf = (iso: string): string =>
  new Intl.DateTimeFormat('en-GB', { timeZone: LAGOS, day: 'numeric', month: 'short' }).format(new Date(iso));

const haystack = (trade: TradeListItem): string =>
  [
    trade.item.title,
    trade.item.categoryName,
    trade.tradeCode,
    trade.counterparty === null ? null : partyName(trade.counterparty),
    trade.counterparty?.username,
  ]
    .filter((part): part is string => typeof part === 'string')
    .join(' ')
    .toLowerCase();

/**
 * SP-M21 (F-031): every trade the person is in, newest first, by month. `GET /trades` has no search and no outcome
 * filter, so both are applied to the pages read; while a search is typed the rest of the list is read so it covers
 * every trade, not just the first page.
 */
export function TradeHistory(): React.JSX.Element {
  const list = useTradeList('ALL');
  const [outcome, setOutcome] = useState<Outcome>('ALL');
  const [query, setQuery] = useState('');
  const searching = query.trim() !== '';
  const { hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage } = list;
  const pagesRead = list.data?.pages.length ?? 0;
  useEffect(() => {
    if (searching && hasNextPage && !isFetchingNextPage && !isFetchNextPageError) void fetchNextPage();
  }, [searching, pagesRead, hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage]);

  const header = <ScreenHeader title="History" backHref="/trades" backLabel="Back to your trades" />;
  if (list.isPending) {
    return (
      <ScreenColumn>
        {header}
        <Loading label="Loading your history" />
      </ScreenColumn>
    );
  }
  if (list.data === undefined) {
    return (
      <ScreenColumn>
        {header}
        <LoadProblem what="your history" onRetry={() => void list.refetch()} />
      </ScreenColumn>
    );
  }

  const all = list.data.pages.flatMap((page) => page.items);
  if (all.length === 0) {
    return (
      <ScreenColumn>
        {header}
        <EmptyState
          title="No trades yet"
          body="Every trade you take part in, finished or not, is kept here."
          action={
            <Button asChild>
              <a href="/trade/new">Start a trade</a>
            </Button>
          }
        />
      </ScreenColumn>
    );
  }

  const needle = query.trim().toLowerCase();
  const shown = all.filter(
    (trade) =>
      (outcome === 'ALL' || OUTCOME_STATUSES[outcome].includes(trade.status)) &&
      (needle === '' || haystack(trade).includes(needle)),
  );
  const months: { month: string; trades: TradeListItem[] }[] = [];
  for (const trade of shown) {
    const month = monthOf(trade.updatedAt);
    const last = months[months.length - 1];
    if (last?.month === month) last.trades.push(trade);
    else months.push({ month, trades: [trade] });
  }

  return (
    <ScreenColumn>
      {header}
      <input
        type="search"
        role="searchbox"
        aria-label="Search by item, seller or code"
        placeholder="Search by item, seller or code"
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
        }}
        className="mb-[10px] w-full rounded-md border border-solid border-border-hairline bg-surface-primary p-[12px] text-[13px]"
      />
      <div role="tablist" aria-label="Outcome" className="mb-[12px] flex gap-[6px]">
        {OUTCOMES.map((o) => (
          <button
            key={o.id}
            type="button"
            role="tab"
            aria-selected={outcome === o.id}
            onClick={() => {
              setOutcome(o.id);
            }}
            className={`rounded-full border-[1.5px] border-solid px-[12px] py-[6px] text-[12px] font-semibold ${
              outcome === o.id
                ? 'border-trust-indigo bg-trust-indigo-soft text-trust-indigo'
                : 'border-border-hairline text-slate'
            }`}
          >
            {o.label}
          </button>
        ))}
      </div>
      {shown.length === 0 ? (
        <EmptyState
          title="No trades match"
          body={
            hasNextPage
              ? 'Nothing in the trades read so far. Show older ones to look further back.'
              : 'Try another word or another outcome.'
          }
        />
      ) : (
        months.map(({ month, trades }) => (
          <section key={month} aria-label={month}>
            <SectionLabel>{month}</SectionLabel>
            <ul className="m-0 list-none p-0">
              {trades.map((trade) => {
                const state = describeTrade(trade);
                return (
                  <li key={trade.id}>
                    <TradeRow
                      amount={trade.itemAmountMinor === null ? '—' : nairaShort(trade.itemAmountMinor)}
                      status={{ tone: state.tone, label: state.label }}
                      {...(trade.counterparty === null
                        ? {}
                        : {
                            counterparty: {
                              name: partyName(trade.counterparty),
                              initials: initialsOf(partyName(trade.counterparty).replace(/^@/, '')),
                            },
                          })}
                      sub={`${trade.item.title ?? trade.item.categoryName ?? 'Trade'} · ${dayOf(trade.updatedAt)}`}
                      href={`/trade/${trade.id}`}
                    />
                  </li>
                );
              })}
            </ul>
          </section>
        ))
      )}
      {hasNextPage && !searching && (
        <Button
          type="button"
          variant="secondary"
          disabled={isFetchingNextPage}
          onClick={() => void fetchNextPage()}
        >
          {isFetchingNextPage ? 'Loading…' : 'Show older'}
        </Button>
      )}
      {isFetchNextPageError && (
        <p role="alert" className="mt-[8px] text-[12px] font-semibold text-risk-on-soft">
          Couldn’t load more trades. Try again.
        </p>
      )}
      <Button asChild variant="secondary" className="mt-[8px]">
        <a href="/account/statements">Export statement</a>
      </Button>
    </ScreenColumn>
  );
}
