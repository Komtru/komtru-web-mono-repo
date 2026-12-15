'use client';

// OP-27, Invite a team member — as far as the platform goes.
//
// The reference collects a full name, a team lead, a start date and a tier, and sends an email.
// `POST /admin/staff-invitations` takes an email address, a role, a reason and an optional end date
// for the grant, and returns a one-time token; it sends no email. So the form asks for those four,
// the role list is the platform's own (fourteen roles, each with what it allows drawn beside it from
// the catalogue) and, once sent, the screen hands over the link to give the person and says it is
// shown once.
//
// "Needs a second approver" is the platform's rule and is shown on the role before anything is sent:
// the invitation itself is not held for approval, but accepting one for a dual-approval role opens an
// approval that a different holder of `role.grant` must decide before the role exists.
import { Banner, Button, Chip, DecisionPanel, OptionCard, TextField } from '@komtru/ui-kit';
import Link from 'next/link';
import { useState } from 'react';
import { TextArea } from '../identity/VerificationCase';
import { ROLES, type RoleDefinition } from './catalogue';
import { DOMAINS, coverage, dayLabel, domainLabel, grantsOf, reasonOk } from './format';
import { teamCalls, useTeamAction } from './hooks';
import { Failure, LINK_BUTTON, ONBOARDING_HREF, TEAM_HREF, TeamFrame } from './shared';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function RoleSummary({ role }: { role: RoleDefinition }): React.JSX.Element {
  const areas = DOMAINS.map((domain) => ({ domain, ...coverage(role.code, domain) })).filter(
    (area) => area.held > 0,
  );
  return (
    <section
      aria-label={`What ${role.name} can do`}
      className="rounded-lg border border-solid border-border-hairline bg-surface-primary p-[16px]"
    >
      <h2 className="mb-[8px] text-[14px] font-semibold">What {role.name} can do</h2>
      <p className="mt-0 text-[12.5px] text-slate">{role.description}</p>
      <ul className="m-0 list-none p-0 text-[12.5px]">
        {areas.map((area) => (
          <li
            key={area.domain}
            className="flex justify-between border-t border-solid border-border-hairline py-[7px]"
          >
            <span>{domainLabel(area.domain)}</span>
            <span className="font-mono text-slate">
              {area.held} of {area.total}
            </span>
          </li>
        ))}
      </ul>
      <p className="mb-0 text-[11.5px] text-slate">
        {grantsOf(role.code).length} permissions in all.{' '}
        {role.requiresDualApproval
          ? 'This role needs a second approver: when they accept, the request must be approved in Approvals before it is granted.'
          : 'This role is granted as soon as they accept.'}
      </p>
    </section>
  );
}

function Form(): React.JSX.Element {
  const [email, setEmail] = useState('');
  const [roleCode, setRoleCode] = useState('');
  const [ends, setEnds] = useState('');
  const [reason, setReason] = useState('');
  const run = useTeamAction(teamCalls.invite);
  const role = ROLES.find((candidate) => candidate.code === roleCode);
  const complete = EMAIL.test(email.trim()) && role !== undefined && reasonOk(reason);
  const sent = run.data;
  const link =
    sent === undefined ? '' : `${window.location.origin}/welcome#token=${encodeURIComponent(sent.token)}`;

  const send = (): void => {
    run.mutate({
      email: email.trim(),
      roleCode,
      reason: reason.trim(),
      ...(ends === '' ? {} : { grantExpiresAt: `${ends}T23:59:59.000Z` }),
    });
  };

  return (
    <div className="grid gap-[14px] lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] lg:items-start">
      <div className="grid gap-[14px]">
        <section
          aria-label="Who"
          className="rounded-lg border border-solid border-border-hairline bg-surface-primary p-[16px]"
        >
          <h2 className="mb-[12px] text-[14px] font-semibold">Who</h2>
          <TextField
            label="Work email"
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            helper="They need a Komtru account with this as its verified primary email to accept."
          />
        </section>
        <section
          aria-label="Role"
          className="rounded-lg border border-solid border-border-hairline bg-surface-primary p-[16px]"
        >
          <h2 className="mb-[12px] text-[14px] font-semibold">Role</h2>
          {ROLES.map((candidate) => (
            <OptionCard
              key={candidate.code}
              name="invite-role"
              value={candidate.code}
              checked={roleCode === candidate.code}
              onChange={() => setRoleCode(candidate.code)}
              description={candidate.description}
            >
              {candidate.name}
              {candidate.requiresDualApproval && (
                <span className="ml-[8px] align-middle">
                  <Chip tone="awaiting" dot={false}>
                    Needs a second approver
                  </Chip>
                </span>
              )}
            </OptionCard>
          ))}
        </section>
      </div>
      <div className="grid gap-[14px]">
        {role !== undefined && <RoleSummary role={role} />}
        <DecisionPanel
          heading="Send the invitation"
          headingLevel={2}
          {...(role === undefined
            ? {}
            : {
                advisory: `${role.name}. ${role.requiresDualApproval ? 'It needs a second approver before it is granted.' : 'It is granted when they accept.'}`,
                advisoryLabel: 'What you are inviting them to',
              })}
          actionsLabel="Send the invitation"
          policy={{
            policy: 'Staff access',
            section: '12.3',
            note: 'a role that touches money or access needs two people',
          }}
          footnote="Your reason is saved to the admin action log. The invitation lasts a few days and can be cancelled while it is waiting."
          actions={
            <>
              <TextField
                label="Role ends on (optional)"
                type="date"
                value={ends}
                onChange={(event) => setEnds(event.target.value)}
                helper="Left empty, the role lasts for the platform’s maximum of a year from acceptance."
              />
              <TextArea label="Reason for the invitation" value={reason} onChange={setReason} />
              <Button type="button" disabled={!complete || run.isPending} onClick={send}>
                Send the invitation
              </Button>
              <Failure error={run.error} what="send this invitation" />
            </>
          }
        />
        {sent !== undefined && (
          <Banner tone="info" title="Invitation created">
            <p className="mt-0">
              For {sent.maskedDestination}. It expires on {dayLabel(sent.expiresAt)}. The platform does not
              email it: give them this link yourself. It is shown only now and cannot be read again.
            </p>
            <input
              readOnly
              aria-label="The invitation link"
              value={link}
              onFocus={(event) => event.currentTarget.select()}
              className="w-full rounded-md border border-solid border-border-hairline bg-surface-elevated p-[8px] font-mono text-[11.5px]"
            />
            <Link href={ONBOARDING_HREF} className={`${LINK_BUTTON} mt-[10px]`}>
              See it under Onboarding
            </Link>
          </Banner>
        )}
      </div>
    </div>
  );
}

export function InviteMember(): React.JSX.Element {
  return (
    <TeamFrame
      tab={null}
      title="Invite a team member"
      description="Pick a role and see what it allows before you send. A role that touches money or access needs a second approver."
      actions={
        <Link href={TEAM_HREF} className={LINK_BUTTON}>
          Back to people
        </Link>
      }
    >
      <Form />
    </TeamFrame>
  );
}
