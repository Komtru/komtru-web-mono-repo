'use client';

import type { FeedItem } from '@komtru/api-client';
import {
  useMarkNotificationRead,
  useMarkNotificationsRead,
  useNotificationFeed,
} from '@komtru/api-client/react';
import { Button, EmptyState, RiskBanner, ScreenColumn, ScreenHeader } from '@komtru/ui-kit';
import { useState } from 'react';
import { Loading, LoadProblem } from '../account/states';
import { whenLabel } from '../trade/format';

type Filter = 'ALL' | 'UNREAD' | 'TRADES' | 'SECURITY';

const FILTERS: readonly { id: Filter; label: string }[] = [
  { id: 'ALL', label: 'All' },
  { id: 'UNREAD', label: 'Unread' },
  { id: 'TRADES', label: 'Trades' },
  { id: 'SECURITY', label: 'Security' },
];

const TRADE_CATEGORIES = new Set(['TRADE', 'PAYMENT', 'DISPUTE']);

const matches = (item: FeedItem, filter: Filter): boolean =>
  filter === 'ALL' ||
  (filter === 'UNREAD' && item.readAt === null) ||
  (filter === 'TRADES' && TRADE_CATEGORIES.has(item.category)) ||
  (filter === 'SECURITY' && item.category === 'SECURITY');

/**
 * SP-M24: the durable list behind the bell. The platform has no "needs a response" field and no deep link on a
 * row, so the filters are the ones it can back (unread, trades, security) and a row is read only when marked.
 * Filters apply to the pages loaded so far. "Mark all read" marks the unread rows held, one by one.
 */
export function Notifications(): React.JSX.Element {
  const feed = useNotificationFeed();
  const mark = useMarkNotificationRead();
  const markMany = useMarkNotificationsRead();
  const [filter, setFilter] = useState<Filter>('ALL');
  const [problem, setProblem] = useState(false);
  const header = <ScreenHeader title="Notifications" backHref="/home" backLabel="Back" />;

  if (feed.isPending) {
    return (
      <ScreenColumn>
        {header}
        <Loading label="Loading your notifications" />
      </ScreenColumn>
    );
  }
  if (feed.data === undefined) {
    return (
      <ScreenColumn>
        {header}
        <LoadProblem what="your notifications" onRetry={() => void feed.refetch()} />
      </ScreenColumn>
    );
  }

  const all = feed.data.pages.flatMap((page) => page.items);
  const unread = all.filter((item) => item.readAt === null);
  const shown = all.filter((item) => matches(item, filter));

  const markOne = (id: string) => {
    setProblem(false);
    mark.mutate(id, {
      onError: () => {
        setProblem(true);
      },
    });
  };
  const markAll = () => {
    setProblem(false);
    markMany.mutate(
      unread.map((item) => item.id),
      {
        onError: () => {
          setProblem(true);
        },
      },
    );
  };

  return (
    <ScreenColumn>
      {header}
      {unread.length > 0 && (
        <Button
          type="button"
          variant="ghost"
          className="self-end"
          disabled={markMany.isPending}
          onClick={markAll}
        >
          Mark all read
        </Button>
      )}
      {all.length === 0 ? (
        <EmptyState
          title="Nothing needs you right now"
          body="Funding, shipping, inspection windows and dispute updates land here as they happen."
        />
      ) : (
        <>
          <div role="group" aria-label="Show" className="mb-[12px] flex gap-[6px]">
            {FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                aria-pressed={filter === f.id}
                onClick={() => {
                  setFilter(f.id);
                }}
                className={`rounded-full border-[1.5px] border-solid px-[12px] py-[6px] text-[12px] font-semibold ${
                  filter === f.id
                    ? 'border-trust-indigo bg-trust-indigo-soft text-trust-indigo'
                    : 'border-border-hairline text-slate'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
          {problem && <RiskBanner>We couldn’t mark that read. Try again.</RiskBanner>}
          {shown.length === 0 ? (
            <p role="status" className="text-[12.5px] text-slate">
              Nothing here in what’s loaded so far.
            </p>
          ) : (
            <ul aria-label="Notifications" className="m-0 list-none p-0">
              {shown.map((item) => {
                const title = item.subject ?? item.body;
                return (
                  <li
                    key={item.id}
                    className="mb-[8px] flex items-start gap-[10px] rounded-md border border-solid border-border-hairline bg-surface-primary p-[12px]"
                  >
                    <div className="min-w-0 flex-1">
                      <b id={`note-${item.id}`} className="block text-[13px]">
                        {title}
                      </b>
                      {item.subject !== null && (
                        <span className="block text-[12px] text-slate">{item.body}</span>
                      )}
                      <span className="block text-[11px] text-trust-gray">{whenLabel(item.queuedAt)}</span>
                    </div>
                    {item.readAt === null && (
                      <div className="flex flex-col items-end gap-[4px]">
                        <span className="text-[11px] font-semibold text-info-on-soft">Unread</span>
                        <button
                          type="button"
                          aria-describedby={`note-${item.id}`}
                          className="text-[11.5px] underline"
                          disabled={mark.isPending}
                          onClick={() => {
                            markOne(item.id);
                          }}
                        >
                          Mark read
                        </button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          {feed.hasNextPage && (
            <Button
              type="button"
              variant="secondary"
              disabled={feed.isFetchingNextPage}
              onClick={() => void feed.fetchNextPage()}
            >
              {feed.isFetchingNextPage ? 'Loading…' : 'Show older'}
            </Button>
          )}
        </>
      )}
    </ScreenColumn>
  );
}
