'use client';

import type { ParkApplication } from '@komtru/api-client';
import { useMyParkApplication } from '@komtru/api-client/react';
import {
  Banner,
  Button,
  Chip,
  EmptyState,
  ScreenColumn,
  ScreenHeader,
  TermList,
  TermRow,
  type ChipTone,
} from '@komtru/ui-kit';
import { ContactSupport } from '../account/ContactSupport';
import { LoadProblem, Loading } from '../account/states';
import { ACCOUNT_HREF, STEP_HREF, phaseOf } from './rules';

const when = (iso: string | null): string | undefined =>
  iso === null
    ? undefined
    : new Intl.DateTimeFormat('en-NG', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));

/**
 * PA7 (T-130): the applicant's control centre after submitting. One screen for the states the application can be in
 * once it has left the applicant's hands: in review, approved and rejected. Changes requested is PA8's. The reason
 * on a rejection is the reviewer's own words.
 */
export function ParkStatus({ parkUrl }: { parkUrl: string }): React.JSX.Element {
  const application = useMyParkApplication();
  const header = <ScreenHeader title="Hub application" backHref={ACCOUNT_HREF} backLabel="Back to account" />;
  if (application.isPending) {
    return (
      <ScreenColumn>
        {header}
        <Loading label="Loading your application" lines={4} />
      </ScreenColumn>
    );
  }
  if (application.data === undefined) {
    return (
      <ScreenColumn>
        {header}
        <LoadProblem what="your application" onRetry={() => void application.refetch()} />
      </ScreenColumn>
    );
  }
  const app = application.data;
  const phase = phaseOf(app);
  if (app === null || phase === 'NOT_STARTED' || phase === 'DRAFTING') {
    return (
      <ScreenColumn>
        {header}
        <EmptyState
          title={app === null ? 'No hub application yet' : 'Your application isn’t sent yet'}
          body="Register your terminal and send it to TrustOps to be reviewed."
          action={
            <Button asChild>
              <a href={STEP_HREF.register}>
                {app === null ? 'Register a Park Hub' : 'Continue your application'}
              </a>
            </Button>
          }
        />
      </ScreenColumn>
    );
  }
  return <Loaded app={app} phase={phase} parkUrl={parkUrl} header={header} />;
}

function Loaded({
  app,
  phase,
  parkUrl,
  header,
}: {
  app: ParkApplication;
  phase: ReturnType<typeof phaseOf>;
  parkUrl: string;
  header: React.ReactNode;
}): React.JSX.Element {
  const chip = CHIP[phase];
  const received = when(app.submittedAt);
  return (
    <ScreenColumn>
      {header}
      <h2 className="mb-[2px] text-[15px] font-semibold">{app.form.branchName ?? 'Park Hub'}</h2>
      <p className="mb-[12px] flex items-center gap-[8px] text-[11px] text-slate">
        <span>{app.hub?.code ?? `Application ${app.id.slice(-6).toUpperCase()}`}</span>
        <Chip tone={chip[0]}>{chip[1]}</Chip>
      </p>
      <TermList>
        <TermRow label="Application received" checked={received !== undefined}>
          {received ?? 'Not yet'}
        </TermRow>
        <TermRow label="TrustOps review" checked={phase === 'APPROVED' || phase === 'REJECTED'}>
          {phase === 'IN_REVIEW'
            ? 'With a specialist, usually within 24 hours'
            : phase === 'APPROVED'
              ? 'Approved'
              : 'Decided'}
        </TermRow>
        <TermRow label="Hub activation" checked={phase === 'APPROVED'}>
          {phase === 'APPROVED' ? 'Your hub is live' : 'Unlocks automatically after approval'}
        </TermRow>
      </TermList>
      {phase === 'IN_REVIEW' && (
        <Banner tone="info" title="Keep operating elsewhere">
          Your buyer and seller roles are unaffected while the Park Agent application is reviewed.
          <div className="mt-[8px]">
            <ContactSupport label="Contact support" reference={app.id} />
          </div>
        </Banner>
      )}
      {phase === 'REJECTED' && (
        <>
          <Banner tone="risk" title="Why">
            {app.lastDecision?.reason ?? 'The reviewer did not give a reason.'}
          </Banner>
          <ContactSupport label="Contact support" reference={app.id} />
        </>
      )}
      {phase === 'APPROVED' && (
        <Button asChild>
          <a href={parkUrl}>Open the Park Agent app</a>
        </Button>
      )}
    </ScreenColumn>
  );
}

const CHIP: Record<ReturnType<typeof phaseOf>, [ChipTone, string]> = {
  NOT_STARTED: ['awaiting', 'Not started'],
  DRAFTING: ['awaiting', 'Draft'],
  IN_REVIEW: ['verifying', 'In review'],
  CHANGES_REQUESTED: ['awaiting', 'Changes requested'],
  APPROVED: ['verified', 'Approved'],
  REJECTED: ['risk', 'Not approved'],
};
