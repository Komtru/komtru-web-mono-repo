'use client';

// OP-67, Courier partners: every logistics company Komtru ships through, with what it is and whether
// a seller can choose it today.
//
// The reference judges a partner on delivery performance — on-time rate, loss rate, how fast claims
// settle, how reliable its scans are — and none of that is measured anywhere in the platform. Those
// four columns and two of the four stat cards are therefore not drawn; inventing them would be
// inventing the numbers. What is real is the company, its status, who works it and when it joined.
import type { LogisticsCompany } from '@komtru/api-client';
import { Chip, FilterBar, KpiCard, Select, type DataColumn } from '@komtru/ui-kit';
import Link from 'next/link';
import { useState } from 'react';
import { ListStates } from '../identity/PeopleQueue';
import { COMPANY_STATUS_LABELS, companyStatusTone, dayLabel, surfaceLabel } from './format';
import { useCompanyCount, useLogisticsCompanies, type CompanyStatus } from './hooks';
import { LINK_BUTTON, LogisticsFrame, ONBOARD_HREF, companyHref } from './shared';

function Glance(): React.JSX.Element {
  const all = useCompanyCount('', true);
  const enabled = useCompanyCount('ENABLED', true);
  const disabled = useCompanyCount('DISABLED', true);
  const show = (value: number | undefined): string => (value === undefined ? '—' : String(value));
  return (
    <section aria-label="Courier companies at a glance" className="mb-[16px] grid gap-[12px] sm:grid-cols-3">
      <KpiCard label="Companies" value={show(all)} trend={{ text: 'Park and every partner' }} />
      <KpiCard
        label="Enabled"
        value={show(enabled)}
        trend={{ text: 'Offered on the ship step', tone: 'up' }}
      />
      <KpiCard
        label="Disabled"
        value={show(disabled)}
        trend={{ text: 'Not offered for new shipments', tone: 'flag' }}
      />
    </section>
  );
}

function Companies(): React.JSX.Element {
  const [status, setStatus] = useState<CompanyStatus | ''>('');
  const result = useLogisticsCompanies(status, true);

  const columns: DataColumn<LogisticsCompany>[] = [
    {
      key: 'company',
      header: 'Company',
      render: (row) => (
        <>
          <b>{row.name}</b>
          {row.isDefault && <div className="text-[11px] text-slate">Komtru’s own Park network</div>}
        </>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => <Chip tone={companyStatusTone(row.status)}>{COMPANY_STATUS_LABELS[row.status]}</Chip>,
    },
    { key: 'surface', header: 'Its people work in', render: (row) => surfaceLabel(row) },
    { key: 'added', header: 'Added', render: (row) => dayLabel(row.createdAt) },
    {
      key: 'open',
      header: 'Action',
      render: (row) => (
        <Link href={companyHref(row.id)} aria-label={`Review ${row.name}`} className={LINK_BUTTON}>
          Review
        </Link>
      ),
    },
  ];

  return (
    <>
      <Glance />
      <FilterBar label="Filter">
        <Select
          label="Status"
          value={status}
          onChange={(event) => setStatus(event.target.value as CompanyStatus | '')}
          options={[
            { value: '', label: 'Any status' },
            ...Object.entries(COMPANY_STATUS_LABELS).map(([value, label]) => ({ value, label })),
          ]}
        />
      </FilterBar>
      <ListStates
        result={result}
        caption="Courier companies"
        noun="the courier companies"
        emptyTitle="No company here"
        emptyBody={
          status === ''
            ? 'No logistics company has been onboarded yet. Onboard one and it can carry Trades as soon as its first contact signs in.'
            : 'No company has this status.'
        }
        failedTitle="We could not load the companies"
        rows={result.rows}
        columns={columns}
        rowKey={(row) => row.id}
      />
    </>
  );
}

export function LogisticsCompanies(): React.JSX.Element {
  return (
    <LogisticsFrame
      tab="companies"
      title="Courier companies"
      description="An enabled company is offered to sellers on a Trade’s ship step. A disabled one is not offered for anything new; it keeps the packages it already holds and its couriers can still sign in."
      actions={
        <Link href={ONBOARD_HREF} className={LINK_BUTTON}>
          Onboard a company
        </Link>
      }
    >
      <Companies />
    </LogisticsFrame>
  );
}
