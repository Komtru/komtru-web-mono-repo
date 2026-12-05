'use client';

// One package, opened from the Packages tab: where it is on m2 §6's line, and every move that got
// it there.
//
// **The payload carries no address, no item and no party.** A courier obviously has a pickup address
// in the real world, but what a third-party company may be shown of a buyer and a seller is a
// disclosure nobody has written down, so the contract stops at the trade code (api-client's
// `logisticsPackageSchema` says so, and it is parked for the owner). The Trade link is therefore the
// only road to who and what; this screen does not guess at the rest.
import { ProblemError, type LogisticsPackageDetail as PackageDetail } from '@komtru/api-client';
import { PACKAGE_PIPELINE, type PackageStatus } from '@komtru/shared-types';
import { Banner, Button, Chip, EmptyState, Skeleton, TermList, TermRow, Timeline } from '@komtru/ui-kit';
import Link from 'next/link';
import { whenLabel } from '../cases/format';
import { Panel, SMALL } from '../identity/VerificationCase';
import { PACKAGE_STATUS_LABELS, packageStatusTone } from './format';
import { useAdminPackage } from './hooks';
import { BackLink, LogisticsFrame, PACKAGES_HREF } from './shared';

/** When each stage of the line happened, from the stamps the payload carries. */
const reachedAt = (item: PackageDetail, status: PackageStatus): string | null => {
  switch (status) {
    case 'REQUESTED':
      return item.requestedAt;
    case 'ACCEPTED':
      return item.acceptedAt;
    case 'REJECTED':
      return item.rejectedAt;
    case 'PICKED_UP':
      return item.pickedUpAt;
    case 'PACKAGED':
      return item.packagedAt;
    case 'SHIPPED':
      return item.shippedAt;
    case 'DELIVERED':
      return item.deliveredAt;
  }
};

function Line({ item }: { item: PackageDetail }): React.JSX.Element {
  if (item.status === 'REJECTED') {
    return (
      <Panel heading="Where it is">
        <p className="text-[12.5px]">
          This package left the line: {item.companyName} refused it
          {item.rejectedAt === null ? '' : ` on ${whenLabel(item.rejectedAt)}`}. A refusal is terminal — the
          seller picks another way to ship, and that is a new package.
        </p>
        {item.rejectionReason !== null && (
          <p className="mt-[8px] text-[12.5px] text-slate">
            {item.companyName} said: “{item.rejectionReason}”
          </p>
        )}
      </Panel>
    );
  }
  return (
    <Panel heading="Where it is">
      <ol className="m-0 list-none p-0">
        {PACKAGE_PIPELINE.map((stage) => {
          const at = reachedAt(item, stage);
          const current = stage === item.status;
          return (
            <li
              key={stage}
              {...(current ? { 'aria-current': 'step' as const } : {})}
              className="border-t border-solid border-border-hairline py-[8px] text-[12.5px] first:border-t-0"
            >
              <b className={at === null ? 'text-slate' : undefined}>{PACKAGE_STATUS_LABELS[stage]}</b>
              <span className="text-slate">
                {' '}
                · {at === null ? 'not yet' : whenLabel(at)}
                {current ? ' · where it is now' : ''}
              </span>
            </li>
          );
        })}
      </ol>
    </Panel>
  );
}

function Detail({ item }: { item: PackageDetail }): React.JSX.Element {
  return (
    <div className="grid gap-[14px] lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] lg:items-start">
      <div className="flex min-w-0 flex-col gap-[14px]">
        <Panel heading="Package">
          <div className="mb-[10px]">
            <Chip tone={packageStatusTone(item.status)}>{PACKAGE_STATUS_LABELS[item.status]}</Chip>
          </div>
          <TermList>
            <TermRow label="Trade">
              <Link
                href={`/trades/${encodeURIComponent(item.tradeCode)}`}
                className="font-mono text-trust-indigo underline"
              >
                {item.tradeCode}
              </Link>
            </TermRow>
            <TermRow label="Company">{item.companyName}</TermRow>
            <TermRow label="Tracking number">
              {item.trackingNumber === null ? (
                'Not given yet'
              ) : (
                <span className="font-mono">{item.trackingNumber}</span>
              )}
            </TermRow>
            <TermRow label="Courier handling it">
              {item.assignedOperatorId === null ? (
                'Nobody yet'
              ) : (
                <span className="font-mono text-[11px] break-all">{item.assignedOperatorId}</span>
              )}
            </TermRow>
            <TermRow label="Requested">{whenLabel(item.requestedAt)}</TermRow>
            <TermRow label="Last moved">{whenLabel(item.updatedAt)}</TermRow>
          </TermList>
          <p className="mt-[12px] text-[12px] text-slate">
            A package carries no address, no item and neither party’s name: open the Trade for those.
          </p>
        </Panel>
        <Line item={item} />
      </div>
      <div className="flex min-w-0 flex-col gap-[14px]">
        <Timeline
          heading="Status history"
          events={item.history.map((event) => ({
            id: event.id,
            title: PACKAGE_STATUS_LABELS[event.toStatus],
            // A refusal's note *is* `rejectionReason`, and "Where it is" already quotes it in full.
            // Repeating it here would read as two refusals rather than one.
            detail: [whenLabel(event.createdAt), event.note === item.rejectionReason ? null : event.note]
              .filter((part) => part !== null)
              .join(' · '),
          }))}
          empty="Nothing has been recorded against this package yet."
          footer={
            <p className="text-[11.5px] text-slate">
              Append-only. A correction is another line here, never an edit to one above.
            </p>
          }
        />
        <Banner tone="info">
          This console reads the pipeline. Accepting, refusing and advancing a package is the courier
          company’s own job, in its own portal — there is no staff route that moves one.
        </Banner>
      </div>
    </div>
  );
}

export function LogisticsPackageDetail({ packageId }: { packageId: string }): React.JSX.Element {
  const query = useAdminPackage(packageId, true);
  const item = query.data;

  let body: React.ReactNode;
  if (query.isPending) {
    body = (
      <div role="status" aria-label="Loading the package" className="grid gap-[8px]">
        <Skeleton width="full" />
        <Skeleton width="w80" />
      </div>
    );
  } else if (item === undefined) {
    const missing = query.error instanceof ProblemError && query.error.status === 404;
    body = (
      <EmptyState
        tone="error"
        title={missing ? 'There is no such package' : 'We could not load this package'}
        body={missing ? 'The link may be wrong.' : 'The package did not load. Try again.'}
        action={
          missing ? undefined : (
            <Button type="button" onClick={() => void query.refetch()} className={SMALL}>
              Try again
            </Button>
          )
        }
      />
    );
  } else {
    body = <Detail item={item} />;
  }

  return (
    <LogisticsFrame
      tab="packages"
      title={item === undefined ? 'Package' : item.tradeCode}
      description="Where this shipment is on the line, and every move that got it there."
    >
      <BackLink href={PACKAGES_HREF} label="Packages" />
      {body}
    </LogisticsFrame>
  );
}
