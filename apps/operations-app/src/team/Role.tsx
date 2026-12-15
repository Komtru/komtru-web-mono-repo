'use client';

// OP-31, one role in full — from the platform's role catalogue.
//
// Drawn: what the role does (its description), each permission it holds grouped by area with what that
// permission is and whether it needs a condition, the console sections it opens (the same rule as the
// sidebar), and whether granting it needs two people. Not drawn, because nothing backs it: a monetary
// limit per role ("up to ₦1,000,000"), what a role "sees" beyond the sections it opens, the list of
// people who hold it, and "Change role privileges" — a role is defined in the catalogue and changes with
// a release, so a button that implied otherwise would be a lie.
import { Banner, Chip, EmptyState } from '@komtru/ui-kit';
import Link from 'next/link';
import { PERMISSIONS } from './catalogue';
import { DOMAINS, domainLabel, domainOf, grantLabel, grantsOf, roleBySlug } from './format';
import { sectionsFor } from '../shell/nav';
import { permissionSet } from '../shell/permissions';
import { BackLink, ROLES_HREF, TEAM_HREF, TeamFrame } from './shared';

const PANEL = 'rounded-lg border border-solid border-border-hairline bg-surface-primary p-[16px]';

export function RoleDetail({ slug }: { slug: string }): React.JSX.Element {
  const role = roleBySlug(slug);
  if (role === undefined) {
    return (
      <TeamFrame tab={null} title="Role">
        <BackLink href={ROLES_HREF} label="Roles & privileges" />
        <EmptyState
          title="No such role"
          body="The platform has no role by that name. Pick one from the list."
        />
      </TeamFrame>
    );
  }
  const grants = grantsOf(role.code);
  const opens = sectionsFor(permissionSet(grants.map((grant) => grant.code)));
  const describe = new Map(PERMISSIONS.map((permission) => [permission.code, permission]));
  const conditional = grants.filter((grant) => grant.grant !== 'ALLOW');

  return (
    <TeamFrame tab={null} title={role.name} description={role.description}>
      <BackLink href={ROLES_HREF} label="Roles & privileges" />
      {role.requiresDualApproval && (
        <Banner tone="info" className="mb-[14px]">
          Granting this role needs a second approver. The request waits in Approvals until a permission holder
          approves it — which may be whoever asked.
        </Banner>
      )}
      <div className="grid gap-[14px] lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] lg:items-start">
        <section aria-label="What it can do" className={PANEL}>
          <h2 className="mb-[12px] text-[14px] font-semibold">What it can do</h2>
          {grants.length === 0 ? (
            <p className="m-0 text-[12.5px] text-slate">This role holds no permissions.</p>
          ) : (
            DOMAINS.map((domain) => {
              const inArea = grants.filter((grant) => domainOf(grant.code) === domain);
              if (inArea.length === 0) return null;
              return (
                <div key={domain} className="mb-[12px]">
                  <h3 className="mb-[4px] text-[12px] font-semibold uppercase tracking-[.05em] text-slate">
                    {domainLabel(domain)}
                  </h3>
                  <ul className="m-0 list-none p-0 text-[12.5px]">
                    {inArea.map((grant) => (
                      <li
                        key={grant.code}
                        className="flex justify-between gap-[10px] border-t border-solid border-border-hairline py-[6px]"
                      >
                        <span>
                          {describe.get(grant.code)?.description}
                          <span className="block font-mono text-[11px] text-slate">{grant.code}</span>
                        </span>
                        <span className="shrink-0 text-right text-[11.5px] text-slate">
                          {grant.grant === 'ALLOW' ? (
                            'Allowed'
                          ) : (
                            <Chip tone="awaiting" dot={false}>
                              {grantLabel(grant.grant)}
                            </Chip>
                          )}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })
          )}
        </section>
        <div className="grid gap-[14px]">
          <section aria-label="Limits" className={PANEL}>
            <h2 className="mb-[8px] text-[14px] font-semibold">Limits</h2>
            {conditional.length === 0 ? (
              <p className="m-0 text-[12.5px] text-slate">
                Nothing this role holds depends on a further condition.
              </p>
            ) : (
              <ul className="m-0 list-none p-0 text-[12.5px]">
                {conditional.map((grant) => (
                  <li
                    key={grant.code}
                    className="border-t border-solid border-border-hairline py-[6px] first:border-t-0"
                  >
                    <span className="font-mono text-[11px] text-slate">{grant.code}</span>
                    <div>{grantLabel(grant.grant)}</div>
                  </li>
                ))}
              </ul>
            )}
            <p className="mb-0 mt-[8px] text-[11.5px] text-slate">
              The platform sets no monetary limit on a role; amount thresholds are not part of the role.
            </p>
          </section>
          <section aria-label="What they see" className={PANEL}>
            <h2 className="mb-[8px] text-[14px] font-semibold">What they see</h2>
            {opens.length === 0 ? (
              <p className="m-0 text-[12.5px] text-slate">No section of the console opens for this role.</p>
            ) : (
              <ul className="m-0 flex list-none flex-wrap gap-[6px] p-0">
                {opens.map((section) => (
                  <li key={section.id}>
                    <Chip tone="protected" dot={false}>
                      {section.label}
                    </Chip>
                  </li>
                ))}
              </ul>
            )}
            <p className="mb-0 mt-[8px] text-[11.5px] text-slate">
              The left pane shows a section only when the role holds one of its permissions.
            </p>
          </section>
          <section aria-label="Who holds it" className={PANEL}>
            <h2 className="mb-[8px] text-[14px] font-semibold">Who holds it</h2>
            <p className="m-0 text-[12.5px] text-slate">
              The platform does not list who holds a role. To give or take this role away, find the person in{' '}
              <Link href={TEAM_HREF} className="underline">
                People
              </Link>{' '}
              and open them.
            </p>
            <p className="mb-0 mt-[8px] text-[11.5px] text-slate">
              A role changes with a platform release, so there is no “Change role privileges” here.
            </p>
          </section>
        </div>
      </div>
    </TeamFrame>
  );
}
