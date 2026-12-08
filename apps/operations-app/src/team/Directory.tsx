'use client';

// OP-26, Team — as far as the platform goes.
//
// The reference is a roster: every staff member with a role, a tier, a status, a 2FA state and when
// they were last active, in chips by role. The platform has no roster. `GET /admin/users` finds any
// account by handle or public id and says nothing of roles, and no route lists who holds one; there are
// no tiers at all. The roster, its role chips and the Tier, Security and Last-active columns are
// therefore not drawn, and the page says so rather than showing four invented people.
//
// What is real, and drawn: the directory of every account (customers and staff alike), a way into one
// person's page, and the two counts the platform can give — invitations still waiting and approvals
// waiting for a decision.
import type { AdminUserSummary } from '@komtru/api-client';
import { Banner, Chip, FilterBar, KpiCard, type DataColumn } from '@komtru/ui-kit';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ListStates } from '../identity/PeopleQueue';
import { useStaffViewer } from '../shell/viewer';
import { dayLabel, levelLabel, userStatusLabel, userStatusTone } from './format';
import { useDirectory, useInvitationCount, usePendingApprovalCount } from './hooks';
import { APPROVALS_HREF, InviteLink, LINK_BUTTON, ONBOARDING_HREF, TeamFrame, personHref } from './shared';

const DEBOUNCE_MS = 300;

function Glance(): React.JSX.Element {
  const { permissions } = useStaffViewer();
  const invited = useInvitationCount('PENDING', permissions.has('role.grant'));
  const approvals = usePendingApprovalCount(true);
  const show = (value: number | undefined): string => (value === undefined ? '—' : String(value));
  return (
    <section aria-label="Team at a glance" className="mb-[16px] grid gap-[12px] sm:grid-cols-2">
      <KpiCard
        label="Invitations waiting"
        value={permissions.has('role.grant') ? show(invited) : '—'}
        trend={{ text: permissions.has('role.grant') ? 'Not yet accepted' : 'Needs role.grant to count' }}
      />
      <KpiCard
        label="Approvals waiting"
        value={show(approvals)}
        trend={{ text: 'For a second person to decide', tone: approvals ? 'flag' : 'neutral' }}
      />
    </section>
  );
}

function People(): React.JSX.Element {
  const [typed, setTyped] = useState('');
  const [term, setTerm] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setTerm(typed.trim()), DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [typed]);
  const result = useDirectory(term, true);

  const columns: DataColumn<AdminUserSummary>[] = [
    {
      key: 'who',
      header: 'Person',
      render: (row) => (
        <>
          <b>{row.username ?? 'No username yet'}</b>
          <div className="font-mono text-[11px] text-slate">{row.publicId}</div>
        </>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => <Chip tone={userStatusTone(row.status)}>{userStatusLabel(row.status)}</Chip>,
    },
    { key: 'level', header: 'Verification', render: (row) => levelLabel(row.verificationLevel) },
    { key: 'joined', header: 'Joined', render: (row) => dayLabel(row.createdAt) },
    {
      key: 'open',
      header: 'Action',
      render: (row) => (
        <Link
          href={personHref(row.id)}
          aria-label={`Open ${row.username ?? row.publicId}`}
          className={LINK_BUTTON}
        >
          Open
        </Link>
      ),
    },
  ];

  return (
    <>
      <FilterBar
        search={{
          label: 'Find a person',
          placeholder: 'A username or a public ID such as KMT-U-…',
          value: typed,
          onChange: setTyped,
        }}
      />
      <ListStates
        result={result}
        caption="People"
        noun="the directory"
        emptyTitle="No one found"
        emptyBody={
          term === ''
            ? 'The directory is empty.'
            : 'No account has that username or public ID. Search matches those two and nothing else — not a name, not an email.'
        }
        failedTitle="We could not load the directory"
        rows={result.rows}
        columns={columns}
        rowKey={(row) => row.id}
      />
    </>
  );
}

export function Directory(): React.JSX.Element {
  return (
    <TeamFrame
      tab="people"
      title="Team & access"
      description="Find any account, customer or staff, and open the person: reveal their details with a reason, give or take away a role, or view the product as them."
      actions={<InviteLink />}
    >
      <Glance />
      <Banner tone="info" className="mb-[14px]">
        The platform does not list who holds which role, their tier, whether they have two-step sign-in on or
        when they last signed in, so no roster is drawn. Open a person to act on their access; invitations are
        under Onboarding and roles under Roles &amp; privileges.{' '}
        <Link href={ONBOARDING_HREF} className="underline">
          Onboarding
        </Link>{' '}
        ·{' '}
        <Link href={APPROVALS_HREF} className="underline">
          Approvals
        </Link>
      </Banner>
      <People />
    </TeamFrame>
  );
}
