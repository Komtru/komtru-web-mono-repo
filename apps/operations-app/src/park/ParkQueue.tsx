'use client';

// OP-07, Park network applications: the data-table pattern with the clock first. Each row says what is
// missing, so a reviewer sees at a glance whether an application is worth opening today.
import type { ParkApplicationStatus, ParkQueueItem } from '@komtru/api-client';
import { Chip, EmptyState, FilterBar, type DataColumn } from '@komtru/ui-kit';
import Link from 'next/link';
import { useState } from 'react';
import { ListStates } from '../identity/PeopleQueue';
import { dueLabel } from '../identity/format';
import { useStaffViewer } from '../shell/viewer';
import { originLabel, parkLabel, placeLabel, statusLabel, statusTone, submittedLabel } from './format';
import { useParkQueue } from './hooks';
import { ParkFrame, parkApplicationHref } from './shared';

type Filter = 'open' | ParkApplicationStatus;

const CHIPS: readonly { id: Filter; label: string }[] = [
  { id: 'open', label: 'Awaiting review' },
  { id: 'SUBMITTED', label: 'Not yet taken' },
  { id: 'IN_REVIEW', label: 'In review' },
  { id: 'CHANGES_REQUESTED', label: 'Changes requested' },
  { id: 'APPROVED', label: 'Approved' },
  { id: 'REJECTED', label: 'Rejected' },
];

function Queue(): React.JSX.Element {
  const [filter, setFilter] = useState<Filter>('open');
  const result = useParkQueue(filter === 'open' ? undefined : filter, true);
  const now = new Date();

  const columns: DataColumn<ParkQueueItem>[] = [
    {
      key: 'hub',
      header: 'Hub',
      render: (row) => (
        <>
          <b>{parkLabel(row.operatorName, row.branchName)}</b>
          <div className="font-mono text-[11px] text-slate">
            {row.caseNumber} · {row.applicantPublicId}
            {row.submissionCount > 1 ? ` · submission ${row.submissionCount}` : ''}
          </div>
        </>
      ),
    },
    { key: 'city', header: 'City', render: (row) => placeLabel(row.cityName, row.stateName) },
    {
      key: 'origin',
      header: 'Applied',
      render: (row) => (
        <Chip tone="verified" dot={false}>
          {originLabel(row.origin)}
        </Chip>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => <Chip tone={statusTone(row.status)}>{statusLabel(row.status)}</Chip>,
    },
    {
      key: 'clock',
      header: 'Clock',
      render: (row) => {
        if (row.caseState === 'DECIDED' || row.caseState === 'CLOSED' || row.status === 'CHANGES_REQUESTED') {
          return <span className="font-mono text-[12px] text-slate">Stopped</span>;
        }
        const due = dueLabel(row.slaDueAt, now);
        return (
          <span
            className={
              due.overdue
                ? 'font-mono text-[12px] font-semibold text-risk-on-soft'
                : 'font-mono text-[12px] font-semibold text-success-on-soft'
            }
          >
            {due.label}
          </span>
        );
      },
    },
    {
      key: 'waiting',
      header: 'Waiting',
      render: (row) => <span className="font-mono text-[12px]">{submittedLabel(row.submittedAt, now)}</span>,
    },
    {
      key: 'review',
      header: 'Action',
      render: (row) => (
        <Link
          href={parkApplicationHref(row.applicationId)}
          aria-label={`Review ${parkLabel(row.operatorName, row.branchName)} ${row.caseNumber}`}
          className="inline-block rounded-md border-[1.5px] border-solid border-border-hairline bg-surface-elevated px-[20px] py-[10px] text-[13px] font-semibold text-midnight-text"
        >
          Review
        </Link>
      ),
    },
  ];

  return (
    <>
      <FilterBar
        label="Show"
        chips={CHIPS.map((chip) => ({ id: chip.id, label: chip.label, active: filter === chip.id }))}
        onChipToggle={(id) => setFilter(id as Filter)}
      />
      <ListStates
        result={result}
        caption="Park hub applications"
        noun="the park hub applications"
        emptyTitle="No applications here"
        emptyBody={
          filter === 'open'
            ? 'Nothing is waiting for a decision right now. New applications appear here as soon as they are submitted.'
            : 'No application matches this filter.'
        }
        failedTitle="We could not load the applications"
        rows={result.rows}
        columns={columns}
        rowKey={(row) => row.applicationId}
      />
    </>
  );
}

export function ParkQueue(): React.JSX.Element {
  const { permissions } = useStaffViewer();
  return (
    <ParkFrame
      current="custody"
      title="Park network applications"
      description="Agents applying to run a Park hub, with the clock that runs on each."
    >
      {permissions.has('park.view') ? (
        <Queue />
      ) : (
        <EmptyState
          title="Park applications are not part of your role"
          body="Your role does not include this view. If you need it, ask your team lead to review your access."
        />
      )}
    </ParkFrame>
  );
}
