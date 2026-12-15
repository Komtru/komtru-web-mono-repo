'use client';

// OP-29, Onboarding progress — as far as the platform goes.
//
// The reference tracks six first-day steps (two-step sign-in, ID, the rules, practice cases, a lead's
// sign-off) with reminders and a sign-off button. None of that is recorded anywhere. What the platform
// does know about a new team member is the staff invitation: the role, a masked address, and whether it
// is still waiting, accepted, cancelled or lapsed. So that is what is drawn, as the two steps that are
// real (invited, accepted), with a notice when role requests are waiting for a second approver, and a
// waiting invitation can be cancelled, which is the one action the
// platform offers. "Send a reminder" and "Sign off" are not drawn: there is nothing behind them.
import type { StaffInvitation, StaffInvitationStatus } from '@komtru/api-client';
import { Banner, Button, Chip, FilterBar, Select, TextField, type DataColumn } from '@komtru/ui-kit';
import Link from 'next/link';
import { useState } from 'react';
import { ListStates } from '../identity/PeopleQueue';
import { useStaffViewer } from '../shell/viewer';
import { INVITATION_LABELS, dayLabel, invitationTone, reasonOk, roleName } from './format';
import { teamCalls, useInvitations, usePendingApprovalCount, useTeamAction } from './hooks';
import { APPROVALS_HREF, Failure, InviteLink, TeamFrame } from './shared';

const STEPS = ['Invited', 'Accepted', 'Role live'] as const;

/**
 * How many of the steps the invitation itself proves. Whether the role that acceptance asks for is live
 * or still waiting for a second approver is not on the invitation, so the third step is never drawn as
 * done: it is the part this page cannot know, and the approvals notice below says when requests wait.
 */
export function stepsDone(invitation: StaffInvitation): number {
  return invitation.status === 'CLAIMED' ? 2 : 1;
}

function Progress({ invitation }: { invitation: StaffInvitation }): React.JSX.Element {
  const done = stepsDone(invitation);
  return (
    <ol
      aria-label={`${String(done)} of ${String(STEPS.length)} steps known`}
      className="m-0 flex list-none gap-[4px] p-0"
    >
      {STEPS.map((step, index) => (
        <li
          key={step}
          title={index === 2 ? 'Whether the role is live is not recorded on the invitation' : step}
          className={`h-[6px] w-[28px] rounded-full ${index < done ? 'bg-trust-emerald' : 'bg-border-hairline'}`}
        >
          <span className="sr-only">
            {step}: {index < done ? 'done' : index === 2 ? 'not recorded here' : 'not yet'}
          </span>
        </li>
      ))}
    </ol>
  );
}

function Cancel({ invitation }: { invitation: StaffInvitation }): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const run = useTeamAction(teamCalls.cancelInvitation);
  if (!open) {
    return (
      <Button
        type="button"
        variant="secondary"
        aria-label={`Cancel the invitation to ${invitation.maskedDestination}`}
        onClick={() => setOpen(true)}
        className="w-auto!"
      >
        Cancel
      </Button>
    );
  }
  return (
    <div className="grid gap-[6px]">
      <TextField
        label={`Reason for cancelling ${invitation.maskedDestination}`}
        value={reason}
        onChange={(event) => setReason(event.target.value)}
      />
      <div className="flex gap-[8px]">
        <Button
          type="button"
          disabled={!reasonOk(reason) || run.isPending}
          onClick={() => run.mutate({ invitationId: invitation.id, reason: reason.trim() })}
          className="w-auto!"
        >
          Cancel the invitation
        </Button>
        <Button type="button" variant="secondary" onClick={() => setOpen(false)} className="w-auto!">
          Keep it
        </Button>
      </div>
      <Failure error={run.error} what="cancel this invitation" />
    </div>
  );
}

function Invitations(): React.JSX.Element {
  const { permissions } = useStaffViewer();
  const may = permissions.has('role.grant');
  const [status, setStatus] = useState<StaffInvitationStatus | ''>('');
  const result = useInvitations(status, may);
  const waiting = usePendingApprovalCount(true);

  const columns: DataColumn<StaffInvitation>[] = [
    {
      key: 'who',
      header: 'Invited',
      render: (row) => <span className="font-mono text-[12px]">{row.maskedDestination}</span>,
    },
    { key: 'role', header: 'Role', render: (row) => roleName(row.roleCode) },
    { key: 'progress', header: 'Progress', render: (row) => <Progress invitation={row} /> },
    {
      key: 'state',
      header: 'Where it stands',
      render: (row) => (
        <>
          <Chip tone={invitationTone(row.status)}>{INVITATION_LABELS[row.status]}</Chip>
          {row.status === 'CLAIMED' && row.secured === false && (
            <div className="text-[11px] text-risk">
              Accepted, but has not set up two-step sign-in, so they cannot sign in to the console yet.
            </div>
          )}
          {row.status === 'CLAIMED' && (
            <div className="text-[11px] text-slate">
              Whether the role is live is not recorded here; a role that needs two people may still be in
              Approvals.
            </div>
          )}
          {row.status === 'PENDING' && (
            <div className="text-[11px] text-slate">Lapses {dayLabel(row.expiresAt)}</div>
          )}
        </>
      ),
    },
    {
      key: 'action',
      header: 'Action',
      render: (row) => (row.status === 'PENDING' ? <Cancel invitation={row} /> : '—'),
    },
  ];

  if (!may) {
    return (
      <Banner tone="info">
        Staff invitations are read by people who can grant roles. Your role cannot, so none are shown.
      </Banner>
    );
  }
  return (
    <>
      <FilterBar label="Filter">
        <Select
          label="Status"
          value={status}
          onChange={(event) => setStatus(event.target.value as StaffInvitationStatus | '')}
          options={[
            { value: '', label: 'Any status' },
            ...(Object.keys(INVITATION_LABELS) as StaffInvitationStatus[]).map((value) => ({
              value,
              label: INVITATION_LABELS[value],
            })),
          ]}
        />
      </FilterBar>
      <ListStates
        result={result}
        caption="Staff invitations"
        noun="the invitations"
        emptyTitle="No invitations"
        emptyBody={
          status === ''
            ? 'No one has been invited yet. Invite a team member and they will appear here until they accept.'
            : 'No invitation has this status.'
        }
        failedTitle="We could not load the invitations"
        rows={result.rows}
        columns={columns}
        rowKey={(row) => row.id}
      />
      {waiting !== undefined && waiting > 0 && (
        <Banner tone="info" className="mt-[12px]">
          {waiting} role {waiting === 1 ? 'request is' : 'requests are'} waiting for a second approver.{' '}
          <Link href={APPROVALS_HREF} className="underline">
            Open Approvals
          </Link>
        </Banner>
      )}
    </>
  );
}

export function Onboarding(): React.JSX.Element {
  return (
    <TeamFrame
      tab="onboarding"
      title="Onboarding progress"
      description="New team members, from invitation to acceptance."
      actions={<InviteLink />}
    >
      <Banner tone="info" className="mb-[14px]">
        The platform records an invitation, its acceptance and the role it grants. It does not track setup
        steps such as two-step sign-in, practice cases or a lead’s sign-off, so there are no reminders or
        sign-offs here.
      </Banner>
      <Invitations />
    </TeamFrame>
  );
}
