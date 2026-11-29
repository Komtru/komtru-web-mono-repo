'use client';

// OP-18 Risk case (F-052): evidence first; any restriction needs a reason and, above a limit, a second person.
//
// What the reviewer decides is real. "Record decision" either applies a restriction now (a pause up to the
// single-reviewer limit) or resolves the case; "Request approval" files a restriction that holds nothing until a
// different reviewer approves it. The platform refuses a decision by anyone but the person who took the case.
//
// Where the reference and the platform differ, the platform wins and the deviation is recorded in
// docs/ui-review/T-145/:
//   * "Limit order value" is not offered: M13 has no such restriction, and a button over nothing would be a lie;
//   * "No action — keep watching" reads "No action — clear this case": there is no watching state, and clearing
//     is what lifts what a rule applied;
//   * "Confirm fraud" and "Escalate" are drawn as well, because they are the other two outcomes M13 §4 names;
//   * the evidence is what the platform already holds (identity, trades, disputes, reports, devices). "Stock
//     changes" and "Buyer complaints" have no source, so they are not drawn.
import type { RiskRestriction, RiskReviewDetail, ReviewStatus } from '@komtru/api-client';
import {
  Banner,
  Button,
  CaseLayout,
  Chip,
  DataTable,
  DecisionPanel,
  EmptyState,
  OptionCard,
  Skeleton,
  TextField,
  Timeline,
  type ChipTone,
  type DataColumn,
} from '@komtru/ui-kit';
import { useState } from 'react';
import { dueLabel } from '../identity/format';
import { Panel, TextArea, present } from '../identity/VerificationCase';
import { useStaffViewer } from '../shell/viewer';
import {
  CATEGORY_LABELS,
  RESTRICTION_LABELS,
  dayLabel,
  personLabel,
  statusLabel,
  statusTone,
  untilLabel,
  type Decision,
} from './format';
import { riskCalls, useRiskAction, useRiskReview } from './hooks';
import { Refusal, RiskFrame } from './shared';

const POLICY = {
  policy: 'Fraud & risk',
  section: 'D1',
  note: 'flag and hold, never silently ban; a person decides, and a second approves a freeze',
};
const FOOTNOTE = 'A person decides, always — and the reason is saved to the Trust Trail.';

const TONE: Record<'ok' | 'watch' | 'concern', ChipTone> = {
  ok: 'protected',
  watch: 'awaiting',
  concern: 'risk',
};

const isLive = (status: ReviewStatus): boolean => status === 'OPEN' || status === 'IN_REVIEW';

// ------------------------------------------------------------------ evidence

type Evidence = RiskReviewDetail['evidence'][number];

const EVIDENCE_COLUMNS: DataColumn<Evidence>[] = [
  { key: 'check', header: 'Check', render: (row) => row.check },
  {
    key: 'result',
    header: 'Result',
    render: (row) => <Chip tone={TONE[row.tone]}>{row.result}</Chip>,
  },
  {
    key: 'source',
    header: 'Source',
    render: (row) => <span className="text-[11.5px] text-slate">{row.source}</span>,
  },
];

function RestrictionItem({ item }: { item: RiskRestriction }): React.JSX.Element {
  const [reason, setReason] = useState('');
  const action = useRiskAction(riskCalls.decideRestriction);
  const waiting = item.status === 'PENDING_APPROVAL';
  const run = (verb: 'approve' | 'reject' | 'lift') =>
    action.mutate({ id: item.id, action: verb, reason: reason.trim() });
  return (
    <li className="rounded-[10px] border border-solid border-border-hairline bg-surface-primary p-[12px]">
      <div className="flex flex-wrap items-center gap-[8px]">
        <b className="text-[12.5px]">{RESTRICTION_LABELS[item.type]}</b>
        <Chip tone={waiting ? 'awaiting' : 'protected'}>
          {waiting ? 'Waiting for a second approver' : 'In force'}
        </Chip>
      </div>
      <p className="mt-[4px] text-[11.5px] leading-[1.6] text-trust-gray">{item.reason}</p>
      <p className="text-[11px] text-slate">
        {waiting
          ? item.requestedHours === null
            ? 'Asked for with no end date'
            : `Asked for: ${item.requestedHours} hours from approval`
          : untilLabel(item.expiresAt)}
        {item.sourceType === 'RULE' ? ' · applied by a rule' : ''}
      </p>
      {(item.canDecide || item.canLift) && (
        <div className="mt-[10px]">
          <TextField
            label={`Reason to ${item.canDecide ? 'decide' : 'lift'} (saved to the Trust Trail)`}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
          <div className="mt-[8px] flex flex-wrap gap-[8px]">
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
            {item.canLift && (
              <Button
                type="button"
                variant="secondary"
                className="w-auto!"
                disabled={!present(reason) || action.isPending}
                onClick={() => run('lift')}
              >
                Lift early
              </Button>
            )}
          </div>
          <Refusal error={action.error} />
        </div>
      )}
      {waiting && !item.canDecide && (
        <p className="mt-[8px] text-[11px] text-slate">A different reviewer has to approve this.</p>
      )}
    </li>
  );
}

function Evidence({ data }: { data: RiskReviewDetail }): React.JSX.Element {
  return (
    <div className="flex min-w-0 flex-col gap-[16px]">
      <Timeline
        heading="What we saw"
        events={data.timeline.map((entry, index) => ({
          id: `${entry.kind}-${index}`,
          title: entry.title,
          detail: entry.detail === null ? dayLabel(entry.at) : `${dayLabel(entry.at)} · ${entry.detail}`,
        }))}
        empty={<p className="text-[12px] text-slate">Nothing has been recorded about this person yet.</p>}
      />
      <Panel heading="Evidence">
        <DataTable
          caption="Evidence"
          rows={data.evidence}
          rowKey={(row) => row.check}
          columns={EVIDENCE_COLUMNS}
          empty="Nothing on record."
        />
      </Panel>
      {data.restrictions.length > 0 && (
        <Panel heading="Restrictions on this person">
          <ul className="m-0 grid list-none gap-[10px] p-0">
            {data.restrictions.map((item) => (
              <RestrictionItem key={item.id} item={item} />
            ))}
          </ul>
        </Panel>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ the decision

interface Option {
  value: Decision;
  label: string;
  note: string;
  /** Holds nothing until a second person approves. */
  needsApproval: boolean;
}

function optionsFor(hours: number): Option[] {
  return [
    {
      value: 'PAUSE_TRADES',
      label: `Pause new trades for ${hours} hours`,
      note: 'They cannot send or accept a proposal. Trades already under way carry on.',
      needsApproval: false,
    },
    {
      value: 'HOLD_PAYOUTS',
      label: `Hold payouts for ${hours} hours`,
      note: 'Withdrawals are returned to their balance until the hold ends.',
      needsApproval: false,
    },
    {
      value: 'FREEZE',
      label: 'Freeze the account',
      note: 'Pauses trades and payouts with no end date. It holds nothing until a second reviewer approves it.',
      needsApproval: true,
    },
    {
      value: 'CLEAR',
      label: 'No action — clear this case',
      note: 'Closes the case and lifts anything a rule applied.',
      needsApproval: false,
    },
    {
      value: 'CONFIRM_FRAUD',
      label: 'Confirm fraud',
      note: 'Closes the case and files a freeze for a second reviewer to approve.',
      needsApproval: false,
    },
    {
      value: 'ESCALATE',
      label: 'Escalate',
      note: 'Closes the case here and hands it to a lead or to a dispute.',
      needsApproval: false,
    },
  ];
}

function Decide({ data }: { data: RiskReviewDetail }): React.JSX.Element {
  const [choice, setChoice] = useState<Decision | null>(null);
  const [reason, setReason] = useState('');
  const [done, setDone] = useState<string | null>(null);
  const restrict = useRiskAction(riskCalls.restrict);
  const resolve = useRiskAction(riskCalls.resolve);
  const options = optionsFor(data.singleReviewerMaxHours);
  const picked = options.find((option) => option.value === choice);
  const pending = restrict.isPending || resolve.isPending;
  const ready = picked !== undefined && present(reason) && !pending;

  const submit = (): void => {
    if (picked === undefined) return;
    const text = reason.trim();
    const hours = data.singleReviewerMaxHours;
    const finished = (message: string) => ({ onSuccess: () => setDone(message) });
    switch (picked.value) {
      case 'PAUSE_TRADES':
        return restrict.mutate(
          { id: data.id, type: 'TRADE_HOLD', hours, reason: text },
          finished('New trades are paused.'),
        );
      case 'HOLD_PAYOUTS':
        return restrict.mutate(
          { id: data.id, type: 'PAYOUT_HOLD', hours, reason: text },
          finished('Payouts are on hold.'),
        );
      case 'FREEZE':
        return restrict.mutate(
          { id: data.id, type: 'FULL_FREEZE', hours: null, reason: text },
          finished('Asked for. The freeze takes effect when a second reviewer approves it.'),
        );
      case 'CLEAR':
        return resolve.mutate(
          { id: data.id, outcome: 'CLEARED', reason: text },
          finished('The case is cleared.'),
        );
      case 'CONFIRM_FRAUD':
        return resolve.mutate(
          { id: data.id, outcome: 'CONFIRMED_FRAUD', reason: text },
          finished('Fraud confirmed. The freeze takes effect when a second reviewer approves it.'),
        );
      case 'ESCALATE':
        return resolve.mutate(
          { id: data.id, outcome: 'ESCALATED', reason: text },
          finished('The case is escalated.'),
        );
    }
  };

  return (
    <DecisionPanel
      heading="Your action"
      policy={POLICY}
      footnote={FOOTNOTE}
      {...(data.advisory === null
        ? {}
        : { advisory: [data.advisory.suggestion, ...data.advisory.rationale] })}
      actions={
        <>
          {options.map((option) => (
            <OptionCard
              key={option.value}
              name={`decision-${data.id}`}
              value={option.value}
              checked={choice === option.value}
              onChange={() => {
                setChoice(option.value);
                setDone(null);
              }}
            >
              {option.label}
            </OptionCard>
          ))}
          {picked !== undefined && <p className="text-[12px] text-slate">{picked.note}</p>}
          <Banner tone="info">
            A freeze, or anything longer than {data.singleReviewerMaxHours} hours, needs a second approver.
          </Banner>
          <TextArea label="Reason (saved to the Trust Trail)" value={reason} onChange={setReason} />
          <div className="mt-[12px] flex flex-wrap gap-[10px]">
            <Button
              type="button"
              className="w-auto!"
              disabled={!ready || picked.needsApproval}
              onClick={submit}
            >
              {pending && picked?.needsApproval !== true ? 'Recording…' : 'Record decision'}
            </Button>
            <Button
              type="button"
              variant="secondary"
              className="w-auto!"
              disabled={!ready || !picked.needsApproval}
              onClick={submit}
            >
              {pending && picked?.needsApproval === true ? 'Asking…' : 'Request approval'}
            </Button>
          </div>
          {done !== null && <Banner tone="success">{done}</Banner>}
          <Refusal error={restrict.error ?? resolve.error} />
        </>
      }
    />
  );
}

function Take({ data }: { data: RiskReviewDetail }): React.JSX.Element {
  const action = useRiskAction(riskCalls.take);
  return (
    <Panel heading="Your action">
      <p className="mb-[12px] text-[12.5px] text-slate">
        Take this case to decide it. Only the person who takes it can restrict, clear or escalate.
      </p>
      <Button
        type="button"
        className="w-auto!"
        disabled={action.isPending}
        onClick={() => action.mutate(data.id)}
      >
        {action.isPending ? 'Taking…' : 'Take this case'}
      </Button>
      <Refusal error={action.error} />
    </Panel>
  );
}

function DecisionColumn({ data }: { data: RiskReviewDetail }): React.JSX.Element {
  const { permissions } = useStaffViewer();
  const canResolve = permissions.has('risk.resolve');
  if (!isLive(data.status)) {
    return (
      <Panel heading="How it ended">
        <p className="mb-[8px]">
          <Chip tone={statusTone(data.status)}>{statusLabel(data.status)}</Chip>
        </p>
        <p className="text-[12px] leading-[1.6] text-trust-gray">
          {data.resolutionNotes ?? 'No note was left.'}
        </p>
      </Panel>
    );
  }
  if (!canResolve) {
    return (
      <Panel heading="Your action">
        <p className="text-[12.5px] text-slate">Deciding fraud reviews is not part of your role.</p>
      </Panel>
    );
  }
  if (data.viewer.canTake) return <Take data={data} />;
  if (data.viewer.canDecide) return <Decide data={data} />;
  return (
    <Panel heading="Your action">
      <p className="text-[12.5px] text-slate">
        {data.ownerUserId === null
          ? 'Nobody can take this case from this account.'
          : 'This case was taken by another reviewer.'}
      </p>
    </Panel>
  );
}

function Header({ data }: { data: RiskReviewDetail }): React.JSX.Element {
  const clock = data.slaDueAt !== null && isLive(data.status) ? dueLabel(data.slaDueAt) : null;
  return (
    <div className="flex flex-wrap items-center gap-[24px]">
      <Chip tone={statusTone(data.status)}>{statusLabel(data.status)}</Chip>
      {clock !== null && (
        <span className="text-[11px] text-slate">
          Clock{' '}
          <span
            className={
              clock.overdue
                ? 'font-mono text-[12px] font-semibold text-risk-on-soft'
                : 'font-mono text-[12px] font-semibold text-warning-on-soft'
            }
          >
            {clock.label}
          </span>
        </span>
      )}
      <span className="text-[11px] text-slate">
        Owner{' '}
        <b className="text-[13px] text-midnight-text">
          {data.ownerUserId === null ? 'Nobody yet' : data.viewer.isOwner ? 'You' : 'Another reviewer'}
        </b>
      </span>
    </div>
  );
}

function CaseBody({ data }: { data: RiskReviewDetail }): React.JSX.Element {
  return (
    <CaseLayout
      caseId={`${data.code} · ${CATEGORY_LABELS[data.category]}`}
      subject={data.title}
      parties={`${personLabel(data.subject)} · ${data.subject.publicId}`}
      status={<Header data={data} />}
      evidence={<Evidence data={data} />}
      decision={<DecisionColumn data={data} />}
    />
  );
}

export function RiskCase({ caseId }: { caseId: string }): React.JSX.Element {
  const { permissions, loading: viewerLoading } = useStaffViewer();
  const allowed = permissions.has('risk.view');
  const query = useRiskReview(caseId, allowed);
  const data = query.data;

  return (
    <RiskFrame
      back
      title={data ? `Risk case · ${personLabel(data.subject)}` : 'Risk case'}
      {...(data ? { description: data.openedReason } : {})}
    >
      {!allowed && !viewerLoading ? (
        <EmptyState
          title="Fraud and risk are not part of your role"
          body="Your role does not include this view. If you need it, ask your team lead to review your access."
        />
      ) : query.isPending ? (
        <div role="status" aria-label="Loading the case" className="grid gap-[8px]">
          <Skeleton width="full" />
          <Skeleton width="full" />
        </div>
      ) : query.isError || data === undefined ? (
        <EmptyState
          tone="error"
          title="We could not load this case"
          body="It may not exist, or the platform did not answer. Go back to the signals and open it again."
        />
      ) : (
        <CaseBody data={data} />
      )}
    </RiskFrame>
  );
}
