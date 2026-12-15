'use client';

// One person, from the directory (T-150): what the platform knows without personal data, and the four
// things a staff member can do about them — reveal their details (audited, with a reason), grant a
// staff role, revoke one, and start viewing the product as them.
//
// Each panel is drawn only for a viewer who holds the permission its call needs; the platform still
// decides. Grant, revoke and impersonate are staff decisions and use the console's `DecisionPanel`:
// advisory, "a human decides, always", the actions, the policy it is applied under.
//
// Not drawn, because the platform has no route for it: the person's current roles. Nothing lists role
// assignments, so a grant's outcome is shown when it happens, and a revoke names the role to remove.
import {
  Banner,
  Button,
  Chip,
  DecisionPanel,
  EmptyState,
  Select,
  Skeleton,
  TermList,
  TermRow,
  TextField,
} from '@komtru/ui-kit';
import { ProblemError, type UserPii } from '@komtru/api-client';
import Link from 'next/link';
import { useState } from 'react';
import { ErrorLine, Panel, TextArea } from '../identity/VerificationCase';
import { useStaffViewer } from '../shell/viewer';
import { ROLES } from './catalogue';
import {
  MIN_REASON,
  dayLabel,
  grantsOf,
  levelLabel,
  reasonOk,
  roleName,
  timeLabel,
  userStatusLabel,
  userStatusTone,
} from './format';
import { teamCalls, useAdminUser, useImpersonation, useReveal, useTeamAction } from './hooks';
import { APPROVALS_HREF, BackLink, Failure, TEAM_HREF, TeamFrame } from './shared';

const REASON_HELP = `At least ${String(MIN_REASON)} characters. It is saved to the admin action log with your name.`;

const PII_LABELS: readonly [keyof UserPii, string][] = [
  ['firstName', 'First name'],
  ['lastName', 'Last name'],
  ['email', 'Email'],
  ['phone', 'Phone'],
  ['dateOfBirth', 'Date of birth'],
];

function Summary({ userId }: { userId: string }): React.JSX.Element {
  const user = useAdminUser(userId, true);
  if (user.isPending) {
    return (
      <div role="status" aria-label="Loading the person" className="grid gap-[8px]">
        <Skeleton width="full" />
        <Skeleton width="full" />
      </div>
    );
  }
  if (user.isError) {
    const missing = user.error instanceof ProblemError && user.error.status === 404;
    return (
      <EmptyState
        tone={missing ? undefined : 'error'}
        title={missing ? 'No such person' : 'We could not load this person'}
        body={
          missing
            ? 'The platform has no account with this id.'
            : 'The page did not load. Try again, or check that your role can see people.'
        }
        action={
          missing ? undefined : (
            <Button type="button" onClick={() => void user.refetch()} className="w-auto!">
              Try again
            </Button>
          )
        }
      />
    );
  }
  const person = user.data;
  return (
    <Panel heading={person.username ?? person.publicId}>
      <TermList aria-label="About this person">
        <TermRow label="Public ID">
          <span className="font-mono">{person.publicId}</span>
        </TermRow>
        <TermRow label="Status">
          <Chip tone={userStatusTone(person.status)}>{userStatusLabel(person.status)}</Chip>
        </TermRow>
        {person.statusReason !== null && <TermRow label="Why">{person.statusReason}</TermRow>}
        <TermRow label="Verification">{levelLabel(person.verificationLevel)}</TermRow>
        <TermRow label="Two-step sign-in">{person.mfaEnrolled ? 'On' : 'Not set up'}</TermRow>
        <TermRow label="Capabilities">
          {person.capabilities.length === 0
            ? 'None'
            : person.capabilities
                .map((c) => `${c.capability.toLowerCase()} (${c.status.toLowerCase()})`)
                .join(', ')}
        </TermRow>
        <TermRow label="Joined">{dayLabel(person.createdAt)}</TermRow>
      </TermList>
    </Panel>
  );
}

function PersonalDetails({ userId }: { userId: string }): React.JSX.Element {
  const [reason, setReason] = useState('');
  const reveal = useReveal();
  const shown = reveal.data;
  return (
    <Panel heading="Personal details">
      {shown === undefined ? (
        <>
          <p className="mt-0 text-[12.5px] text-slate">
            Hidden by default. Revealing them is recorded: one entry per field, with your reason and your
            name.
          </p>
          <TextArea label="Why do you need to see them?" value={reason} onChange={setReason} />
          <p className="my-[4px] text-[11px] text-slate">{REASON_HELP}</p>
          <Button
            type="button"
            variant="secondary"
            disabled={!reasonOk(reason) || reveal.isPending}
            onClick={() => reveal.mutate({ userId, reason: reason.trim() })}
            className="mt-[8px] w-auto!"
          >
            Reveal personal details
          </Button>
          <Failure error={reveal.error} what="reveal their details" />
        </>
      ) : (
        <>
          <TermList aria-label="Revealed personal details">
            {PII_LABELS.map(([key, label]) => (
              <TermRow key={key} label={label}>
                {shown[key] ?? <span className="text-slate">Not on file</span>}
              </TermRow>
            ))}
          </TermList>
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              reveal.reset();
              setReason('');
            }}
            className="mt-[10px] w-auto!"
          >
            Hide them again
          </Button>
        </>
      )}
    </Panel>
  );
}

const roleOptions = [
  { value: '', label: 'Choose a role' },
  ...ROLES.map((role) => ({ value: role.code, label: role.name })),
];

function GrantRole({ userId }: { userId: string }): React.JSX.Element {
  const [roleCode, setRoleCode] = useState('');
  const [expires, setExpires] = useState('');
  const [reason, setReason] = useState('');
  const run = useTeamAction(teamCalls.grantRole);
  const role = ROLES.find((candidate) => candidate.code === roleCode);

  const advisory =
    role === undefined
      ? undefined
      : [
          `${role.name}: ${role.description}`,
          `It carries ${String(grantsOf(role.code).length)} permissions.`,
          role.requiresDualApproval
            ? 'This role needs a second approver: nothing is granted until someone approves the request, which may be you.'
            : 'This role takes effect as soon as you grant it.',
        ];

  const submit = (): void => {
    run.mutate({
      userId,
      roleCode,
      reason: reason.trim(),
      ...(expires === '' ? {} : { expiresAt: `${expires}T23:59:59.000Z` }),
    });
  };
  const outcome = run.data;

  return (
    <DecisionPanel
      heading="Give a staff role"
      headingLevel={2}
      {...(advisory === undefined ? {} : { advisory, advisoryLabel: 'What this role is' })}
      actionsLabel="Give a staff role"
      policy={{ policy: 'Staff access', section: '12.3', note: 'dual approval where the role needs it' }}
      footnote="Your reason is saved to the admin action log. A role that needs a second approver is not given until the request is approved in Approvals."
      actions={
        <>
          <Select
            label="Role"
            value={roleCode}
            onChange={(event) => setRoleCode(event.target.value)}
            options={roleOptions}
          />
          <TextField
            label="Ends on (optional)"
            type="date"
            value={expires}
            onChange={(event) => setExpires(event.target.value)}
            helper="Left empty, the role lasts for the platform’s maximum of a year."
          />
          <TextArea label="Reason for giving the role" value={reason} onChange={setReason} />
          <Button
            type="button"
            disabled={roleCode === '' || !reasonOk(reason) || run.isPending}
            onClick={submit}
          >
            {role?.requiresDualApproval ? 'Ask for approval' : 'Give the role'}
          </Button>
          {outcome?.status === 'GRANTED' && (
            <Banner tone="info" className="mt-[10px]">
              {roleName(roleCode)} was granted. It is live now.
            </Banner>
          )}
          {outcome?.status === 'PENDING_APPROVAL' && (
            <Banner tone="info" className="mt-[10px]">
              This role needs a second approver, so nothing has been granted yet. The request is waiting in{' '}
              <Link href={APPROVALS_HREF} className="underline">
                Approvals
              </Link>{' '}
              until a permission holder approves it — which may be you; it lapses on{' '}
              {dayLabel(outcome.expiresAt)}.
            </Banner>
          )}
          <Failure error={run.error} what="give this role" />
        </>
      }
    />
  );
}

function RevokeRole({ userId }: { userId: string }): React.JSX.Element {
  const [roleCode, setRoleCode] = useState('');
  const [reason, setReason] = useState('');
  const run = useTeamAction(teamCalls.revokeRole);
  const done = run.data;
  return (
    <DecisionPanel
      heading="Take a staff role away"
      headingLevel={2}
      advisory={[
        'Ends the role at once and signs them out of the console.',
        'The platform does not list a person’s roles, so name the one to remove; it refuses a role they do not hold.',
      ]}
      advisoryLabel="What taking it away does"
      actionsLabel="Take a staff role away"
      policy={{ policy: 'Staff access', section: '12.3', note: 'revoking is logged with your reason' }}
      footnote="Your reason is saved to the admin action log."
      actions={
        <>
          <Select
            label="Role to remove"
            value={roleCode}
            onChange={(event) => setRoleCode(event.target.value)}
            options={roleOptions}
          />
          <TextArea label="Reason for taking it away" value={reason} onChange={setReason} />
          <Button
            type="button"
            disabled={roleCode === '' || !reasonOk(reason) || run.isPending}
            onClick={() => run.mutate({ userId, roleCode, reason: reason.trim() })}
          >
            Take the role away
          </Button>
          {done !== undefined && (
            <Banner tone="info" className="mt-[10px]">
              {roleName(roleCode)} was removed. {String(done.staffSessionsRevoked)} console session
              {done.staffSessionsRevoked === 1 ? ' was' : 's were'} ended.
            </Banner>
          )}
          <Failure error={run.error} what="take this role away" />
        </>
      }
    />
  );
}

function Impersonate({ userId }: { userId: string }): React.JSX.Element {
  const [reason, setReason] = useState('');
  const live = useImpersonation(true);
  const start = useTeamAction(teamCalls.startImpersonation);
  const stop = useTeamAction(teamCalls.stopImpersonation);
  const current = live.data?.session ?? null;
  const here = current !== null && current.subjectUserId === userId;
  const elsewhere = current !== null && current.subjectUserId !== userId;

  return (
    <DecisionPanel
      heading="View the product as this person"
      headingLevel={2}
      advisory={[
        'You will see Komtru as they see it, for a short window.',
        'Every request is recorded in the admin action log with your name and theirs.',
      ]}
      advisoryLabel="What this does"
      actionsLabel="View as this person"
      policy={{
        policy: 'Staff access',
        section: '12.3',
        note: 'impersonation: a reason, a time limit, fully logged',
      }}
      footnote="Your reason is saved to the admin action log. It ends on its own when the window closes."
      actions={
        here ? (
          <>
            <Banner tone="info">
              You are viewing as this person until {timeLabel(current.expiresAt)}. Reason on record:{' '}
              {current.reason}
            </Banner>
            <Button
              type="button"
              variant="secondary"
              disabled={stop.isPending}
              onClick={() => stop.mutate({})}
              className="mt-[10px] w-auto!"
            >
              Stop viewing as them
            </Button>
            <Failure error={stop.error} what="stop viewing as this person" />
          </>
        ) : (
          <>
            {elsewhere && (
              <Banner tone="info" className="mb-[10px]">
                You are already viewing as someone else. Stop that first; the platform allows one at a time.
              </Banner>
            )}
            <TextArea label="Why do you need to see their account?" value={reason} onChange={setReason} />
            <p className="my-[4px] text-[11px] text-slate">{REASON_HELP}</p>
            <Button
              type="button"
              disabled={!reasonOk(reason) || start.isPending || elsewhere}
              onClick={() => start.mutate({ subjectUserId: userId, reason: reason.trim() })}
            >
              Start viewing as them
            </Button>
            <Failure error={start.error} what="start viewing as this person" />
            <ErrorLine error={stop.error} what="stop viewing as this person" />
          </>
        )
      }
    />
  );
}

export function Person({ userId }: { userId: string }): React.JSX.Element {
  const { permissions } = useStaffViewer();
  const may = (code: Parameters<typeof permissions.has>[0]): boolean => permissions.has(code);
  return (
    <TeamFrame
      tab={null}
      title="Person"
      description="What the platform knows about this account, and what you can do about their access."
    >
      <BackLink href={TEAM_HREF} label="People" />
      <div className="grid gap-[14px] lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-start">
        <div className="grid gap-[14px]">
          <Summary userId={userId} />
          {may('user.view_pii') && <PersonalDetails userId={userId} />}
        </div>
        <div className="grid gap-[14px]">
          {may('role.grant') && <GrantRole userId={userId} />}
          {may('role.revoke') && <RevokeRole userId={userId} />}
          {may('user.impersonate') && <Impersonate userId={userId} />}
          {!may('user.view_pii') && !may('role.grant') && !may('role.revoke') && !may('user.impersonate') && (
            <Banner tone="info">Your role can read this page but not act on it.</Banner>
          )}
        </div>
      </div>
    </TeamFrame>
  );
}
