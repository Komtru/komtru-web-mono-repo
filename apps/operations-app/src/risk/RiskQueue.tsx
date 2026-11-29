'use client';

// OP-17 Risk signals (F-052): the fraud review queue. Patterns Komtru noticed, ranked by the clock that runs out
// first and then by how loud the person is, each with the reason it matters and what it touches.
//
// Where the reference and the platform differ, the platform wins and the deviation is recorded in
// docs/ui-review/T-145/:
//   * "What it touches" says how many signals and restrictions there are, not "₦2.4M affected": no signal carries
//     an amount, and the console does not add one up from somewhere else;
//   * the tab counts are the platform's own, so a person on page two still sees the right numbers.
import type { ReviewItem, ReviewView, RiskCategory } from '@komtru/api-client';
import { Button, Chip, EmptyState, FilterBar, Select, TextField, type DataColumn } from '@komtru/ui-kit';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ListStates } from '../identity/PeopleQueue';
import { dueLabel } from '../identity/format';
import { Panel, TextArea, present } from '../identity/VerificationCase';
import { useStaffViewer } from '../shell/viewer';
import { CATEGORY_LABELS, personLabel, riskHref, statusLabel, statusTone, touchesLabel } from './format';
import { riskCalls, useRiskAction, useRiskQueue } from './hooks';
import { LINK_BUTTON, Refusal, RiskFrame } from './shared';

const TABS: readonly {
  id: ReviewView;
  label: string;
  count?: 'open' | 'identity' | 'payments' | 'behaviour';
}[] = [
  { id: 'open', label: 'Open', count: 'open' },
  { id: 'identity', label: 'Identity', count: 'identity' },
  { id: 'payments', label: 'Payments', count: 'payments' },
  { id: 'behaviour', label: 'Behaviour', count: 'behaviour' },
  { id: 'resolved', label: 'Resolved' },
];

function OpenReview({ onDone }: { onDone: () => void }): React.JSX.Element {
  const router = useRouter();
  const [subject, setSubject] = useState('');
  const [category, setCategory] = useState<RiskCategory>('BEHAVIOUR');
  const [reason, setReason] = useState('');
  const action = useRiskAction(riskCalls.open);
  return (
    <Panel heading="Open a review on a person">
      <TextField
        label="Their reference"
        value={subject}
        placeholder="KMT-U-7F3K9Q"
        helper="The reference on their account, or their account id."
        onChange={(event) => setSubject(event.target.value)}
      />
      <Select
        label="What kind of pattern"
        value={category}
        onChange={(event) => setCategory(event.target.value as RiskCategory)}
        options={(Object.keys(CATEGORY_LABELS) as RiskCategory[]).map((value) => ({
          value,
          label: CATEGORY_LABELS[value],
        }))}
      />
      <TextArea label="Why (saved to the Trust Trail)" value={reason} onChange={setReason} />
      <div className="mt-[12px] flex gap-[10px]">
        <Button
          type="button"
          className="w-auto!"
          disabled={!present(subject) || !present(reason) || action.isPending}
          onClick={() =>
            action.mutate(
              { subject: subject.trim(), category, reason: reason.trim() },
              { onSuccess: (opened) => router.push(riskHref(opened.id)) },
            )
          }
        >
          {action.isPending ? 'Opening…' : 'Open review'}
        </Button>
        <Button type="button" variant="secondary" className="w-auto!" onClick={onDone}>
          Cancel
        </Button>
      </div>
      <Refusal error={action.error} />
    </Panel>
  );
}

function Queue(): React.JSX.Element {
  const [view, setView] = useState<ReviewView>('open');
  const result = useRiskQueue(view, true);
  const now = new Date();

  const columns: DataColumn<ReviewItem>[] = [
    {
      key: 'signal',
      header: 'Signal',
      render: (row) => (
        <>
          <b>{row.title}</b>
          <div className="font-mono text-[11px] text-slate">
            {row.code} · {CATEGORY_LABELS[row.category]}
          </div>
        </>
      ),
    },
    { key: 'who', header: 'Who', render: (row) => personLabel(row.subject) },
    {
      key: 'touches',
      header: 'What it touches',
      render: (row) => <span className="text-[12px]">{touchesLabel(row)}</span>,
    },
    {
      key: 'clock',
      header: 'Clock',
      render: (row) => {
        if (row.resolvedAt !== null || row.slaDueAt === null) {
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
      key: 'status',
      header: 'Status',
      render: (row) => <Chip tone={statusTone(row.status)}>{statusLabel(row.status)}</Chip>,
    },
    {
      key: 'open',
      header: 'Action',
      render: (row) => (
        <Link href={riskHref(row.id)} aria-label={`Open ${row.code}`} className={LINK_BUTTON}>
          Open
        </Link>
      ),
    },
  ];

  return (
    <>
      <FilterBar
        label="Show"
        chips={TABS.map((tab) => ({
          id: tab.id,
          label:
            tab.count !== undefined && result.counts !== undefined
              ? `${tab.label} (${result.counts[tab.count]})`
              : tab.label,
          active: view === tab.id,
        }))}
        onChipToggle={(id) => setView(id as ReviewView)}
      />
      <ListStates
        result={result}
        caption="Unusual patterns, ranked by how much they put at risk"
        noun="the risk signals"
        emptyTitle={view === 'resolved' ? 'Nothing resolved yet' : 'No patterns waiting'}
        emptyBody={
          view === 'resolved'
            ? 'Reviews that were cleared, confirmed or escalated appear here.'
            : 'A pattern appears here when a rule fires or someone opens a review by hand.'
        }
        failedTitle="We could not load the risk signals"
        rows={result.rows}
        columns={columns}
        rowKey={(row) => row.id}
      />
    </>
  );
}

export function RiskQueue(): React.JSX.Element {
  const { permissions } = useStaffViewer();
  const allowed = permissions.has('risk.view');
  const [opening, setOpening] = useState(false);
  return (
    <RiskFrame
      view="signals"
      title="Risk signals"
      description="Unusual patterns, ranked by how much they put at risk."
      {...(allowed && permissions.has('risk.resolve') && !opening
        ? {
            actions: (
              <Button type="button" variant="secondary" className="w-auto!" onClick={() => setOpening(true)}>
                Open a review
              </Button>
            ),
          }
        : {})}
    >
      {allowed ? (
        <>
          {opening && <OpenReview onDone={() => setOpening(false)} />}
          <Queue />
        </>
      ) : (
        <EmptyState
          title="Fraud and risk are not part of your role"
          body="Your role does not include this view. If you need it, ask your team lead to review your access."
        />
      )}
    </RiskFrame>
  );
}
