'use client';

import type { LogisticsMe, LogisticsPackage } from '@komtru/api-client';
import { Banner, Button, Card, Chip, EmptyState, OfflineBanner, Select } from '@komtru/ui-kit';
import Link from 'next/link';
import { useState } from 'react';
import { RequestDecision } from './actions';
import { usePackageList } from './hooks';
import { usePackagesLive } from './live';
import { useOnline } from './online';
import {
  STATUS_CHIP,
  STATUS_FILTER_OPTIONS,
  STATUS_LABEL,
  formatStamp,
  isStatusFilter,
  routeSummary,
  stampFor,
  type Notice,
  type StatusFilter,
} from './pipeline';

export interface PackagesScreenProps {
  me: LogisticsMe;
}

/**
 * T-162's board: every package this company has been asked to carry, narrowable to one stage, with
 * accept and reject in front of the person on anything still only `REQUESTED`.
 *
 * The filter asks the platform (`?status=`) rather than hiding rows in the browser, so a narrowed
 * board is still the whole truth about that stage — a list cut client-side would silently stop at
 * whatever the first page happened to hold.
 *
 * What a row shows of the trade is the **board** level and no more (owner decision, 2026-12-05):
 * the town at each end and how big the parcel is, which is what a company needs to decide whether
 * to take the job. No street, no landmark, nobody's name and no phone number — those arrive on the
 * detail once the job has been accepted, and the number only at the step it belongs to. A row that
 * carried an address would hand a partner's whole roster the home addresses of people who agreed
 * to no such thing.
 */
export function PackagesScreen({ me }: PackagesScreenProps): React.JSX.Element {
  const [status, setStatus] = useState<StatusFilter>('ALL');
  const packages = usePackageList(status);
  const online = useOnline();
  const [notice, setNotice] = useState<Notice | null>(null);
  // One room for the whole portal, named by the viewer's own company. A refused room or a dead
  // socket falls back to a 30s read, so the board is never waiting on a push it will not get.
  usePackagesLive(me.company.id);

  const disabled = me.company.status === 'DISABLED';

  return (
    <div className="max-w-[860px]">
      {!online && (
        <OfflineBanner title="You’re offline">
          Showing the board as it was — it refreshes itself once you’re back. An action will not go through
          until then, and trying again afterwards is safe: it cannot move a package twice.
        </OfflineBanner>
      )}
      {notice !== null && (
        <Banner tone={notice.tone} title={notice.title}>
          {notice.body}
        </Banner>
      )}

      <div className="mb-[16px] max-w-[260px]">
        <Select
          label="Status"
          name="status"
          value={status}
          options={STATUS_FILTER_OPTIONS}
          onChange={(event) => {
            const next = event.target.value;
            if (isStatusFilter(next)) setStatus(next);
          }}
        />
      </div>

      <Body
        status={status}
        companyName={me.company.name}
        disabled={disabled}
        onNotice={setNotice}
        query={packages}
      />
    </div>
  );
}

function Body({
  status,
  companyName,
  disabled,
  onNotice,
  query,
}: {
  status: StatusFilter;
  companyName: string;
  disabled: boolean;
  onNotice: (notice: Notice | null) => void;
  query: ReturnType<typeof usePackageList>;
}): React.JSX.Element {
  if (query.isPending) {
    return (
      <p role="status" className="text-[12px] text-slate">
        Loading your packages…
      </p>
    );
  }
  if (query.isError) {
    return (
      <EmptyState
        tone="error"
        title="We could not load your packages"
        body="Check your connection and try again."
        action={
          <Button
            type="button"
            onClick={() => {
              void query.refetch();
            }}
          >
            Try again
          </Button>
        }
      />
    );
  }

  const items = query.data.items;
  if (items.length === 0) {
    return status === 'ALL' ? (
      <EmptyState
        title="No packages yet"
        body={`When a seller asks ${companyName} to carry a trade, the request lands here and you accept or refuse it.`}
      />
    ) : (
      <EmptyState
        title={`No ${STATUS_LABEL[status].toLowerCase()} packages`}
        body="Nothing is at that stage right now. Choose another status to see the rest of the board."
      />
    );
  }

  return (
    <ul aria-label="Packages" className="m-0 list-none p-0">
      {items.map((item) => (
        <li key={item.id} aria-label={item.tradeCode}>
          <PackageRow item={item} disabled={disabled} onNotice={onNotice} />
        </li>
      ))}
    </ul>
  );
}

/** The latest thing that happened to this package, which is what a board is read for. */
const lastMoved = (item: LogisticsPackage): string =>
  `${STATUS_LABEL[item.status]} · ${formatStamp(stampFor(item, item.status) ?? item.updatedAt)}`;

function PackageRow({
  item,
  disabled,
  onNotice,
}: {
  item: LogisticsPackage;
  disabled: boolean;
  onNotice: (notice: Notice | null) => void;
}): React.JSX.Element {
  const decidable = item.status === 'REQUESTED' && !disabled;
  // The whole of what the board says about the trade: where it runs between, and how big it is.
  const route = routeSummary(item);
  const job = [route, item.item.size].filter((part) => part !== null && part !== '').join(' · ');
  return (
    <Card className="mb-[10px]">
      <div className="flex flex-wrap items-center gap-x-[14px] gap-y-[8px]">
        <div className="min-w-0 flex-1">
          <Link
            href={`/packages/${item.id}`}
            className="font-mono text-[13.5px] font-semibold text-midnight-text no-underline hover:underline"
          >
            {item.tradeCode}
          </Link>
          {job.length > 0 && <p className="m-0 mt-[2px] text-[12.5px] text-midnight-text">{job}</p>}
          <p className="m-0 mt-[2px] text-[11.5px] text-slate">{lastMoved(item)}</p>
        </div>
        <Chip tone={STATUS_CHIP[item.status]}>{STATUS_LABEL[item.status]}</Chip>
        {item.trackingNumber !== null && (
          <p className="m-0 font-mono text-[11.5px] text-slate">{item.trackingNumber}</p>
        )}
      </div>
      {decidable && <RequestDecision item={item} onNotice={onNotice} className="mt-[12px]" />}
    </Card>
  );
}
