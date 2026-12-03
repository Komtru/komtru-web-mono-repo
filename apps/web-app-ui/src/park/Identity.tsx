'use client';

import type { ParkApplication } from '@komtru/api-client';
import { useMyParkApplication, useSaveParkDraft } from '@komtru/api-client/react';
import { Banner, Button, RiskBanner, SectionLabel, TextField } from '@komtru/ui-kit';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { LoadProblem, Loading } from '../account/states';
import { ParkFrame } from './Frame';
import { ParkLocked, canEditApplication } from './Locked';
import { CHANGES_HREF, STEP_HREF, countDocuments, identityComplete, stepBody, valuesFrom } from './rules';
import { UploadBox, useKycUpload } from './Upload';

/**
 * PH2 (T-130): "Verify Your Identity". The agent's own name and one ID document, kept private to them. Komtru's own
 * identity check on the account is what makes the person verified; the document here is what a reviewer compares it
 * with, so it is saved the moment it uploads and the screen reads it back from the application.
 */
export function ParkIdentity(): React.JSX.Element {
  const application = useMyParkApplication();
  if (application.isPending) {
    return (
      <ParkFrame title="Verify Identity" step={2} backHref={STEP_HREF.register} action={null}>
        <Loading label="Loading your application" lines={3} />
      </ParkFrame>
    );
  }
  if (application.data === undefined) {
    return (
      <ParkFrame title="Verify Identity" step={2} backHref={STEP_HREF.register} action={null}>
        <LoadProblem what="your application" onRetry={() => void application.refetch()} />
      </ParkFrame>
    );
  }
  if (!canEditApplication(application.data)) return <ParkLocked application={application.data} />;
  return <IdentityForm application={application.data} />;
}

function IdentityForm({ application }: { application: ParkApplication | null }): React.JSX.Element {
  const router = useRouter();
  const save = useSaveParkDraft();
  const { upload, uploading } = useKycUpload();
  const [name, setName] = useState(valuesFrom(application).applicantFullName);
  const [problem, setProblem] = useState<string | undefined>(undefined);
  const values = { ...valuesFrom(application), applicantFullName: name };
  const attached = countDocuments(application, 'IDENTITY_DOCUMENT') >= 1;
  const ready = identityComplete(values, application) && !uploading && !save.isPending;

  const pick = async (file: File) => {
    setProblem(undefined);
    const result = await upload(file);
    if ('problem' in result) {
      setProblem(result.problem);
      return;
    }
    save.mutate(
      { documents: [{ docType: 'IDENTITY_DOCUMENT', slot: 1, fileId: result.fileId }] },
      { onError: () => setProblem('Couldn’t save that document. Check your connection and try again.') },
    );
  };

  const next = () => {
    if (!ready) return;
    setProblem(undefined);
    save.mutate(stepBody('identity', values), {
      onSuccess: () =>
        router.push(application?.status === 'CHANGES_REQUESTED' ? CHANGES_HREF : STEP_HREF.authorization),
      onError: () => setProblem('Couldn’t save your details. Check your connection and try again.'),
    });
  };

  return (
    <ParkFrame
      title="Verify Identity"
      step={2}
      backHref={STEP_HREF.register}
      action={
        <>
          {problem !== undefined && <RiskBanner>{problem}</RiskBanner>}
          <Button type="button" disabled={!ready} onClick={next}>
            {save.isPending ? 'Saving…' : 'Continue to authorization'}
          </Button>
        </>
      }
    >
      <p className="mb-[16px] text-[12px] leading-[1.6] text-slate">
        You’re about to hold and release other people’s parcels. Buyers and sellers need to know exactly who’s
        accountable at this hub.
      </p>
      <TextField
        label="Full name"
        autoComplete="name"
        value={name}
        onChange={(event) => setName(event.target.value)}
      />
      <SectionLabel>Government-issued ID</SectionLabel>
      <UploadBox
        region="Government-issued ID"
        label="Tap to upload a document"
        attached={attached}
        busy={uploading}
        onPick={(file) => void pick(file)}
      />
      <p className="mb-[14px] text-[10.5px] text-slate">National ID, driver’s license, or passport</p>
      <Banner tone="info">
        Same rule as any other Komtru participant. Only the reviewer sees your document, and only until the
        decision.
      </Banner>
    </ParkFrame>
  );
}
