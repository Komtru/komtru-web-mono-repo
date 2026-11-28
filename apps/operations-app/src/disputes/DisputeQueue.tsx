'use client';

// The Disputes section's front page (F-035): the reviewer queue, oldest first, as the platform sorts
// it. OP-19 (all cases together) is the Work Queue's; this is the dispute-only list a reviewer works.
import type { ReviewerQueueView, StaffQueueRow } from '@komtru/api-client';
import { Chip, EmptyState, FilterBar, type DataColumn } from '@komtru/ui-kit';
import Link from 'next/link';
import { useState } from 'react';
import { ListStates } from '../identity/PeopleQueue';
import { useStaffViewer } from '../shell/viewer';
import {
  SETTLEMENTS_HREF,
  categoryLabel,
  clockLabel,
  disputeHref,
  naira,
  statusLabel,
  statusTone,
} from './format';
import { useDisputeQueue } from './hooks';
import { DisputesFrame, LINK_BUTTON } from './shared';

const VIEWS: readonly { id: ReviewerQueueView; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'mine', label: 'Mine' },
  { id: 'unassigned', label: 'Not taken' },
  { id: 'appeals', label: 'Appeals' },
];

function Queue(): React.JSX.Element {
  const [view, setView] = useState<ReviewerQueueView>('all');
  const result = useDisputeQueue(view, true);

  const columns: DataColumn<StaffQueueRow>[] = [
    {
      key: 'case',
      header: 'Case',
      render: (row) => <b className="font-mono whitespace-nowrap">{row.code}</b>,
    },
    {
      key: 'type',
      header: 'Type',
      render: (row) => (
        <Chip tone="verified" dot={false}>
          {row.status === 'APPEALED' || row.status === 'APPEAL_UNDER_REVIEW' ? 'Appeal' : 'Dispute'}
        </Chip>
      ),
    },
    {
      key: 'what',
      header: 'What',
      render: (row) => <span className="text-[11.5px] text-slate">{categoryLabel(row.category)}</span>,
    },
    { key: 'money', header: 'Money', render: (row) => <b>{naira(row.totalEscrowMinor)}</b> },
    {
      key: 'state',
      header: 'State',
      render: (row) => <Chip tone={statusTone(row.status)}>{statusLabel(row.status)}</Chip>,
    },
    {
      key: 'clock',
      header: 'Clock',
      render: (row) => (
        <span className="font-mono text-[12px] font-semibold">{clockLabel(row.window) ?? '—'}</span>
      ),
    },
    {
      key: 'open',
      header: 'Action',
      render: (row) => (
        <Link href={disputeHref(row.id)} aria-label={`Open ${row.code}`} className={LINK_BUTTON}>
          Open
        </Link>
      ),
    },
  ];

  return (
    <>
      <FilterBar
        label="Show"
        chips={VIEWS.map((chip) => ({ id: chip.id, label: chip.label, active: view === chip.id }))}
        onChipToggle={(id) => setView(id as ReviewerQueueView)}
      />
      <ListStates
        result={result}
        caption="Disputes waiting for a decision"
        noun="the disputes"
        emptyTitle="Nothing waiting here"
        emptyBody="A dispute appears here when its evidence window closes, and an appeal when a party files one."
        failedTitle="We could not load the disputes"
        rows={result.rows}
        columns={columns}
        rowKey={(row) => row.id}
      />
    </>
  );
}

export function DisputeQueue(): React.JSX.Element {
  const { permissions } = useStaffViewer();
  const allowed = permissions.has('dispute.view');
  return (
    <DisputesFrame
      title="Disputes"
      description="Disputes and appeals that need a decision, oldest first, with the money held on each."
      {...(allowed
        ? {
            actions: (
              <Link href={SETTLEMENTS_HREF} className={LINK_BUTTON}>
                Returns &amp; settlements
              </Link>
            ),
          }
        : {})}
    >
      {allowed ? (
        <Queue />
      ) : (
        <EmptyState
          title="Disputes are not part of your role"
          body="Your role does not include this view. If you need it, ask your team lead to review your access."
        />
      )}
    </DisputesFrame>
  );
}
