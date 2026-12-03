'use client';

// OP-09, All hubs: the network at a glance. A hub is listed with its status, whether it is taking parcels,
// its primary agent and when it is next due a re-verification. Parcel counts per hub are not drawn: the
// custody module that holds them is not built yet, and a zero would be a lie.
import type { ParkHubItem, ParkHubStatus, ParkOperatingState } from '@komtru/api-client';
import { Chip, EmptyState, FilterBar, Select, TextField, type DataColumn } from '@komtru/ui-kit';
import Link from 'next/link';
import { useState } from 'react';
import { whenLabel } from '../cases/format';
import { ListStates } from '../identity/PeopleQueue';
import { useStaffViewer } from '../shell/viewer';
import { HUB_STATUS_LABELS, OPERATING_LABELS, hubStatusTone, placeLabel } from './format';
import { useParkHubs } from './hooks';
import { ParkFrame, parkHubHref } from './shared';

function Hubs(): React.JSX.Element {
  const [status, setStatus] = useState<ParkHubStatus | ''>('');
  const [operating, setOperating] = useState<ParkOperatingState | ''>('');
  const [search, setSearch] = useState('');
  const result = useParkHubs(status, operating, search, true);

  const columns: DataColumn<ParkHubItem>[] = [
    {
      key: 'hub',
      header: 'Hub',
      render: (row) => (
        <>
          <b>{row.name}</b>
          <div className="font-mono text-[11px] text-slate">{row.code}</div>
        </>
      ),
    },
    { key: 'city', header: 'City', render: (row) => placeLabel(row.cityName, row.stateName) },
    {
      key: 'status',
      header: 'Status',
      render: (row) => <Chip tone={hubStatusTone(row.status)}>{HUB_STATUS_LABELS[row.status]}</Chip>,
    },
    {
      key: 'operating',
      header: 'Taking parcels',
      render: (row) => (
        <Chip tone={row.operatingState === 'OPEN' ? 'resolved' : 'awaiting'} dot={false}>
          {OPERATING_LABELS[row.operatingState]}
        </Chip>
      ),
    },
    {
      key: 'agent',
      header: 'Primary agent',
      render: (row) =>
        row.primaryAgent === null ? (
          <span className="text-slate">None</span>
        ) : (
          <span className="font-mono text-[12px]">{row.primaryAgent.publicId}</span>
        ),
    },
    {
      key: 'review',
      header: 'Re-verify by',
      render: (row) => (
        <span className="font-mono text-[12px]">
          {row.reviewDueAt === null ? '—' : whenLabel(row.reviewDueAt)}
        </span>
      ),
    },
    {
      key: 'open',
      header: 'Action',
      render: (row) => (
        <Link
          href={parkHubHref(row.id)}
          aria-label={`Open ${row.name} ${row.code}`}
          className="inline-block rounded-md border-[1.5px] border-solid border-border-hairline bg-surface-elevated px-[20px] py-[10px] text-[13px] font-semibold text-midnight-text"
        >
          Open
        </Link>
      ),
    },
  ];

  return (
    <>
      <FilterBar label="Filter">
        <Select
          label="Status"
          value={status}
          onChange={(event) => setStatus(event.target.value as ParkHubStatus | '')}
          options={[
            { value: '', label: 'Any status' },
            ...Object.entries(HUB_STATUS_LABELS).map(([value, label]) => ({ value, label })),
          ]}
        />
        <Select
          label="Taking parcels"
          value={operating}
          onChange={(event) => setOperating(event.target.value as ParkOperatingState | '')}
          options={[
            { value: '', label: 'Any' },
            ...Object.entries(OPERATING_LABELS).map(([value, label]) => ({ value, label })),
          ]}
        />
        <TextField label="Search" value={search} onChange={(event) => setSearch(event.target.value)} />
      </FilterBar>
      <ListStates
        result={result}
        caption="Park hubs"
        noun="the park hubs"
        emptyTitle="No hubs here"
        emptyBody={
          status === '' && operating === '' && search === ''
            ? 'No hub has been approved yet. A hub appears here as soon as an application is approved.'
            : 'No hub matches these filters.'
        }
        failedTitle="We could not load the hubs"
        rows={result.rows}
        columns={columns}
        rowKey={(row) => row.id}
      />
    </>
  );
}

export function ParkHubs(): React.JSX.Element {
  const { permissions } = useStaffViewer();
  return (
    <ParkFrame
      current="hubs"
      title="All hubs"
      description="The network at a glance: which hubs are live, who runs them and when each is next re-verified."
    >
      {permissions.has('park.view') ? (
        <Hubs />
      ) : (
        <EmptyState
          title="Park hubs are not part of your role"
          body="Your role does not include this view. If you need it, ask your team lead to review your access."
        />
      )}
    </ParkFrame>
  );
}
