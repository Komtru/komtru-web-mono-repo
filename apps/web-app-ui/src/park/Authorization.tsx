'use client';

import type { ParkApplication } from '@komtru/api-client';
import { useMyParkApplication, useSaveParkDraft } from '@komtru/api-client/react';
import { Banner, Button, RiskBanner, SectionLabel } from '@komtru/ui-kit';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { LoadProblem, Loading } from '../account/states';
import { ParkFrame } from './Frame';
import { ParkLocked, canEditApplication } from './Locked';
import { CHANGES_HREF, MAX_SLOTS, STEP_HREF, authorizationComplete, countDocuments } from './rules';
import { UploadBox, useKycUpload } from './Upload';

const LOCK_MARK = (
  <svg viewBox="0 0 24 24" fill="none" strokeWidth="2" strokeLinecap="round">
    <rect x="5" y="11" width="14" height="9" rx="2" />
    <path d="M8 11V8a4 4 0 018 0v3" />
  </svg>
);

/**
 * PH3 (T-130): "Proof of Park Authorization", mandatory. Up to three files, each saved as it uploads into the next free
 * slot (or the one tapped, to replace it). The reference's evidence grid also counts video; video is not accepted by the
 * platform's KYC uploads, so only photos and PDFs are offered (see docs/ui-review/T-130).
 */
export function ParkAuthorization(): React.JSX.Element {
  const application = useMyParkApplication();
  if (application.isPending) {
    return (
      <ParkFrame title="Prove Authorization" step={3} backHref={STEP_HREF.identity} action={null}>
        <Loading label="Loading your application" lines={3} />
      </ParkFrame>
    );
  }
  if (application.data === undefined) {
    return (
      <ParkFrame title="Prove Authorization" step={3} backHref={STEP_HREF.identity} action={null}>
        <LoadProblem what="your application" onRetry={() => void application.refetch()} />
      </ParkFrame>
    );
  }
  if (!canEditApplication(application.data)) return <ParkLocked application={application.data} />;
  return <AuthorizationForm application={application.data} />;
}

function AuthorizationForm({ application }: { application: ParkApplication | null }): React.JSX.Element {
  const router = useRouter();
  const save = useSaveParkDraft();
  const { upload, uploading } = useKycUpload();
  const [busySlot, setBusySlot] = useState<number | null>(null);
  const [problem, setProblem] = useState<string | undefined>(undefined);
  const held = new Set(
    (application?.documents ?? [])
      .filter((document) => document.docType === 'AUTHORIZATION_EVIDENCE')
      .map((document) => document.slot),
  );
  const count = countDocuments(application, 'AUTHORIZATION_EVIDENCE');
  const ready = authorizationComplete(application) && !uploading && !save.isPending;

  const pick = async (slot: number, file: File) => {
    setProblem(undefined);
    setBusySlot(slot);
    const result = await upload(file);
    if ('problem' in result) {
      setBusySlot(null);
      setProblem(result.problem);
      return;
    }
    save.mutate(
      { documents: [{ docType: 'AUTHORIZATION_EVIDENCE', slot, fileId: result.fileId }] },
      {
        onError: () => setProblem('Couldn’t save that file. Check your connection and try again.'),
        onSettled: () => setBusySlot(null),
      },
    );
  };

  return (
    <ParkFrame
      title="Prove Authorization"
      step={3}
      backHref={STEP_HREF.identity}
      action={
        <>
          {problem !== undefined && <RiskBanner>{problem}</RiskBanner>}
          <Button
            type="button"
            disabled={!ready}
            onClick={() =>
              router.push(application?.status === 'CHANGES_REQUESTED' ? CHANGES_HREF : STEP_HREF.payout)
            }
          >
            Continue to hub terms
          </Button>
        </>
      }
    >
      <Banner
        tone={count > 0 ? 'success' : 'warning'}
        icon={LOCK_MARK}
        title={count > 0 ? 'Evidence added' : 'Submit stays locked'}
      >
        Anyone could claim to run a park counter — this evidence is what stops that.
      </Banner>
      <SectionLabel>Evidence of authorization</SectionLabel>
      <div className="mb-[14px] grid grid-cols-3 gap-[10px]">
        {Array.from({ length: MAX_SLOTS.AUTHORIZATION_EVIDENCE }, (_, index) => index + 1).map((slot) => (
          <UploadBox
            compact
            key={slot}
            region={`Evidence ${String(slot)}`}
            label={held.has(slot) ? `Evidence ${String(slot)} added` : `Add evidence ${String(slot)}`}
            attached={held.has(slot)}
            busy={busySlot === slot}
            onPick={(file) => void pick(slot, file)}
          />
        ))}
      </div>
      <p className="mb-[14px] text-[11.5px] leading-[1.5] text-slate">
        {String(count)} of {String(MAX_SLOTS.AUTHORIZATION_EVIDENCE)} added. Upload a letter from park
        management, your staff ID at the terminal, or a photo of the counter with its signage.
      </p>
    </ParkFrame>
  );
}
