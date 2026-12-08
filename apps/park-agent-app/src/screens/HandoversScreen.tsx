'use client';

import { Banner, Button, EmptyState, SectionLabel, Skeleton } from '@komtru/ui-kit';
import { useState } from 'react';
import { HandoverRow } from '../components/HandoverRow';
import { ScreenError } from '../components/ScreenError';
import { StatCell } from '../components/StatCell';
import { MAX, PAGE, useHandoverLog } from '../hubs/handovers';
import { useHub } from '../hubs/HubProvider';

/**
 * PE1. The reference draws this as "Hub Earnings": a balance, a Withdraw button, a per-parcel rate. Komtru shows
 * no money anywhere in this app (design C23), so this is the handover log instead: how many parcels the hub has
 * handed over, and the latest releases. No earnings, no balance, no withdrawal — a listed deviation (T-174).
 */
export function HandoversScreen(): React.JSX.Element {
  const { assignment } = useHub();
  const [limit, setLimit] = useState(PAGE);
  const log = useHandoverLog(assignment.hub.id, limit);

  // Offline at first load a query is held "paused", neither pending nor errored: say so instead of a skeleton.
  const unreachable = log.data === undefined && (log.isError || log.fetchStatus === 'paused');
  if (log.isPending && !unreachable) {
    return (
      <div role="status" aria-label="Loading the handover log">
        <Skeleton lines={4} />
      </div>
    );
  }
  if (unreachable) {
    return (
      <ScreenError
        what="the handover log"
        onRetry={() => {
          void log.refetch();
        }}
      />
    );
  }
  if (log.isPending) {
    return (
      <div role="status" aria-label="Loading the handover log">
        <Skeleton lines={4} />
      </div>
    );
  }

  const { counts, items, total } = log.data;
  return (
    <>
      {log.isError && (
        <Banner tone="warning" title="Showing what we last loaded">
          We could not refresh just now, so these counts may be out of date.
        </Banner>
      )}
      <div className="mb-[16px] grid grid-cols-2 gap-[8px]">
        <StatCell label="Today" value={counts.today} note="Handed over" />
        <StatCell label="Last 7 days" value={counts.last7Days} />
        <StatCell label="Last 30 days" value={counts.last30Days} />
        <StatCell label="All time" value={counts.allTime} />
      </div>
      <section aria-label="Recent handovers">
        <SectionLabel>Recent handovers</SectionLabel>
        {items.length === 0 ? (
          <EmptyState
            title="No handovers yet"
            body="When you hand a parcel to a buyer against their PIN, it appears here."
          />
        ) : (
          <ul className="m-0 list-none p-0">
            {items.map((item) => (
              <HandoverRow key={item.parcelId} tradeCode={item.tradeCode} releasedAt={item.releasedAt} />
            ))}
          </ul>
        )}
        {items.length < total && limit < MAX && (
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              setLimit((current) => Math.min(MAX, current + PAGE));
            }}
          >
            Show older handovers
          </Button>
        )}
        {items.length < total && limit >= MAX && (
          <p className="text-[11px] text-slate">
            Showing the latest {items.length} of {total}.
          </p>
        )}
      </section>
      <p className="mt-[14px] text-[11px] leading-[1.6] text-trust-gray">
        A count of handovers at {assignment.hub.name}. Today is counted from midnight, Lagos time.
      </p>
    </>
  );
}
