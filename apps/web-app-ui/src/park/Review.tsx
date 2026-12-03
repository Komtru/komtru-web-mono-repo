'use client';

import type { ParkApplication } from '@komtru/api-client';
import { useMyParkApplication, useSubmitParkApplication } from '@komtru/api-client/react';
import { Banner, Button, RiskBanner, SectionLabel, TermList, TermRow } from '@komtru/ui-kit';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { LoadProblem, Loading } from '../account/states';
import { ParkFrame } from './Frame';
import { ParkLocked, isFirstDraft } from './Locked';
import {
  MAX_SLOTS,
  STEP_HREF,
  SUBMITTED_HREF,
  countDocuments,
  nextStep,
  registerComplete,
  valuesFrom,
} from './rules';

/**
 * PH5 (T-130): everything in one place before it goes to TrustOps. Submit is offered only when the application is
 * complete; a person who is not complete is told which step is open instead. Nothing here is a bank or fee detail.
 */
export function ParkReview(): React.JSX.Element {
  const application = useMyParkApplication();
  if (application.isPending) {
    return (
      <ParkFrame title="Review" step={5} backHref={STEP_HREF.payout} action={null}>
        <Loading label="Loading your application" lines={4} />
      </ParkFrame>
    );
  }
  if (application.data === undefined) {
    return (
      <ParkFrame title="Review" step={5} backHref={STEP_HREF.payout} action={null}>
        <LoadProblem what="your application" onRetry={() => void application.refetch()} />
      </ParkFrame>
    );
  }
  if (!isFirstDraft(application.data)) return <ParkLocked application={application.data} />;
  return <ReviewBody application={application.data} />;
}

function ReviewBody({ application }: { application: ParkApplication | null }): React.JSX.Element {
  const router = useRouter();
  const submit = useSubmitParkApplication();
  const [problem, setProblem] = useState<string | undefined>(undefined);
  const values = valuesFrom(application);
  const open = nextStep(application);
  const complete = application !== null && open === 'payout' && registerComplete(values);
  const identityCount = countDocuments(application, 'IDENTITY_DOCUMENT');
  const evidenceCount = countDocuments(application, 'AUTHORIZATION_EVIDENCE');
  const where =
    application?.location === null || application?.location === undefined
      ? values.addressLine
      : `${values.addressLine}, ${application.location.cityName}`;
  const editable = application !== null && isFirstDraft(application);

  const send = () => {
    if (application === null || !complete || !editable) return;
    setProblem(undefined);
    submit.mutate(application.id, {
      onSuccess: () => router.push(SUBMITTED_HREF),
      onError: () => setProblem('Couldn’t send your application. Check your connection and try again.'),
    });
  };

  return (
    <ParkFrame
      title="Review"
      step={5}
      backHref={STEP_HREF.payout}
      action={
        <>
          {problem !== undefined && <RiskBanner>{problem}</RiskBanner>}
          {!complete && (
            <Button asChild>
              <a href={STEP_HREF[open === 'payout' ? 'register' : open]}>Finish the missing step</a>
            </Button>
          )}
          {complete && (
            <Button type="button" disabled={!editable || submit.isPending} onClick={send}>
              {submit.isPending ? 'Sending…' : 'Submit for review'}
            </Button>
          )}
        </>
      }
    >
      <SectionLabel>Hub</SectionLabel>
      <TermList>
        <TermRow label="Terminal name" checked={values.branchName !== ''}>
          {values.branchName || 'Not added'}
        </TermRow>
        <TermRow label="Motor park" checked={values.operatorName !== ''}>
          {values.operatorName || 'Not added'}
        </TermRow>
        <TermRow label="Address" checked={values.addressLine !== ''}>
          {where || 'Not added'}
        </TermRow>
        <TermRow label="Phone" checked={values.contactPhone !== ''}>
          {values.contactPhone || 'Not added'}
        </TermRow>
      </TermList>
      <SectionLabel>Agent</SectionLabel>
      <TermList>
        <TermRow label="Full name" checked={values.applicantFullName !== ''}>
          {values.applicantFullName || 'Not added'}
        </TermRow>
        <TermRow label="Identity" checked={identityCount > 0}>
          {identityCount > 0 ? 'Submitted, pending check' : 'Not added'}
        </TermRow>
        <TermRow label="Authorization evidence" checked={evidenceCount > 0}>
          {String(evidenceCount)} of {String(MAX_SLOTS.AUTHORIZATION_EVIDENCE)} files
        </TermRow>
      </TermList>
      <Banner tone="info">
        A TrustOps specialist reviews every new hub before it can log its first parcel, usually within 24
        hours.
      </Banner>
    </ParkFrame>
  );
}
