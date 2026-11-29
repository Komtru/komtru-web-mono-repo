'use client';

// OP-45 Watchlists & blocklists (F-052): devices, numbers, accounts and hubs that deserve a closer look or a stop,
// each with a reason and an end date.
//
// Where the reference and the platform differ, the platform wins and the deviation is recorded in
// docs/ui-review/T-145/:
//   * the "Hits (30d)" of a phone number or a hub reads "Not counted": no event carries either yet, and a 0 would
//     say nobody matched;
//   * "Expires" is a number of days from now, set when the entry is added, not a free date;
//   * an entry waiting for a second approver is drawn in the list, with the buttons for whoever may decide it.
import type { WatchlistEffect, WatchlistItem, WatchlistKind } from '@komtru/api-client';
import {
  Banner,
  Button,
  Chip,
  EmptyState,
  FilterBar,
  Select,
  TextField,
  type DataColumn,
} from '@komtru/ui-kit';
import { useState } from 'react';
import { ListStates } from '../identity/PeopleQueue';
import { Panel, TextArea, present } from '../identity/VerificationCase';
import { useStaffViewer } from '../shell/viewer';
import { EFFECT_LABELS, KIND_LABELS, KIND_NOUN, effectTone, endsIn } from './format';
import { riskCalls, useRiskAction, useWatchlist } from './hooks';
import { Refusal, RiskFrame } from './shared';

const KINDS: readonly WatchlistKind[] = ['DEVICE', 'PHONE', 'ACCOUNT', 'HUB'];
const DAYS = [
  { value: '14', label: '14 days' },
  { value: '30', label: '30 days' },
  { value: '90', label: '90 days' },
  { value: '180', label: '180 days' },
  { value: '365', label: '1 year' },
];

function AddEntry({ kind, onAdded }: { kind: WatchlistKind; onAdded: (kind: WatchlistKind) => void }) {
  const [what, setWhat] = useState<WatchlistKind>(kind);
  const [value, setValue] = useState('');
  const [effect, setEffect] = useState<WatchlistEffect>('REVIEW');
  const [reason, setReason] = useState('');
  const [days, setDays] = useState('30');
  const [done, setDone] = useState<string | null>(null);
  const action = useRiskAction(riskCalls.addEntry);
  const ready = present(value) && present(reason) && !action.isPending;

  return (
    <Panel heading="Add an entry">
      <Select
        label="What"
        value={what}
        onChange={(event) => setWhat(event.target.value as WatchlistKind)}
        options={KINDS.map((id) => ({ value: id, label: KIND_LABELS[id] }))}
      />
      <TextField
        label="Value"
        value={value}
        helper={`The ${KIND_NOUN[what]}. Only the last four characters are shown afterwards.`}
        onChange={(event) => setValue(event.target.value)}
      />
      <Select
        label="Effect"
        value={effect}
        onChange={(event) => setEffect(event.target.value as WatchlistEffect)}
        options={[
          { value: 'REVIEW', label: 'Review: a match goes to the fraud queue' },
          { value: 'BLOCK', label: 'Block: a match freezes the account' },
        ]}
      />
      <TextArea label="Why (required)" value={reason} onChange={setReason} />
      <Select label="Expires" value={days} onChange={(event) => setDays(event.target.value)} options={DAYS} />
      <Banner tone="info" className="mt-[10px]">
        Blocking needs a second approver. Every entry has a reason and an end date.
      </Banner>
      <div className="mt-[12px] flex gap-[10px]">
        <Button
          type="button"
          className="w-auto!"
          disabled={!ready}
          onClick={() =>
            action.mutate(
              { kind: what, value: value.trim(), effect, reason: reason.trim(), expiresInDays: Number(days) },
              {
                onSuccess: (entry) => {
                  setDone(
                    entry.awaitingApproval
                      ? 'Added. The block takes effect when a second reviewer approves it.'
                      : 'Added to the list.',
                  );
                  setValue('');
                  setReason('');
                  onAdded(what);
                },
              },
            )
          }
        >
          {action.isPending ? 'Adding…' : 'Add entry'}
        </Button>
        <Button
          type="button"
          variant="secondary"
          className="w-auto!"
          onClick={() => {
            setValue('');
            setReason('');
            setDone(null);
          }}
        >
          Cancel
        </Button>
      </div>
      {done !== null && (
        <Banner tone="success" className="mt-[10px]">
          {done}
        </Banner>
      )}
      <Refusal error={action.error} />
    </Panel>
  );
}

function EntryActions({ item }: { item: WatchlistItem }): React.JSX.Element {
  const { permissions } = useStaffViewer();
  const [reason, setReason] = useState('');
  const action = useRiskAction(riskCalls.decideEntry);
  if (!permissions.has('risk.resolve')) return <span className="text-[11px] text-slate">—</span>;
  const run = (verb: 'approve' | 'reject' | 'remove') =>
    action.mutate({ id: item.id, action: verb, reason: reason.trim() });
  return (
    <div className="grid min-w-[150px] gap-[6px]">
      <TextField
        label={`Reason for ${item.display}`}
        value={reason}
        onChange={(event) => setReason(event.target.value)}
      />
      <div className="flex flex-wrap gap-[6px]">
        {item.canDecide && (
          <>
            <Button
              type="button"
              className="w-auto!"
              disabled={!present(reason) || action.isPending}
              onClick={() => run('approve')}
            >
              Approve
            </Button>
            <Button
              type="button"
              variant="secondary"
              className="w-auto!"
              disabled={!present(reason) || action.isPending}
              onClick={() => run('reject')}
            >
              Refuse
            </Button>
          </>
        )}
        <Button
          type="button"
          variant="secondary"
          className="w-auto!"
          disabled={!present(reason) || action.isPending}
          onClick={() => run('remove')}
        >
          Remove
        </Button>
      </div>
      <Refusal error={action.error} />
    </div>
  );
}

function Lists(): React.JSX.Element {
  const [kind, setKind] = useState<WatchlistKind>('DEVICE');
  const result = useWatchlist(kind, true);
  const { permissions } = useStaffViewer();
  const now = new Date();

  const columns: DataColumn<WatchlistItem>[] = [
    {
      key: 'entry',
      header: 'Entry',
      render: (row) => <span className="font-mono text-[12px] font-semibold">{row.display}</span>,
    },
    {
      key: 'why',
      header: 'Why it’s here',
      render: (row) => (
        <>
          <span className="text-[12px]">{row.reason}</span>
          {row.status === 'PENDING_APPROVAL' && (
            <div className="mt-[4px]">
              <Chip tone="awaiting" dot={false}>
                Waiting for a second approver
              </Chip>
            </div>
          )}
        </>
      ),
    },
    {
      key: 'effect',
      header: 'Effect',
      render: (row) => <Chip tone={effectTone(row.effect)}>{EFFECT_LABELS[row.effect]}</Chip>,
    },
    {
      key: 'expires',
      header: 'Expires',
      render: (row) => <span className="text-[12px]">{endsIn(row.expiresAt, now)}</span>,
    },
    {
      key: 'hits',
      header: 'Hits (30d)',
      render: (row) =>
        row.hits30d === null ? (
          <span className="text-[11px] text-slate">Not counted</span>
        ) : (
          <b className="font-mono text-[12px]">{row.hits30d}</b>
        ),
    },
    ...(permissions.has('risk.resolve')
      ? [{ key: 'act', header: 'Action', render: (row: WatchlistItem) => <EntryActions item={row} /> }]
      : []),
  ];

  return (
    <div className="grid grid-cols-1 items-start gap-[16px] lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
      <div className="min-w-0">
        <FilterBar
          label="Kind of entry"
          chips={KINDS.map((id) => ({
            id,
            label: `${KIND_LABELS[id]}${result.counts === undefined ? '' : ` (${result.counts[id]})`}`,
            active: kind === id,
          }))}
          onChipToggle={(id) => setKind(id as WatchlistKind)}
        />
        <ListStates
          result={result}
          caption={`${KIND_LABELS[kind]} on a watchlist or blocklist`}
          noun="the entries"
          emptyTitle="Nothing on this list"
          emptyBody="Entries appear here when someone adds one. Each one ends on its own."
          failedTitle="We could not load the entries"
          rows={result.rows}
          columns={columns}
          rowKey={(row) => row.id}
        />
      </div>
      {permissions.has('risk.resolve') && <AddEntry kind={kind} onAdded={setKind} />}
    </div>
  );
}

export function Watchlists(): React.JSX.Element {
  const { permissions } = useStaffViewer();
  const allowed = permissions.has('risk.view');
  return (
    <RiskFrame
      view="watchlists"
      title="Watchlists & blocklists"
      description="Entries are reasoned and expire, so nothing stays on a list by accident."
    >
      {allowed ? (
        <Lists />
      ) : (
        <EmptyState
          title="Fraud and risk are not part of your role"
          body="Your role does not include this view. If you need it, ask your team lead to review your access."
        />
      )}
    </RiskFrame>
  );
}
