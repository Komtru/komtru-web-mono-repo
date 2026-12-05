'use client';

// OP-68, Partner review: one logistics company, what it is, who works it and the two things a
// TrustOps operator may change about it.
//
// Two of the reference's four panels cannot be drawn. The **scorecard** measures on-time delivery,
// loss rate, claim settlement time and scan reliability, and the platform records none of them. The
// **claims** list needs a claims module, which does not exist either. The decision panel's three
// options (keep on watch, pause new Trades needing a second approver, return to approved) are a
// partner-watch lifecycle the backend has no states for: `PATCH /admin/logistics/companies/:id`
// takes a name and a status, and takes no reason, so there is no reason box here — a field whose
// value the platform would silently drop is worse than none.
import type { LogisticsMember } from '@komtru/api-client';
import { Banner, Button, Chip, EmptyState, Skeleton, TermList, TermRow, TextField } from '@komtru/ui-kit';
import type { DataColumn } from '@komtru/ui-kit';
import Link from 'next/link';
import { useState } from 'react';
import { ListStates } from '../identity/PeopleQueue';
import { Panel, SMALL } from '../identity/VerificationCase';
import {
  COMPANY_STATUS_LABELS,
  MEMBER_ROLE_LABELS,
  MEMBER_STATUS_LABELS,
  companyStatusTone,
  dayLabel,
  surfaceLabel,
} from './format';
import { logisticsCalls, useCompanyMembers, useLogisticsAction, useLogisticsCompany } from './hooks';
import {
  BackLink,
  COMPANIES_HREF,
  Failure,
  LINK_BUTTON,
  LogisticsFrame,
  companyPackagesHref,
} from './shared';

type Company = NonNullable<ReturnType<typeof useLogisticsCompany>['data']>;

const MEMBER_COLUMNS: DataColumn<LogisticsMember>[] = [
  {
    key: 'person',
    header: 'Person',
    render: (row) => (
      <>
        <b>{row.name ?? 'Not named yet'}</b>
        <div className="font-mono text-[11px] text-slate">{row.contactMasked ?? '—'}</div>
      </>
    ),
  },
  { key: 'role', header: 'Role', render: (row) => MEMBER_ROLE_LABELS[row.role] },
  { key: 'status', header: 'Status', render: (row) => MEMBER_STATUS_LABELS[row.status] },
  { key: 'invited', header: 'Invited', render: (row) => dayLabel(row.invitedAt) },
];

function Roster({ company }: { company: Company }): React.JSX.Element {
  const result = useCompanyMembers(company.id, true);
  return (
    <Panel heading="Roster">
      <p className="mb-[10px] text-[12.5px] text-slate">
        Read-only here. A company adds and removes its own people in the partner portal.
      </p>
      <ListStates
        result={result}
        caption="Roster"
        noun="the roster"
        emptyTitle={company.isDefault ? 'Park has no portal roster' : 'Nobody is on the roster yet'}
        emptyBody={
          company.isDefault
            ? 'Park is Komtru’s own hub network. Its agents work in the Park app, not the partner portal, so no partner account belongs to this company.'
            : 'The first point of contact has not accepted their invitation yet. Nobody can act for this company until one of them signs in.'
        }
        failedTitle="We could not load the roster"
        rows={result.rows}
        columns={MEMBER_COLUMNS}
        rowKey={(row) => row.id}
      />
    </Panel>
  );
}

/**
 * Rename, enable, disable — except for the default company, which has none of them (owner
 * decision, 2026-12-05).
 *
 * `PATCH /admin/logistics/companies/:id` refuses the default company with a 409, so a name box and
 * a Disable button here would exist only to come back refused. Park is pinned first on every
 * seller's ship step (design §7.1): taking it off is a platform change, reviewed, not one click by
 * whoever happens to hold `logistics.manage`.
 */
function Actions({ company }: { company: Company }): React.JSX.Element {
  if (company.isDefault) {
    return (
      <Panel heading="Actions">
        <Banner tone="info">
          This is Park, Komtru’s own hub network and the default company. It is offered first on every
          seller’s ship step, so it cannot be renamed or disabled from the console — Komtru would be taking
          its own delivery network out of the product for everybody at once. Changing Park is a platform
          change, not a console action.
        </Banner>
      </Panel>
    );
  }
  return <CompanyActions company={company} />;
}

function CompanyActions({ company }: { company: Company }): React.JSX.Element {
  const [name, setName] = useState(company.name);
  const rename = useLogisticsAction(logisticsCalls.update);
  const flip = useLogisticsAction(logisticsCalls.update);
  const trimmed = name.trim();
  const renameable = trimmed.length >= 2 && trimmed.length <= 120 && trimmed !== company.name;
  const disabling = company.status === 'ENABLED';

  return (
    <Panel heading="Actions">
      <TextField
        label="Company name"
        value={name}
        maxLength={120}
        onChange={(event) => setName(event.target.value)}
      />
      <Button
        type="button"
        variant="secondary"
        disabled={!renameable || rename.isPending}
        onClick={() => rename.mutate({ id: company.id, name: trimmed })}
        className={`${SMALL} mt-[8px]`}
      >
        Save the name
      </Button>
      <Failure error={rename.error} what="rename this company" />

      <p className="mt-[16px] text-[12.5px] text-slate">
        {disabling
          ? 'Disabling stops Komtru offering this company on the ship step. It is not a deletion: it keeps the packages it already has, and its couriers can still sign in to the portal and finish them.'
          : 'Enabling puts this company back on the ship step, so sellers can choose it again.'}
      </p>
      <Button
        type="button"
        disabled={flip.isPending}
        onClick={() => flip.mutate({ id: company.id, status: disabling ? 'DISABLED' : 'ENABLED' })}
        className={`${SMALL} mt-[10px]`}
      >
        {disabling ? 'Disable this company' : 'Enable this company'}
      </Button>
      <Failure error={flip.error} what="change this company’s status" />
    </Panel>
  );
}

function Detail({ company }: { company: Company }): React.JSX.Element {
  return (
    // `flex flex-col`, not a nested grid: an `auto` grid track never shrinks below its content's
    // min-content, so a column holding a `DataTable` (640px minimum) silently grows past its track
    // and the next column draws on top of it. The roster is that table, so it sits full width below
    // the two columns rather than inside one of them.
    <div className="grid gap-[14px]">
      <div className="grid gap-[14px] lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] lg:items-start">
        <div className="flex min-w-0 flex-col gap-[14px]">
          <Panel heading="Company">
            <div className="mb-[10px] flex flex-wrap gap-[8px]">
              <Chip tone={companyStatusTone(company.status)}>{COMPANY_STATUS_LABELS[company.status]}</Chip>
              {company.isDefault && (
                <Chip tone="verifying" dot={false}>
                  Default company
                </Chip>
              )}
            </div>
            <TermList>
              <TermRow label="Its people work in">{surfaceLabel(company)}</TermRow>
              <TermRow label="Added">{dayLabel(company.createdAt)}</TermRow>
              <TermRow label="Company id">
                <span className="font-mono text-[11px] break-all">{company.id}</span>
              </TermRow>
            </TermList>
            <Link
              href={companyPackagesHref(company.id)}
              aria-label="See this company’s packages"
              className={`${LINK_BUTTON} mt-[12px]`}
            >
              See this company’s packages
            </Link>
          </Panel>
          <Panel heading="Performance">
            <p className="text-[12.5px] text-slate">
              Komtru does not measure a company’s on-time rate, its lost-or-damaged rate, how fast it settles
              a claim or how reliable its scans are. Nothing is collected, so nothing is shown. Judge a
              company on its packages until that changes.
            </p>
          </Panel>
        </div>
        <Actions company={company} />
      </div>
      <Roster company={company} />
    </div>
  );
}

export function LogisticsCompanyDetail({ companyId }: { companyId: string }): React.JSX.Element {
  const query = useLogisticsCompany(companyId, true);
  const company = query.data ?? undefined;

  let body: React.ReactNode;
  if (query.isPending) {
    body = (
      <div role="status" aria-label="Loading the company" className="grid gap-[8px]">
        <Skeleton width="full" />
        <Skeleton width="w80" />
      </div>
    );
  } else if (query.isError) {
    body = (
      <EmptyState
        tone="error"
        title="We could not load this company"
        body="The companies did not load, so this one could not be found in them. Try again."
        action={
          <Button type="button" onClick={() => void query.refetch()} className={SMALL}>
            Try again
          </Button>
        }
      />
    );
  } else if (company === undefined) {
    body = (
      <EmptyState
        title="There is no such company"
        body="No logistics company has this id. The link may be wrong, or the company may never have existed."
      />
    );
  } else {
    body = <Detail company={company} />;
  }

  return (
    <LogisticsFrame
      tab="companies"
      title={company?.name ?? 'Company'}
      description="What this company is, who works it, and the two things TrustOps may change about it."
    >
      <BackLink href={COMPANIES_HREF} label="Courier companies" />
      {body}
    </LogisticsFrame>
  );
}
