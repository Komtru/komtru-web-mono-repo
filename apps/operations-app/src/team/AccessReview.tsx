'use client';

// OP-32, Access review — not available, and drawn as exactly that.
//
// The reference is a quarterly campaign: every person, their role and tier, when they last used their
// access, a "dormant" flag, a Keep or Remove decision per row and a "Submit for sign-off". The
// platform records none of it: no list of who holds which role, no last-used time, no review to open,
// decide or submit. A table of three invented people with working-looking Keep and Remove buttons would
// be worse than this page, so this page says what is missing and points at what does exist today.
//
// What a reviewer *can* do with the platform as it is: open any person and take a role away (with a
// reason, which is logged), and see which roles can change other people's access — drawn below from the
// role catalogue, since those are the ones a review should look at hardest.
import { EmptyState } from '@komtru/ui-kit';
import Link from 'next/link';
import { GRANTS, ROLES } from './catalogue';
import { roleSlug } from './format';
import { LINK_BUTTON, ROLES_HREF, TEAM_HREF, TeamFrame, roleHref } from './shared';

/** The permissions that let a role change who else may do what. */
export const ACCESS_CHANGING = ['role.grant', 'role.revoke', 'user.impersonate'] as const;

export function AccessReview(): React.JSX.Element {
  const rows = ROLES.map((role) => ({
    role,
    held: ACCESS_CHANGING.filter((code) => GRANTS[role.code][code] !== undefined),
  })).filter((row) => row.held.length > 0);

  return (
    <TeamFrame
      tab="access-review"
      title="Access review"
      description="A regular check that each person still needs their access, and that dormant access stands out."
    >
      <EmptyState
        title="Access review is not available yet"
        body="The platform does not record who holds which role, when they last used it, or a review to confirm. Until it does there is nothing to confirm here, and a list of people on this page would be made up."
        action={
          <Link href={TEAM_HREF} className={LINK_BUTTON}>
            Find a person to review
          </Link>
        }
        secondaryAction={
          <Link href={ROLES_HREF} className={LINK_BUTTON}>
            Roles &amp; privileges
          </Link>
        }
      />
      <section
        aria-label="Roles that can change access"
        className="mt-[14px] rounded-lg border border-solid border-border-hairline bg-surface-primary p-[16px]"
      >
        <h2 className="mb-[8px] text-[14px] font-semibold">Roles that can change other people’s access</h2>
        <p className="mt-0 text-[12.5px] text-slate">
          Where a review should look hardest: these roles can give or take roles away, or view the product as
          someone else.
        </p>
        <ul className="m-0 list-none p-0 text-[12.5px]">
          {rows.map(({ role, held }) => (
            <li
              key={role.code}
              className="flex justify-between gap-[10px] border-t border-solid border-border-hairline py-[7px]"
            >
              <Link href={roleHref(roleSlug(role.code))} className="font-semibold">
                {role.name}
              </Link>
              <span className="font-mono text-[11.5px] text-slate">{held.join(', ')}</span>
            </li>
          ))}
        </ul>
      </section>
    </TeamFrame>
  );
}
