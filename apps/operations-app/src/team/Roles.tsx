'use client';

// OP-30, Roles & privileges — drawn from the platform's own role catalogue.
//
// The reference's roles (Case Officer, Finance Officer, Team Lead…) and its three levels (View, Act,
// Approve) are a design; the platform's roles are fourteen, named in the T-037 catalogue, and a
// permission is held or not (some only on a condition). So the page draws the fourteen roles and, for
// each area of the console, how many of its permissions a role holds. It does not say "View" or "Act":
// the catalogue does not grade a permission that way, and a guess would be wrong in both directions.
//
// "People in this role" is not drawn: nothing lists who holds a role.
import { Banner, Chip } from '@komtru/ui-kit';
import Link from 'next/link';
import { ROLES } from './catalogue';
import { DOMAINS, coverage, domainLabel, grantsOf, roleSlug } from './format';
import { InviteLink, TeamFrame, roleHref } from './shared';

function RoleList(): React.JSX.Element {
  return (
    <section
      aria-label="Roles"
      className="rounded-lg border border-solid border-border-hairline bg-surface-primary p-[16px]"
    >
      <h2 className="mb-[12px] text-[14px] font-semibold">Roles</h2>
      <ul className="m-0 list-none p-0">
        {ROLES.map((role) => (
          <li
            key={role.code}
            className="flex items-start justify-between gap-[10px] border-t border-solid border-border-hairline py-[10px] first:border-t-0"
          >
            <div>
              <Link href={roleHref(roleSlug(role.code))} className="text-[13px] font-semibold">
                {role.name}
              </Link>
              <div className="text-[12px] text-slate">{role.description}</div>
            </div>
            <div className="flex shrink-0 flex-col items-end gap-[4px] text-[11.5px] text-slate">
              <span className="font-mono">{grantsOf(role.code).length} permissions</span>
              {role.requiresDualApproval && (
                <Chip tone="awaiting" dot={false}>
                  Needs a second approver
                </Chip>
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Matrix(): React.JSX.Element {
  return (
    <section
      aria-label="Privileges by area"
      className="rounded-lg border border-solid border-border-hairline bg-surface-primary p-[16px]"
    >
      <h2 className="mb-[12px] text-[14px] font-semibold">Privileges by area</h2>
      <div className="overflow-x-auto">
        <table className="data-table min-w-[900px] text-[12px]">
          <caption className="sr-only">Permissions each role holds, by area</caption>
          <thead>
            <tr>
              <th scope="col">Area</th>
              {ROLES.map((role) => (
                <th key={role.code} scope="col" title={role.name}>
                  {role.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {DOMAINS.map((domain) => (
              <tr key={domain}>
                <th scope="row" className="text-left">
                  {domainLabel(domain)}
                </th>
                {ROLES.map((role) => {
                  const { held, total } = coverage(role.code, domain);
                  return (
                    <td key={role.code} className={held === 0 ? 'text-slate' : 'font-mono font-semibold'}>
                      {held === 0 ? '—' : `${String(held)}/${String(total)}`}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mb-0 mt-[10px] text-[11.5px] text-slate">
        <b>3/5</b> — the role holds three of the area’s five permissions. <b>—</b> — none. Open a role to see
        each permission and what it needs.
      </p>
    </section>
  );
}

export function Roles(): React.JSX.Element {
  return (
    <TeamFrame
      tab="roles"
      title="Roles & privileges"
      description="What each role can do in each area of the console, on one page."
      actions={<InviteLink />}
    >
      <Banner tone="info" className="mb-[14px]">
        A role says what someone works on. The platform has no tiers, so there is no second axis for how much
        they can decide; a few actions instead need a second person, which the roles marked below and the
        Approvals page show. Roles change with a platform release, not from this console.
      </Banner>
      <div className="grid gap-[14px]">
        <RoleList />
        <Matrix />
      </div>
    </TeamFrame>
  );
}
