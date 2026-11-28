'use client';

// OP-20 (dispute case) and OP-22 (appeal review), F-035. One route, `/disputes/[id]`, draws whichever
// the case is in: an original case until it is decided, the appeal layout once a party appeals.
//
// The decision is real: "Record decision" settles the escrow, queues the buyer's refund and moves the
// trade, in the one request (see the disputes module's `settleDecision`). If the platform refuses the
// money, the decision is not recorded either, and the panel says why.
//
// Where the reference and the platform differ, the platform wins and the deviation is recorded in
// docs/ui-review/T-143/:
//   * no "Komtru suggests" advisory: nothing produces one for disputes, so none is drawn;
//   * "Replacement item" and "Return + full refund" are not offered: they are not M3 outcomes (Q10
//     keeps them as agreed notes) and replacement belongs to F-034;
//   * "Overturn it" and "Change the outcome" are drawn but refused: money moves at decision time and no
//     rule says how an overturn takes it back (an owner question);
//   * evidence files are counted, not shown: the console has no signed read for dispute files yet.
import { ProblemError, type StaffDispute } from '@komtru/api-client';
import {
  Banner,
  Button,
  CaseLayout,
  Chip,
  DecisionPanel,
  EmptyState,
  OptionCard,
  Skeleton,
  TermList,
  TermRow,
  TextField,
  Timeline,
} from '@komtru/ui-kit';
import { useState } from 'react';
import { Panel, TextArea, present } from '../identity/VerificationCase';
import { useStaffViewer } from '../shell/viewer';
import {
  CHOICES,
  actionLabel,
  categoryLabel,
  clockLabel,
  dayLabel,
  moneyLabel,
  naira,
  outcomeLabel,
  partyName,
  splitFor,
  statusLabel,
  statusTone,
  windowName,
  type Choice,
} from './format';
import { disputeCalls, useDisputeAction, useStaffDispute } from './hooks';
import { DisputesFrame } from './shared';

type Role = 'BUYER' | 'SELLER';

const DECISION_POLICY = {
  policy: 'Disputes',
  section: 'D4',
  note: 'four outcomes, and the amounts always add up to the money held',
};
const APPEAL_POLICY = {
  policy: 'Disputes',
  section: 'D5',
  note: 'one appeal, decided by someone who was not part of the first decision',
};
const FOOTNOTE = 'A person decides, always — and the reason is saved to the case record.';

const isAppealStage = (data: StaffDispute): boolean =>
  data.status === 'APPEALED' || data.status === 'APPEAL_UNDER_REVIEW' || data.appeal !== null;

/** The platform's own words on a refusal; a 409 here is about the money, not a stale page. */
function Refusal({ error }: { error: unknown }): React.JSX.Element | null {
  if (error === null || error === undefined) return null;
  const text =
    error instanceof ProblemError
      ? [error.problem.title, (error.problem as { detail?: string }).detail].filter(Boolean).join('. ')
      : 'The decision did not go through. Nothing was recorded; try again.';
  return (
    <Banner tone="risk" className="mt-[10px]">
      {text}
    </Banner>
  );
}

// ------------------------------------------------------------------ evidence

function PartyEvidence({ data, role }: { data: StaffDispute; role: Role }): React.JSX.Element {
  const party = role === 'BUYER' ? data.buyer : data.seller;
  const mine = data.evidence.filter((entry) => entry.submittedByUserId === party.userId);
  const statements = [
    ...(data.openedByUserId === party.userId ? [data.openedReason] : []),
    ...mine.flatMap((entry) => (entry.note ? [entry.note] : [])),
  ];
  const files = mine.filter((entry) => entry.fileRefId !== null).length;
  return (
    <Panel heading={role === 'BUYER' ? 'Buyer’s evidence' : 'Seller’s response'}>
      <p className="mb-[8px] text-[12px] font-semibold">
        {partyName(party, role === 'BUYER' ? 'Buyer' : 'Seller')}
      </p>
      {statements.length === 0 && files === 0 ? (
        <p className="text-[11.5px] leading-[1.6] text-trust-gray">Nothing submitted.</p>
      ) : (
        <>
          {statements.map((text, index) => (
            <p key={index} className="mb-[6px] text-[11.5px] leading-[1.6] text-trust-gray">
              {text}
            </p>
          ))}
          {files > 0 && (
            <p className="text-[11px] text-slate">
              {files === 1 ? '1 file attached' : `${files} files attached`}
            </p>
          )}
        </>
      )}
    </Panel>
  );
}

function WhereItStands({ data }: { data: StaffDispute }): React.JSX.Element {
  return (
    <Timeline
      heading="Where it stands"
      events={data.timeline.map((change) => ({
        id: String(change.id),
        title: actionLabel(change.action),
        detail: dayLabel(change.occurredAt),
      }))}
      empty={<p className="text-[12px] text-slate">Nothing has happened on this case yet.</p>}
    />
  );
}

function CaseEvidence({ data }: { data: StaffDispute }): React.JSX.Element {
  return (
    <div className="flex min-w-0 flex-col gap-[16px]">
      <div className="grid grid-cols-1 gap-[16px] md:grid-cols-2">
        <PartyEvidence data={data} role="BUYER" />
        <PartyEvidence data={data} role="SELLER" />
      </div>
      {data.evidenceTruncated && (
        <Banner tone="info">This case has more evidence than the console shows at once.</Banner>
      )}
      <WhereItStands data={data} />
    </div>
  );
}

function OriginalDecision({ data }: { data: StaffDispute }): React.JSX.Element {
  const original = data.decisions.find((decision) => decision.decisionType !== 'APPEAL');
  if (!original) return <Panel heading="The original decision">No decision on record.</Panel>;
  return (
    <Panel heading="The original decision">
      <TermList aria-label="The original decision">
        <TermRow label="Outcome">{outcomeLabel(original.outcome)}</TermRow>
        <TermRow label="To the buyer">{naira(original.amountToBuyerMinor)}</TermRow>
        <TermRow label="To the seller">{naira(original.amountToSellerMinor)}</TermRow>
        <TermRow label="Decided by">
          {original.decisionType === 'MEDIATED' ? 'Agreed by the parties' : 'A dispute reviewer'}
        </TermRow>
        <TermRow label="Decided">{dayLabel(original.decidedAt)}</TermRow>
      </TermList>
      <p className="mt-[6px] text-[11.5px] leading-[1.6] text-trust-gray">Reason: {original.rationale}</p>
    </Panel>
  );
}

function AppealEvidence({ data }: { data: StaffDispute }): React.JSX.Element {
  const appeal = data.appeal;
  const appellant = appeal?.filedByRole === 'SELLER' ? data.seller : data.buyer;
  const late = appeal ? data.evidence.filter((entry) => entry.submittedAt > appeal.filedAt) : [];
  return (
    <div className="flex min-w-0 flex-col gap-[16px]">
      <OriginalDecision data={data} />
      <Panel heading="What the appellant says">
        {appeal === null ? (
          <p className="text-[12px] text-slate">No appeal has been filed.</p>
        ) : (
          <>
            <p className="mb-[8px] text-[12px] font-semibold">
              {partyName(appellant, appeal.filedByRole === 'SELLER' ? 'Seller' : 'Buyer')} ·{' '}
              {appeal.filedByRole === 'SELLER' ? 'the seller' : 'the buyer'}, {dayLabel(appeal.filedAt)}
            </p>
            <p className="mb-[16px] rounded-[10px] border border-solid border-border-hairline bg-surface-primary p-[12px] text-[12.5px] leading-[1.6] text-midnight-text">
              “{appeal.reason ?? 'No reason given.'}”
            </p>
            <p className="text-[11.5px] leading-[1.6] text-trust-gray">
              {late.length === 0
                ? 'No new evidence since the appeal.'
                : `${late.length} new piece${late.length === 1 ? '' : 's'} of evidence since the appeal.`}
            </p>
          </>
        )}
      </Panel>
    </div>
  );
}

// ------------------------------------------------------------------ the decision

function DecideOriginal({ data }: { data: StaffDispute }): React.JSX.Element {
  const [choice, setChoice] = useState<Choice | null>(null);
  const [buyerNaira, setBuyerNaira] = useState('');
  const [reason, setReason] = useState('');
  const action = useDisputeAction(disputeCalls.decide);
  const split = choice === null ? null : splitFor(choice, data.totalEscrowMinor, buyerNaira);
  const ready = split?.ok === true && present(reason) && !action.isPending;

  return (
    <DecisionPanel
      heading="Your decision"
      policy={DECISION_POLICY}
      footnote={FOOTNOTE}
      actions={
        <>
          {CHOICES.map((option) => (
            <OptionCard
              key={option.value}
              name={`outcome-${data.id}`}
              value={option.value}
              checked={choice === option.value}
              onChange={() => setChoice(option.value)}
            >
              {option.label}
            </OptionCard>
          ))}
          {choice !== null && (
            <p className="text-[12px] text-slate">
              {CHOICES.find((option) => option.value === choice)?.note}
            </p>
          )}
          {choice === 'REFUND_BUYER_PARTIAL' && (
            <TextField
              label="Back to the buyer (₦)"
              inputMode="decimal"
              value={buyerNaira}
              onChange={(event) => setBuyerNaira(event.target.value)}
              helper={
                split?.ok
                  ? `The seller’s share is ${naira(split.toSellerMinor.toString())}, before the trade’s commission.`
                  : split?.message
              }
              {...(split !== null && !split.ok && buyerNaira !== ''
                ? { invalid: true, helperTone: 'error' as const }
                : {})}
            />
          )}
          <TextArea label="Reason (saved to the case record)" value={reason} onChange={setReason} />
          <Button
            type="button"
            className="w-auto!"
            disabled={!ready}
            onClick={() => {
              if (split?.ok !== true) return;
              action.mutate({
                id: data.id,
                outcome: split.outcome,
                toBuyerMinor: split.toBuyerMinor,
                toSellerMinor: split.toSellerMinor,
                rationale: reason.trim(),
              });
            }}
          >
            {action.isPending ? 'Recording…' : 'Record decision'}
          </Button>
          <Refusal error={action.error} />
        </>
      }
    />
  );
}

function DecideAppeal({ data }: { data: StaffDispute }): React.JSX.Element {
  const [reason, setReason] = useState('');
  const [picked, setPicked] = useState<'UPHOLD' | 'OVERTURN' | null>(null);
  const action = useDisputeAction(disputeCalls.uphold);
  return (
    <DecisionPanel
      heading="Your decision"
      policy={APPEAL_POLICY}
      footnote={FOOTNOTE}
      actions={
        <>
          <OptionCard
            name={`appeal-${data.id}`}
            value="UPHOLD"
            checked={picked === 'UPHOLD'}
            onChange={() => setPicked('UPHOLD')}
          >
            Uphold the original decision
          </OptionCard>
          <OptionCard
            name={`appeal-${data.id}`}
            value="OVERTURN"
            checked={false}
            disabled
            onChange={() => setPicked('OVERTURN')}
            description="Not available yet: the original decision’s money has already moved, and reversing it is not supported."
          >
            Overturn it
          </OptionCard>
          <TextArea label="Reason (saved to the case record)" value={reason} onChange={setReason} />
          <Button
            type="button"
            className="w-auto!"
            disabled={picked !== 'UPHOLD' || !present(reason) || action.isPending}
            onClick={() => action.mutate({ id: data.id, rationale: reason.trim() })}
          >
            {action.isPending ? 'Recording…' : 'Record decision'}
          </Button>
          <Banner tone="info">This is the final review. There is no second appeal.</Banner>
          <Refusal error={action.error} />
        </>
      }
    />
  );
}

function TakeAppeal({ data, me }: { data: StaffDispute; me: string }): React.JSX.Element {
  const action = useDisputeAction(disputeCalls.takeAppeal);
  return (
    <Panel heading="Your decision">
      <p className="mb-[12px] text-[12.5px] text-slate">
        Take the appeal to review it. You cannot take it if you decided the case the first time.
      </p>
      <Button
        type="button"
        className="w-auto!"
        disabled={action.isPending}
        onClick={() => action.mutate({ id: data.id, reviewerId: me })}
      >
        Take the appeal
      </Button>
      <Refusal error={action.error} />
    </Panel>
  );
}

/** What the money did, once it moved; before that, what will happen when it does. */
function MoneyPanel({ data }: { data: StaffDispute }): React.JSX.Element {
  const decided = data.decisions.length > 0;
  if (!decided) {
    return (
      <Panel heading="After you decide">
        <ol className="m-0 grid list-none gap-[10px] p-0 text-[12.5px]">
          <li>
            <b>The money held is settled at once</b>
            <span className="block text-[11.5px] text-slate">
              The seller’s share is credited; the trade leaves dispute.
            </span>
          </li>
          <li>
            <b>The buyer’s refund is sent</b>
            <span className="block text-[11.5px] text-slate">
              To the card or account they paid with, when anything goes back.
            </span>
          </li>
          <li>
            <b>Either side may appeal once</b>
            <span className="block text-[11.5px] text-slate">
              A lead who was not part of this decision reviews it.
            </span>
          </li>
        </ol>
        <p className="mt-[10px] text-[11.5px] leading-[1.6] text-trust-gray">
          If the money cannot move (a hold on the trade, books that do not match), nothing is recorded and the
          case stays here.
        </p>
      </Panel>
    );
  }
  const latest = data.decisions[data.decisions.length - 1]!;
  const state = moneyLabel(data.money);
  return (
    <Panel heading="What the money did">
      <p className="mb-[10px]">
        <Chip tone={state.tone}>{state.label}</Chip>
      </p>
      <TermList aria-label="What the money did">
        <TermRow label="Outcome">{outcomeLabel(latest.outcome)}</TermRow>
        <TermRow label="To the buyer">{naira(latest.amountToBuyerMinor)}</TermRow>
        <TermRow label="To the seller">{naira(latest.amountToSellerMinor)}</TermRow>
        {data.money.refund && (
          <TermRow label="Refund sent">
            {naira(data.money.refund.amountMinor)}
            {data.money.refund.scope === 'FULL' && data.money.refund.amountMinor !== latest.amountToBuyerMinor
              ? ' (with the Buyer Protection Fee)'
              : ''}
          </TermRow>
        )}
        {data.money.settledAt && <TermRow label="Settled">{dayLabel(data.money.settledAt)}</TermRow>}
        {data.appealDeadlineAt && data.status === 'DECIDED' && (
          <TermRow label="Appeal window">Until {dayLabel(data.appealDeadlineAt)}</TermRow>
        )}
      </TermList>
      <p className="mt-[6px] text-[11.5px] leading-[1.6] text-trust-gray">Reason: {latest.rationale}</p>
    </Panel>
  );
}

function DecisionColumn({ data }: { data: StaffDispute }): React.JSX.Element {
  const { permissions, me } = useStaffViewer();
  const myId = me?.user.id;
  let panel: React.ReactNode = null;

  if (data.status === 'MEDIATION' || data.status === 'OPEN_EVIDENCE_COLLECTION') {
    panel = (
      <Panel heading="Your decision">
        <p className="text-[12.5px] text-slate">
          Not ready for a decision yet. The case comes here when the{' '}
          {data.status === 'MEDIATION' ? 'settle-directly window' : 'evidence window'} closes.
        </p>
      </Panel>
    );
  } else if (data.status === 'UNDER_REVIEW') {
    const canDecide = permissions.has('dispute.decide');
    const takenByOther = data.assignedReviewerId !== null && data.assignedReviewerId !== myId;
    panel =
      canDecide && !takenByOther ? (
        <DecideOriginal data={data} />
      ) : (
        <Panel heading="Your decision">
          <p className="text-[12.5px] text-slate">
            {canDecide
              ? 'This case is assigned to another reviewer.'
              : 'Deciding disputes is not part of your role.'}
          </p>
        </Panel>
      );
  } else if (data.status === 'APPEALED') {
    panel =
      permissions.has('dispute.assign') && permissions.has('dispute.decide_appeal') && myId ? (
        <TakeAppeal data={data} me={myId} />
      ) : (
        <Panel heading="Your decision">
          <p className="text-[12.5px] text-slate">An appeal is reviewed by a dispute lead.</p>
        </Panel>
      );
  } else if (data.status === 'APPEAL_UNDER_REVIEW') {
    panel =
      permissions.has('dispute.decide_appeal') && data.assignedAppealLeadId === myId ? (
        <DecideAppeal data={data} />
      ) : (
        <Panel heading="Your decision">
          <p className="text-[12.5px] text-slate">Another lead is reviewing this appeal.</p>
        </Panel>
      );
  }

  return (
    <div className="flex min-w-0 flex-col gap-[16px]">
      {panel}
      <MoneyPanel data={data} />
    </div>
  );
}

function Header({ data }: { data: StaffDispute }): React.JSX.Element {
  const { me } = useStaffViewer();
  const owner = isAppealStage(data) ? data.assignedAppealLeadId : data.assignedReviewerId;
  const clock = clockLabel(data.window);
  return (
    <div className="flex flex-wrap items-center gap-[24px]">
      <Chip tone={statusTone(data.status)}>{statusLabel(data.status)}</Chip>
      {clock && (
        <span className="text-[11px] text-slate">
          {windowName(data.window)}{' '}
          <span className="font-mono text-[12px] font-semibold text-warning-on-soft">{clock}</span>
        </span>
      )}
      <span className="text-[11px] text-slate">
        Owner{' '}
        <b className="text-[13px] text-midnight-text">
          {owner === null ? 'Nobody yet' : owner === me?.user.id ? 'You' : 'Another reviewer'}
        </b>
      </span>
    </div>
  );
}

function CaseBody({ data }: { data: StaffDispute }): React.JSX.Element {
  const appeal = isAppealStage(data);
  return (
    <CaseLayout
      caseId={data.tradeCode ? `${data.code} · trade ${data.tradeCode}` : data.code}
      subject={appeal ? 'Appeal of a decision' : categoryLabel(data.category)}
      parties={`${partyName(data.seller, 'Seller')} and ${partyName(data.buyer, 'Buyer')} · ${naira(data.totalEscrowMinor)} held`}
      status={<Header data={data} />}
      evidence={appeal ? <AppealEvidence data={data} /> : <CaseEvidence data={data} />}
      decision={<DecisionColumn data={data} />}
    />
  );
}

export function DisputeCase({ disputeId }: { disputeId: string }): React.JSX.Element {
  const { permissions, loading: viewerLoading } = useStaffViewer();
  const allowed = permissions.has('dispute.view');
  const query = useStaffDispute(disputeId, allowed);
  const data = query.data;
  const appeal = data ? isAppealStage(data) : false;

  return (
    <DisputesFrame
      back
      title={data ? `${appeal ? 'Appeal' : 'Dispute'} · ${data.code}` : 'Dispute'}
      {...(data
        ? {
            description: appeal
              ? `The ${data.appeal?.filedByRole === 'SELLER' ? 'seller' : 'buyer'} disagrees with the decision.`
              : `${categoryLabel(data.category)} · ${naira(data.totalEscrowMinor)} held · ${partyName(data.seller, 'Seller')} and ${partyName(data.buyer, 'Buyer')}`,
          }
        : {})}
    >
      {!allowed && !viewerLoading ? (
        <EmptyState
          title="Disputes are not part of your role"
          body="Your role does not include this view. If you need it, ask your team lead to review your access."
        />
      ) : query.isPending ? (
        <div role="status" aria-label="Loading the dispute" className="grid gap-[8px]">
          <Skeleton width="full" />
          <Skeleton width="full" />
        </div>
      ) : query.isError || data === undefined ? (
        <EmptyState
          tone="error"
          title="We could not load this dispute"
          body="It may not exist, or the platform did not answer. Go back to the queue and open it again."
        />
      ) : (
        <CaseBody data={data} />
      )}
    </DisputesFrame>
  );
}
