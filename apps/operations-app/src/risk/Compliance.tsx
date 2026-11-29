'use client';

// OP-44 Compliance & legal (F-052): the restricted view for what carries a legal or regulatory obligation.
//
// Only the part the platform can serve is drawn: screening hits, which are matches of a person against a watchlist
// or blocklist entry. Data requests and legal requests belong to the compliance module (M15, T-104), which does
// not exist yet; the screen says so, and draws no row for them. Deviations are recorded in docs/ui-review/T-145/:
//   * no "Due" or "Owner" column: a screening hit has no clock or owner of its own, it points at the fraud case it
//     opened;
//   * the subject is masked to a reference and its last characters;
//   * the "Continue" and "Ask Legal" steps of a data request are not drawn, because there is no request to continue.
import type { ScreeningHit } from '@komtru/api-client';
import { Banner, Chip, EmptyState, TermList, TermRow, type DataColumn } from '@komtru/ui-kit';
import Link from 'next/link';
import { useState } from 'react';
import { ListStates } from '../identity/PeopleQueue';
import { Panel } from '../identity/VerificationCase';
import { useStaffViewer } from '../shell/viewer';
import { EFFECT_LABELS, KIND_LABELS, RISK_HREF, dayLabel, effectTone } from './format';
import { useScreeningHits } from './hooks';
import { LINK_BUTTON, RiskFrame } from './shared';

function Hits(): React.JSX.Element {
  const result = useScreeningHits(true);
  const [selected, setSelected] = useState<string | null>(null);
  const picked = result.rows.find((row) => row.code === selected) ?? result.rows[0];

  const columns: DataColumn<ScreeningHit>[] = [
    {
      key: 'case',
      header: 'Case',
      render: (row) => (
        <button
          type="button"
          aria-pressed={picked?.code === row.code}
          onClick={() => setSelected(row.code)}
          className="cursor-pointer border-none bg-transparent p-0 font-mono text-[12px] font-semibold text-midnight-text underline"
        >
          {row.code}
        </button>
      ),
    },
    {
      key: 'kind',
      header: 'Kind',
      render: () => (
        <Chip tone="verified" dot={false}>
          Screening hit
        </Chip>
      ),
    },
    {
      key: 'subject',
      header: 'Subject',
      render: (row) => <span className="font-mono text-[12px]">{row.subject}</span>,
    },
    { key: 'entry', header: 'Matched', render: (row) => `${KIND_LABELS[row.kind]}: ${row.entry}` },
    { key: 'at', header: 'Seen', render: (row) => <span className="text-[12px]">{dayLabel(row.at)}</span> },
  ];

  return (
    <>
      <Banner tone="warning" className="mb-[14px]">
        <b>Restricted.</b> Only named people can see these cases. They don’t appear in search.
      </Banner>
      {result.notYetAvailable.length > 0 && (
        <Banner tone="info" className="mb-[14px]">
          Data requests and legal requests are not on this page yet. They arrive with the compliance module,
          and nothing here is missing until then.
        </Banner>
      )}
      <div className="grid grid-cols-1 items-start gap-[16px] lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <div className="min-w-0">
          <ListStates
            result={result}
            caption="Screening hits"
            noun="the screening hits"
            emptyTitle="No screening hits"
            emptyBody="A hit appears here when a device or an account on a watchlist or blocklist is seen."
            failedTitle="We could not load the screening hits"
            rows={result.rows}
            columns={columns}
            rowKey={(row) => row.code}
          />
        </div>
        {picked !== undefined && (
          <Panel heading={`${picked.code} · Screening hit`}>
            <TermList aria-label={`${picked.code} details`}>
              <TermRow label="Matched">{`${KIND_LABELS[picked.kind]}: ${picked.entry}`}</TermRow>
              <TermRow label="Effect">
                <Chip tone={effectTone(picked.effect)}>{EFFECT_LABELS[picked.effect]}</Chip>
              </TermRow>
              <TermRow label="Subject">{picked.subject}</TermRow>
              <TermRow label="Seen">{dayLabel(picked.at)}</TermRow>
              <TermRow label="What happened">{picked.outcome}</TermRow>
            </TermList>
            <p className="mt-[8px] text-[11.5px] leading-[1.6] text-trust-gray">
              Why it is listed: {picked.reason}
            </p>
            <div className="mt-[14px]">
              <Link href={RISK_HREF} className={LINK_BUTTON}>
                Open the fraud queue
              </Link>
            </div>
            <p className="mt-[8px] text-[11.5px] leading-[1.6] text-trust-gray">
              Handled under the data-protection rules; every look is logged.
            </p>
          </Panel>
        )}
      </div>
    </>
  );
}

export function Compliance(): React.JSX.Element {
  const { permissions } = useStaffViewer();
  const allowed = permissions.has('compliance.view');
  return (
    <RiskFrame
      view="compliance"
      title="Compliance & legal"
      description="Cases with a legal or regulatory obligation."
    >
      {allowed ? (
        <Hits />
      ) : (
        <EmptyState
          title="Compliance is not part of your role"
          body="Only the people named for it can see these cases. If you need them, ask your team lead to review your access."
        />
      )}
    </RiskFrame>
  );
}
