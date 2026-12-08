'use client';

// The chrome of Team & access (T-150): the tabs, the back link and the one sentence a failed write
// gets. Everything sits under one rail item; `ConsoleFrame` already refuses the body to a viewer who
// does not hold one of the section's permissions, and each panel below checks the narrower permission
// its own call needs.
import { ProblemError } from '@komtru/api-client';
import { Banner, TabNav } from '@komtru/ui-kit';
import Link from 'next/link';
import { ConsoleFrame } from '../shell/ConsoleFrame';
import { LINK_BUTTON, OfflineNotice } from '../logistics/shared';

export { BackLink, LINK_BUTTON } from '../logistics/shared';

export const TEAM_HREF = '/team';
export const INVITE_HREF = '/team/invite';
export const ONBOARDING_HREF = '/team/onboarding';
export const ROLES_HREF = '/team/roles';
export const APPROVALS_HREF = '/team/approvals';
export const ACCESS_REVIEW_HREF = '/team/access-review';
export const personHref = (id: string): string => `/team/people/${id}`;
export const roleHref = (slug: string): string => `${ROLES_HREF}/${slug}`;

export type TeamTab = 'people' | 'onboarding' | 'roles' | 'approvals' | 'access-review';

const TABS = [
  { id: 'people', label: 'People', href: TEAM_HREF },
  { id: 'onboarding', label: 'Onboarding', href: ONBOARDING_HREF },
  { id: 'roles', label: 'Roles & privileges', href: ROLES_HREF },
  { id: 'approvals', label: 'Approvals', href: APPROVALS_HREF },
  { id: 'access-review', label: 'Access review', href: ACCESS_REVIEW_HREF },
] as const;

export function TeamFrame({
  tab,
  title,
  description,
  actions,
  children,
}: {
  tab: TeamTab | null;
  title: string;
  description?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <ConsoleFrame
      current="team"
      title={title}
      {...(description === undefined ? {} : { description })}
      {...(actions === undefined ? {} : { actions })}
    >
      {tab !== null && <TabNav aria-label="Team & access" current={tab} items={TABS} />}
      <OfflineNotice />
      {children}
    </ConsoleFrame>
  );
}

export function InviteLink(): React.JSX.Element {
  return (
    <Link href={INVITE_HREF} className={LINK_BUTTON}>
      Invite a team member
    </Link>
  );
}

/**
 * What went wrong, in the words of what the person was doing. The platform's own refusals are plain
 * enough to name: a missing permission, a rule it enforces (two people, not oneself), a missing reason.
 */
export function failureText(error: unknown, what: string): string {
  const status = error instanceof ProblemError ? error.status : undefined;
  if (status === 403) {
    return `You cannot ${what}. Your role does not allow it, or the platform’s two-person rule does not: nobody approves their own request. Nothing was changed.`;
  }
  if (status === 404)
    return `We could not ${what}: the platform no longer has what you were acting on. Nothing was changed.`;
  if (status === 409) {
    return `We could not ${what}: it conflicts with something already in place (for example a pending invitation or a role already held). Nothing was changed.`;
  }
  if (status === 400 || status === 422) {
    return `The platform refused what was sent, so nothing was changed. Check the reason and the details and try again.`;
  }
  return `We could not ${what}. Nothing was changed; try again.`;
}

export function Failure({ error, what }: { error: unknown; what: string }): React.JSX.Element | null {
  if (error === null || error === undefined) return null;
  return (
    <Banner tone="risk" className="mt-[10px]">
      {failureText(error, what)}
    </Banner>
  );
}
