'use client';

// The Packages tab (m2 §9) in OP-51's shape: every company's in-flight shipments in one list, with
// the filters the staff endpoint takes — stage, company and the window it was requested in.
//
// OP-51 draws *courier claims*: a lost or damaged parcel, what it was worth, a claim filed with the
// courier and a refund from protected funds. There is no claims module anywhere in the platform, so
// that screen's content does not exist. This is the list the same section needs today, in the same
// layout language, and the ui-review record says so rather than scoring a screen that was not built.
//
// **Read-only, on purpose.** Accepting, refusing and advancing a package is the courier's job in its
// own portal (m2 §1 and §9); the staff surface has no route that moves one, and none is drawn here.
import type { LogisticsPackage } from '@komtru/api-client';
import { PACKAGE_STATUSES, type PackageStatus } from '@komtru/shared-types';
import { Chip, FilterBar, Select, TextField, type DataColumn } from '@komtru/ui-kit';
import Link from 'next/link';
import { useState } from 'react';
import { whenLabel } from '../cases/format';
import { ListStates } from '../identity/PeopleQueue';
import { PACKAGE_STATUS_LABELS, dayEnd, dayStart, packageStatusTone } from './format';
import { useAdminPackages, useLogisticsCompanies } from './hooks';
import { LINK_BUTTON, LogisticsFrame, packageHref } from './shared';

const COLUMNS: DataColumn<LogisticsPackage>[] = [
  {
    key: 'trade',
    header: 'Trade',
    render: (row) => <b className="font-mono text-[12px]">{row.tradeCode}</b>,
  },
  { key: 'company', header: 'Company', render: (row) => row.companyName },
  {
    key: 'stage',
    header: 'Stage',
    render: (row) => <Chip tone={packageStatusTone(row.status)}>{PACKAGE_STATUS_LABELS[row.status]}</Chip>,
  },
  { key: 'requested', header: 'Requested', render: (row) => whenLabel(row.requestedAt) },
  { key: 'moved', header: 'Last moved', render: (row) => whenLabel(row.updatedAt) },
  {
    key: 'tracking',
    header: 'Tracking',
    render: (row) =>
      row.trackingNumber === null ? (
        <span className="text-slate">—</span>
      ) : (
        <span className="font-mono text-[12px]">{row.trackingNumber}</span>
      ),
  },
  {
    key: 'open',
    header: 'Action',
    render: (row) => (
      <Link href={packageHref(row.id)} aria-label={`Open ${row.tradeCode}`} className={LINK_BUTTON}>
        Open
      </Link>
    ),
  },
];

function Packages({ companyId: initialCompany }: { companyId: string }): React.JSX.Element {
  const [status, setStatus] = useState<PackageStatus | ''>('');
  const [companyId, setCompanyId] = useState(initialCompany);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');

  const companies = useLogisticsCompanies('', true);
  const result = useAdminPackages(
    {
      status,
      companyId,
      requestedFrom: from === '' ? '' : dayStart(from),
      requestedTo: to === '' ? '' : dayEnd(to),
    },
    true,
  );
  const filtered = status !== '' || companyId !== '' || from !== '' || to !== '';

  return (
    <>
      <FilterBar label="Filter">
        <Select
          label="Stage"
          value={status}
          onChange={(event) => setStatus(event.target.value as PackageStatus | '')}
          options={[
            { value: '', label: 'Any stage' },
            ...PACKAGE_STATUSES.map((value) => ({ value, label: PACKAGE_STATUS_LABELS[value] })),
          ]}
        />
        <Select
          label="Company"
          value={companyId}
          onChange={(event) => setCompanyId(event.target.value)}
          options={[
            { value: '', label: 'Any company' },
            ...companies.rows.map((company) => ({ value: company.id, label: company.name })),
          ]}
        />
        <TextField
          label="Requested from"
          type="date"
          value={from}
          onChange={(event) => setFrom(event.target.value)}
        />
        <TextField
          label="Requested to"
          type="date"
          value={to}
          onChange={(event) => setTo(event.target.value)}
        />
      </FilterBar>
      <ListStates
        result={result}
        caption="Packages"
        noun="the packages"
        emptyTitle="No package here"
        emptyBody={
          filtered
            ? 'No package matches these filters.'
            : 'No seller has asked a logistics company to carry a Trade yet. A package appears here the moment one does.'
        }
        failedTitle="We could not load the packages"
        rows={result.rows}
        columns={COLUMNS}
        rowKey={(row) => row.id}
      />
    </>
  );
}

export function LogisticsPackages({ companyId = '' }: { companyId?: string }): React.JSX.Element {
  return (
    <LogisticsFrame
      tab="packages"
      title="Packages"
      description="Every shipment every company is carrying, for support. Moving a package is the company’s own job, in its portal."
    >
      <Packages companyId={companyId} />
    </LogisticsFrame>
  );
}
