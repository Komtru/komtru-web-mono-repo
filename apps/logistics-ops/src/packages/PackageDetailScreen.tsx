'use client';

import { ProblemError, type LogisticsMe, type LogisticsPackageDetail } from '@komtru/api-client';
import {
  Banner,
  Button,
  Card,
  Chip,
  EmptyState,
  OfflineBanner,
  SectionLabel,
  TermList,
  TermRow,
  Timeline,
} from '@komtru/ui-kit';
import Link from 'next/link';
import { useState } from 'react';
import { AdvanceAction, RequestDecision } from './actions';
import { ContactReveal } from './contact';
import { usePackageDetail } from './hooks';
import { usePackagesLive } from './live';
import { useOnline } from './online';
import {
  STATUS_CHIP,
  STATUS_LABEL,
  addressLines,
  contactStepFor,
  formatStamp,
  historyEvents,
  isTerminal,
  pipelineStages,
  placeSummary,
  type Notice,
  type Stage,
} from './pipeline';

export interface PackageDetailScreenProps {
  me: LogisticsMe;
  id: string;
}

/**
 * One package: where it is on the line, everything that has happened to it, and the single step it
 * may take next.
 *
 * The step is **named**, not inferred — `POST …/advance` takes the stage it is being moved to — so a
 * screen that has drifted a stage behind is answered with a 409 and told what the package actually
 * is, instead of silently moving a package the person was not looking at.
 *
 * What it shows of the two people depends on the stage, and the screen says which (owner decision,
 * 2026-12-05): the city at each end and the item size while the job is only requested, the two
 * addresses, a short item description and each party's first name once it has been accepted. A
 * phone number is never on this screen at rest — it is asked for, one step at a time, by
 * `ContactReveal`.
 */
export function PackageDetailScreen({ me, id }: PackageDetailScreenProps): React.JSX.Element {
  const query = usePackageDetail(id);
  const online = useOnline();
  const [notice, setNotice] = useState<Notice | null>(null);
  usePackagesLive(me.company.id);

  const missing = query.error instanceof ProblemError && query.error.status === 404;

  return (
    <div className="max-w-[760px]">
      {!online && (
        <OfflineBanner title="You’re offline">
          Showing this package as it was — it refreshes itself once you’re back. An action will not go through
          until then, and trying again afterwards is safe: it cannot move it twice.
        </OfflineBanner>
      )}
      {notice !== null && (
        <Banner tone={notice.tone} title={notice.title}>
          {notice.body}
        </Banner>
      )}

      {query.isPending ? (
        <p role="status" className="text-[12px] text-slate">
          Loading this package…
        </p>
      ) : missing ? (
        // 404 is the answer for another company's package too, and deliberately the same one: the
        // endpoint is not an existence oracle. So is this screen.
        <EmptyState
          title="That package is not here"
          body="It is not one of your company’s packages, or it never existed."
          action={
            <Button asChild>
              <Link href="/packages">Back to packages</Link>
            </Button>
          }
        />
      ) : query.isError ? (
        <EmptyState
          tone="error"
          title="We could not load this package"
          body="Check your connection and try again."
          action={
            <Button
              type="button"
              onClick={() => {
                void query.refetch();
              }}
            >
              Try again
            </Button>
          }
        />
      ) : (
        <Loaded item={query.data} me={me} onNotice={setNotice} />
      )}
    </div>
  );
}

function Loaded({
  item,
  me,
  onNotice,
}: {
  item: LogisticsPackageDetail;
  me: LogisticsMe;
  onNotice: (notice: Notice | null) => void;
}): React.JSX.Element {
  const companyDisabled = me.company.status === 'DISABLED';
  const stages = pipelineStages(item);
  const finished = isTerminal(item.status);
  const working = item.disclosure === 'WORKING';
  const contactStep = contactStepFor(item.status);

  return (
    <>
      <Card className="mb-[14px]">
        <div className="flex flex-wrap items-center gap-[12px]">
          <h2 className="m-0 flex-1 font-mono text-[16px] font-semibold text-midnight-text">
            {item.tradeCode}
          </h2>
          <Chip tone={STATUS_CHIP[item.status]}>{STATUS_LABEL[item.status]}</Chip>
        </div>
        <p className="m-0 mt-[8px] text-[12px] leading-[1.5] text-slate">
          {working
            ? 'You have this job, so Komtru shows you what you need to run it: both addresses, what the parcel is, and each person’s first name. Their phone number appears when you are at that step, and not before.'
            : 'While a job is only requested, Komtru shows the towns it runs between and how big the parcel is. The addresses and the people appear the moment you accept it.'}
        </p>
      </Card>

      <SectionLabel>The journey</SectionLabel>
      <Card className="mb-[14px]">
        <div className="grid gap-[14px] md:grid-cols-2">
          <Leg heading="Collect from" place={item.pickup} working={working} />
          <Leg heading="Deliver to" place={item.delivery} working={working} />
        </div>
        <TermList aria-label="The parcel" className="mt-[14px]">
          <TermRow label="Item size">{item.item.size ?? 'Not given'}</TermRow>
          {working && <TermRow label="What it is">{item.item.description ?? 'Not given'}</TermRow>}
        </TermList>
        {contactStep !== null && !companyDisabled && (
          <ContactReveal id={item.id} step={contactStep} onNotice={onNotice} />
        )}
      </Card>

      <SectionLabel>Pipeline</SectionLabel>
      <Card className="mb-[14px]">
        <ol aria-label="Pipeline" className="m-0 list-none p-0">
          {stages.map((stage) => (
            <PipelineStep key={stage.status} stage={stage} />
          ))}
        </ol>
      </Card>

      {item.status === 'REJECTED' && (
        <Banner
          tone="warning"
          title={`Refused${item.rejectedAt === null ? '' : ` on ${formatStamp(item.rejectedAt)}`}`}
        >
          {item.rejectionReason ?? 'No reason was recorded.'}
        </Banner>
      )}

      <SectionLabel>Facts</SectionLabel>
      <Card className="mb-[14px]">
        <TermList aria-label="Package facts">
          <TermRow label="Trade code">
            <span className="font-mono">{item.tradeCode}</span>
          </TermRow>
          <TermRow label="Carried by">{item.companyName}</TermRow>
          <TermRow label="Requested">{formatStamp(item.requestedAt)}</TermRow>
          {item.trackingNumber !== null && (
            <TermRow label="Tracking number">
              <span className="font-mono">{item.trackingNumber}</span>
            </TermRow>
          )}
        </TermList>
      </Card>

      <SectionLabel>What happens next</SectionLabel>
      <Card className="mb-[14px]">
        {finished ? (
          <p className="m-0 text-[12.5px] leading-[1.5] text-slate">
            This package is {STATUS_LABEL[item.status].toLowerCase()}, which is the end of it — nothing else
            can be recorded against it.
          </p>
        ) : companyDisabled ? (
          <p className="m-0 text-[12.5px] leading-[1.5] text-slate">
            Nothing can be recorded against a package while your company is disabled. Contact Komtru support
            to have it enabled again.
          </p>
        ) : item.status === 'REQUESTED' ? (
          <RequestDecision item={item} onNotice={onNotice} />
        ) : (
          <AdvanceAction item={item} onNotice={onNotice} />
        )}
      </Card>

      <Timeline heading="History" events={historyEvents(item.history)} empty="Nothing yet." />
    </>
  );
}

/**
 * One end of the journey. On the board it is the town and nothing else, and it says so — a blank
 * where an address will be is how a courier concludes the portal is broken.
 */
function Leg({
  heading,
  place,
  working,
}: {
  heading: string;
  place: LogisticsPackageDetail['pickup'];
  working: boolean;
}): React.JSX.Element {
  const lines = addressLines(place);
  return (
    <div>
      <p className="m-0 text-[11px] font-semibold uppercase tracking-[0.06em] text-slate">{heading}</p>
      {working ? (
        <>
          <p className="m-0 mt-[4px] text-[13px] leading-[1.5] text-midnight-text">
            {lines.length > 0 ? lines.join(', ') : 'No address on this trade'}
          </p>
          <p className="m-0 mt-[2px] text-[12px] text-slate">{place.firstName ?? 'No name given'}</p>
        </>
      ) : (
        <>
          <p className="m-0 mt-[4px] text-[13px] leading-[1.5] text-midnight-text">
            {placeSummary(place) ?? 'Not given'}
          </p>
          <p className="m-0 mt-[2px] text-[12px] text-slate">Full address on accept</p>
        </>
      )}
    </div>
  );
}

const STEP_DOT: Record<Stage['state'], string> = {
  done: 'border-trust-emerald bg-trust-emerald',
  current: 'border-trust-indigo bg-trust-indigo',
  ahead: 'border-border-hairline bg-surface-secondary',
};

function PipelineStep({ stage }: { stage: Stage }): React.JSX.Element {
  return (
    <li
      {...(stage.state === 'current' ? { 'aria-current': 'step' as const } : {})}
      className="flex items-center gap-[10px] border-b border-solid border-border-hairline py-[9px] last:border-b-0"
    >
      <span
        aria-hidden
        className={`h-[9px] w-[9px] shrink-0 rounded-[50%] border-[1.5px] border-solid ${STEP_DOT[stage.state]}`}
      />
      <span
        className={`flex-1 text-[12.5px] ${stage.state === 'ahead' ? 'text-slate' : 'font-semibold text-midnight-text'}`}
      >
        {stage.label}
      </span>
      <span className="text-[11.5px] text-slate">
        {stage.at === null ? 'Not yet' : formatStamp(stage.at)}
      </span>
    </li>
  );
}
