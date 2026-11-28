'use client';

// OP-21, Returns & settlements (F-035): every decided case and what its money did, so nothing stalls
// after a decision. Returns and replacements (F-033, F-034) do not exist yet, so every row is a
// settlement: the escrow settled by the decision, and the buyer's refund on its way, landed or stuck.
// The reference's "Avg time to refund" tile needs a statistic nobody computes yet, so it is not drawn.
import type { SettlementRow } from '@komtru/api-client';
import { Chip, EmptyState, KpiCard, type DataColumn } from '@komtru/ui-kit';
import Link from 'next/link';
import { ListStates } from '../identity/PeopleQueue';
import { useStaffViewer } from '../shell/viewer';
import { clockLabel, disputeHref, moneyLabel, naira, needsAPerson, outcomeLabel } from './format';
import { useSettlementSummary, useSettlements } from './hooks';
import { DisputesFrame, LINK_BUTTON } from './shared';

const count = (value: number | undefined): string => (value === undefined ? '–' : String(value));

function Summary(): React.JSX.Element {
  const summary = useSettlementSummary(true).data;
  return (
    <div className="mb-[16px] grid grid-cols-1 gap-[12px] sm:grid-cols-3">
      <KpiCard
        label="In progress"
        value={count(summary?.inProgress)}
        trend={{ text: 'Decided, appeal window or appeal still open' }}
      />
      <KpiCard
        label="Needs you"
        value={count(summary?.needsYou)}
        trend={{ text: 'Refund failed or waiting for a person', tone: 'flag' }}
      />
      <KpiCard
        label="Settled by agreement"
        value={count(summary?.agreedThisMonth)}
        trend={{ text: 'This month', tone: 'up' }}
      />
    </div>
  );
}

function List(): React.JSX.Element {
  const result = useSettlements(true);
  const columns: DataColumn<SettlementRow>[] = [
    {
      key: 'case',
      header: 'Case',
      render: (row) => (
        <>
          <b className="font-mono whitespace-nowrap">{row.code}</b>
          {row.tradeCode && <div className="font-mono text-[11px] text-slate">{row.tradeCode}</div>}
        </>
      ),
    },
    {
      key: 'kind',
      header: 'Kind',
      render: (row) => (
        <Chip tone="verified" dot={false}>
          {row.decision ? outcomeLabel(row.decision.outcome) : 'Settlement'}
        </Chip>
      ),
    },
    {
      key: 'state',
      header: 'State',
      render: (row) => {
        const state = moneyLabel(row.money);
        return <Chip tone={state.tone}>{state.label}</Chip>;
      },
    },
    {
      key: 'money',
      header: 'Back to the buyer',
      render: (row) => <b>{row.decision ? naira(row.decision.amountToBuyerMinor) : '—'}</b>,
    },
    {
      key: 'next',
      header: 'Next deadline',
      render: (row) => (
        <span className="font-mono text-[12px] font-semibold">
          {row.window.kind === 'APPEAL' ? `Appeal ${clockLabel(row.window) ?? ''}` : '—'}
        </span>
      ),
    },
    {
      key: 'needs',
      header: 'Needs',
      render: (row) =>
        needsAPerson(row.money) || row.status === 'APPEALED' ? (
          <Link href={disputeHref(row.id)} aria-label={`Open ${row.code}`} className={LINK_BUTTON}>
            Open
          </Link>
        ) : (
          <span className="text-slate">—</span>
        ),
    },
  ];

  return (
    <ListStates
      result={result}
      caption="Decided disputes and their money"
      noun="the settlements"
      emptyTitle="Nothing decided yet"
      emptyBody="A case appears here as soon as it is decided, with what happened to the money held for it."
      failedTitle="We could not load the settlements"
      rows={result.rows}
      columns={columns}
      rowKey={(row) => row.id}
    />
  );
}

export function Settlements(): React.JSX.Element {
  const { permissions } = useStaffViewer();
  const allowed = permissions.has('dispute.view');
  return (
    <DisputesFrame
      back
      title="Returns & settlements"
      description="What is in progress after a decision, and what has stalled."
    >
      {allowed ? (
        <>
          <Summary />
          <List />
        </>
      ) : (
        <EmptyState
          title="Disputes are not part of your role"
          body="Your role does not include this view. If you need it, ask your team lead to review your access."
        />
      )}
    </DisputesFrame>
  );
}
