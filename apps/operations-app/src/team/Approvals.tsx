'use client';

// OP-25, Tiers & approvals — the approvals half, as far as the platform goes.
//
// The reference draws a tier grid (what Tier 1, 2 and 3 may decide, by amount) above a card of things
// "waiting for your approval". The platform has no tiers and no amount thresholds, so the grid is not
// drawn and the page says so. What is real is the second-signature rule: an action that needs one
// opens an approval, and a permission holder approves or declines it. That is the list below,
// with the decision in the console's `DecisionPanel`.
//
// The platform's rules, mirrored here so a button is not offered that will be refused (the platform
// still decides): you cannot approve anything aimed at you, nor decline anything aimed at you; you
// cannot approve what you asked for either, except a role grant, which its requester may sign
// themselves; an MFA reset also needs the reference of the identity challenge.
import type { Approval, ApprovalState } from '@komtru/api-client';
import {
  Banner,
  Button,
  Chip,
  DecisionPanel,
  FilterBar,
  Select,
  TextField,
  type ChipTone,
  type DataColumn,
} from '@komtru/ui-kit';
import Link from 'next/link';
import { useState } from 'react';
import { ListStates } from '../identity/PeopleQueue';
import { TextArea } from '../identity/VerificationCase';
import { useStaffViewer } from '../shell/viewer';
import { actionLabel, dayLabel, needsIdentityChallenge, reasonOk, shortId } from './format';
import { teamCalls, useApprovals, useTeamAction } from './hooks';
import { Failure, TeamFrame, personHref } from './shared';

const STATE_LABELS: Record<ApprovalState, string> = {
  PENDING: 'Waiting',
  APPROVED: 'Approved',
  EXECUTED: 'Approved and done',
  REJECTED: 'Declined',
  EXPIRED: 'Lapsed',
};
const STATE_TONES: Record<ApprovalState, ChipTone> = {
  PENDING: 'awaiting',
  APPROVED: 'resolved',
  EXECUTED: 'resolved',
  REJECTED: 'risk',
  EXPIRED: 'protected',
};

/**
 * Why this viewer may not approve, in the platform's own terms; `null` when nothing stops them.
 *
 * A role grant is the one request its own requester may sign, because the people who would be the
 * second signature are onboarded by exactly that grant. Everything else still takes two people.
 */
export function approveBlock(approval: Approval, me: string | undefined): string | null {
  if (me === undefined) return null;
  if (approval.requestedBy === me && approval.action !== 'ROLE_GRANT') {
    return 'You can’t approve something you requested yourself.';
  }
  if (approval.subjectUserId === me) return 'You can’t approve something aimed at you.';
  return null;
}

export function declineBlock(approval: Approval, me: string | undefined): string | null {
  return me !== undefined && approval.subjectUserId === me
    ? 'You can’t decide something aimed at you.'
    : null;
}

type Settled = 'EXECUTED' | 'APPROVED' | 'REJECTED';

const SETTLED_TEXT: Record<Settled, string> = {
  REJECTED: 'You declined it. Nothing was changed.',
  EXECUTED: 'You approved it and it has been done.',
  APPROVED: 'You approved it. The platform has recorded your approval.',
};

function Decision({
  approval,
  me,
  onSettled,
}: {
  approval: Approval;
  me: string | undefined;
  onSettled: (state: Settled) => void;
}): React.JSX.Element {
  const [reason, setReason] = useState('');
  const [challenge, setChallenge] = useState('');
  const approve = useTeamAction(teamCalls.approve);
  const reject = useTeamAction(teamCalls.reject);
  const needs = needsIdentityChallenge(approval.action);
  const approveStop = approveBlock(approval, me);
  const declineStop = declineBlock(approval, me);
  const busy = approve.isPending || reject.isPending;

  return (
    <DecisionPanel
      heading={`Your decision: ${actionLabel(approval.action)}`}
      headingLevel={2}
      advisory={[
        `${actionLabel(approval.action)} for person …${shortId(approval.subjectUserId)}, asked for by …${shortId(approval.requestedBy)}.`,
        `The reason given: ${approval.reason}`,
        `Lapses on ${dayLabel(approval.expiresAt)}.`,
      ]}
      advisoryLabel="What is being asked"
      actionsLabel={`Decide: ${actionLabel(approval.action)}`}
      policy={{
        policy: 'Staff access',
        section: '12.3',
        note: 'a second permission holder decides',
      }}
      footnote="Your reason is saved to the admin action log. Approving runs the action."
      actions={
        <>
          {needs && (
            <TextField
              label="Identity challenge reference"
              value={challenge}
              onChange={(event) => setChallenge(event.target.value)}
              helper="The ticket or call that shows you checked who is asking. Needed to approve a reset."
            />
          )}
          <TextArea label="Reason for your decision" value={reason} onChange={setReason} />
          {approveStop !== null && <p className="my-[6px] text-[12px] text-slate">{approveStop}</p>}
          <div className="mt-[8px] flex flex-wrap gap-[10px]">
            <Button
              type="button"
              disabled={
                approveStop !== null || !reasonOk(reason) || busy || (needs && challenge.trim().length < 3)
              }
              onClick={() =>
                approve.mutate(
                  {
                    approvalId: approval.id,
                    reason: reason.trim(),
                    ...(needs ? { identityChallengeRef: challenge.trim() } : {}),
                  },
                  { onSuccess: (done) => onSettled(done.state) },
                )
              }
              className="w-auto!"
            >
              Approve
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={declineStop !== null || !reasonOk(reason) || busy}
              onClick={() =>
                reject.mutate(
                  { approvalId: approval.id, reason: reason.trim() },
                  { onSuccess: (done) => onSettled(done.state) },
                )
              }
              className="w-auto!"
            >
              Decline
            </Button>
          </div>
          <Failure error={approve.error ?? reject.error} what="decide this" />
        </>
      }
    />
  );
}

function List(): React.JSX.Element {
  const { me } = useStaffViewer();
  const mine = me?.user.id;
  const [state, setState] = useState<ApprovalState>('PENDING');
  const [selected, setSelected] = useState<string | null>(null);
  // Kept here, not in the decision panel: a decided row leaves the waiting list and takes its panel with it.
  const [notice, setNotice] = useState<Settled | null>(null);
  const result = useApprovals(state, true);
  const chosen = result.rows.find((row) => row.id === selected);

  const columns: DataColumn<Approval>[] = [
    {
      key: 'what',
      header: 'Asked for',
      render: (row) => (
        <>
          <b>{actionLabel(row.action)}</b>
          <div className="text-[11.5px] text-slate">{row.reason}</div>
        </>
      ),
    },
    {
      key: 'who',
      header: 'Person',
      render: (row) => (
        <Link href={personHref(row.subjectUserId)} className="font-mono text-[12px] underline">
          …{shortId(row.subjectUserId)}
        </Link>
      ),
    },
    {
      key: 'by',
      header: 'Requested by',
      render: (row) =>
        row.requestedBy === mine ? (
          'You'
        ) : (
          <span className="font-mono text-[12px]">…{shortId(row.requestedBy)}</span>
        ),
    },
    { key: 'when', header: 'Requested', render: (row) => dayLabel(row.requestedAt) },
    {
      key: 'state',
      header: 'State',
      render: (row) => (
        <>
          <Chip tone={STATE_TONES[row.state]}>{STATE_LABELS[row.state]}</Chip>
          {row.state === 'PENDING' && (
            <div className="text-[11px] text-slate">Lapses {dayLabel(row.expiresAt)}</div>
          )}
        </>
      ),
    },
    {
      key: 'review',
      header: 'Action',
      render: (row) =>
        row.state === 'PENDING' ? (
          <Button
            type="button"
            variant="secondary"
            aria-label={`Review ${actionLabel(row.action)} for …${shortId(row.subjectUserId)}`}
            onClick={() => {
              setSelected(row.id);
              setNotice(null);
            }}
            className="w-auto!"
          >
            Review
          </Button>
        ) : (
          '—'
        ),
    },
  ];

  return (
    <>
      <FilterBar label="Filter">
        <Select
          label="State"
          value={state}
          onChange={(event) => {
            setState(event.target.value as ApprovalState);
            setSelected(null);
            setNotice(null);
          }}
          options={(Object.keys(STATE_LABELS) as ApprovalState[]).map((value) => ({
            value,
            label: STATE_LABELS[value],
          }))}
        />
      </FilterBar>
      {notice !== null && (
        <Banner tone="info" className="mb-[12px]">
          {SETTLED_TEXT[notice]}
        </Banner>
      )}
      <ListStates
        result={result}
        caption="Approvals"
        noun="the approvals"
        emptyTitle={state === 'PENDING' ? 'Nothing waiting for you' : 'Nothing here'}
        emptyBody={
          state === 'PENDING'
            ? 'No action is waiting for a second person. Only approvals for actions your role may approve are listed.'
            : 'No approval is in this state.'
        }
        failedTitle="We could not load the approvals"
        rows={result.rows}
        columns={columns}
        rowKey={(row) => row.id}
      />
      {chosen !== undefined && (
        <div className="mt-[14px]">
          <Decision
            key={chosen.id}
            approval={chosen}
            me={mine}
            onSettled={(state) => {
              setSelected(null);
              setNotice(state);
            }}
          />
        </div>
      )}
    </>
  );
}

export function Approvals(): React.JSX.Element {
  return (
    <TeamFrame
      tab="approvals"
      title="Tiers & approvals"
      description="Who can do what. Higher-risk actions need two people."
    >
      <Banner tone="info" className="mb-[14px]">
        The platform has no tiers and sets no amount thresholds, so there is no grid of what each tier may
        decide. What it does enforce is that these actions need a second person: a staff role that touches
        money or access, a two-step reset, a forced username change, a verification override, a refund, a
        payout retry and a reconciliation fix. They are listed here for anyone whose role may approve them.
      </Banner>
      <List />
    </TeamFrame>
  );
}
