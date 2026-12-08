'use client';

import { Banner, Button, EmptyState, SectionLabel, Skeleton } from '@komtru/ui-kit';
import { HandoverRow } from '../components/HandoverRow';
import { ScreenError } from '../components/ScreenError';
import { ScreenFooter } from '../components/ScreenFooter';
import { StatCell } from '../components/StatCell';
import { useHandoverLog } from '../hubs/handovers';
import { useHub } from '../hubs/HubProvider';
import { statementCsv } from '../hubs/statement';

/**
 * SP-M32. The reference draws a commission statement: ₦ amounts per parcel, a monthly total and "paid every
 * Friday". Komtru pays an agent nothing (design C23), so this is a handover statement: how many parcels the hub
 * handed over in each period, and which. "Download statement" writes the handovers on screen as a file.
 */
export function StatementScreen(): React.JSX.Element {
  const { assignment } = useHub();
  const log = useHandoverLog(assignment.hub.id, 100);

  // Offline at first load a query is held "paused", neither pending nor errored: say so instead of a skeleton.
  const unreachable = log.data === undefined && (log.isError || log.fetchStatus === 'paused');
  if (log.isPending && !unreachable) {
    return (
      <div role="status" aria-label="Loading the statement">
        <Skeleton lines={4} />
      </div>
    );
  }
  if (unreachable) {
    return (
      <ScreenError
        what="the statement"
        onRetry={() => {
          void log.refetch();
        }}
      />
    );
  }
  if (log.isPending) {
    return (
      <div role="status" aria-label="Loading the statement">
        <Skeleton lines={4} />
      </div>
    );
  }
  const { counts, items, total } = log.data;
  const download = (): void => {
    const blob = new Blob([statementCsv(assignment.hub.code, items)], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `handovers-${assignment.hub.code}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };
  return (
    <>
      {log.isError && (
        <Banner tone="warning" title="Showing what we last loaded">
          We could not refresh just now, so this statement may be out of date.
        </Banner>
      )}
      <div className="mb-[16px] grid grid-cols-2 gap-[8px]">
        <StatCell label="Last 30 days" value={counts.last30Days} />
        <StatCell label="Handovers" value={counts.allTime} note="All time" />
      </div>
      <section aria-label="Recent">
        <SectionLabel>Recent</SectionLabel>
        {items.length === 0 ? (
          <EmptyState
            title="Nothing to show yet"
            body="Handovers appear here once you hand a parcel to a buyer."
          />
        ) : (
          <ul className="m-0 list-none p-0">
            {items.map((item) => (
              <HandoverRow key={item.parcelId} tradeCode={item.tradeCode} releasedAt={item.releasedAt} />
            ))}
          </ul>
        )}
      </section>
      {items.length < total && (
        <p className="text-[11.5px] text-slate">
          The file holds the latest {items.length} of {total} handovers.
        </p>
      )}
      <ScreenFooter>
        <Button type="button" variant="secondary" onClick={download} disabled={items.length === 0}>
          Download statement
        </Button>
      </ScreenFooter>
    </>
  );
}
