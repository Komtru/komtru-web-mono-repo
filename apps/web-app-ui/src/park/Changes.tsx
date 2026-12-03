'use client';

import type { ParkApplication, ParkChangeItem, ParkDocumentType } from '@komtru/api-client';
import { useMyParkApplication, useResubmitParkApplication, useSaveParkDraft } from '@komtru/api-client/react';
import {
  Banner,
  Button,
  EmptyState,
  RiskBanner,
  ScreenColumn,
  ScreenHeader,
  SectionLabel,
} from '@komtru/ui-kit';
import { useState } from 'react';
import { LoadProblem, Loading } from '../account/states';
import { APPLICATION_HREF, MAX_SLOTS, STEP_HREF, changeLabel, phaseOf, stepForChange } from './rules';
import { UploadBox, useKycUpload } from './Upload';

const ALERT_MARK = (
  <svg viewBox="0 0 24 24" fill="none" strokeWidth="2" strokeLinecap="round">
    <circle cx="12" cy="12" r="9" />
    <path d="M12 8v5M12 16h.01" />
  </svg>
);

/** The first free slot of the type, or the last one when all are held (so a replacement overwrites it). */
function slotFor(app: ParkApplication, docType: ParkDocumentType): number {
  const held = new Set(app.documents.filter((d) => d.docType === docType).map((d) => d.slot));
  for (let slot = 1; slot <= MAX_SLOTS[docType]; slot += 1) if (!held.has(slot)) return slot;
  return MAX_SLOTS[docType];
}

/**
 * PA8 (T-130): "Changes Requested", the safe loop between submit and reject. The application is not rejected: what
 * TrustOps asked for is listed with its reason, a requested document is uploaded here, a requested field is fixed on its
 * own step, and the application goes back into review with one tap. Drawn only while changes are requested.
 */
export function ParkChanges(): React.JSX.Element {
  const application = useMyParkApplication();
  const header = <ScreenHeader title="Action needed" backHref={APPLICATION_HREF} backLabel="Back" />;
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
  if (application.data === null || phaseOf(application.data) !== 'CHANGES_REQUESTED') {
    return (
      <ScreenColumn>
        {header}
        <EmptyState
          title="Nothing is needed from you"
          body="TrustOps hasn’t asked for any changes."
          action={
            <Button asChild>
              <a href={APPLICATION_HREF}>See your application</a>
            </Button>
          }
        />
      </ScreenColumn>
    );
  }
  return <ChangesBody app={application.data} header={header} />;
}

function ChangesBody({ app, header }: { app: ParkApplication; header: React.ReactNode }): React.JSX.Element {
  const save = useSaveParkDraft();
  const resubmit = useResubmitParkApplication();
  const { upload, uploading } = useKycUpload();
  const [added, setAdded] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | undefined>(undefined);
  const items = app.changesRequested;
  const documentKeys = items.filter((item) => item.kind === 'DOCUMENT').map((item) => item.key);
  // Fields are corrected on their own step; they are not tracked here, so only documents gate the resubmit.
  const ready =
    documentKeys.every((key) => added.has(key)) && !uploading && !save.isPending && !resubmit.isPending;

  const pick = async (item: ParkChangeItem, file: File) => {
    setProblem(undefined);
    setBusy(item.key);
    const result = await upload(file);
    if ('problem' in result) {
      setBusy(null);
      setProblem(result.problem);
      return;
    }
    const docType = item.key as ParkDocumentType;
    save.mutate(
      { documents: [{ docType, slot: slotFor(app, docType), fileId: result.fileId }] },
      {
        onSuccess: () => setAdded((current) => new Set(current).add(item.key)),
        onError: () => setProblem('Couldn’t save that file. Check your connection and try again.'),
        onSettled: () => setBusy(null),
      },
    );
  };

  const send = () => {
    if (!ready) return;
    setProblem(undefined);
    resubmit.mutate(app.id, {
      onError: () => setProblem('Couldn’t resubmit. Check your connection and try again.'),
    });
  };

  return (
    <ScreenColumn>
      {header}
      <Banner tone="warning" icon={ALERT_MARK} title="TrustOps needs one more thing">
        Your application is not rejected. Add the requested evidence and it goes back into review.
      </Banner>
      <SectionLabel>Requested</SectionLabel>
      {items.map((item) => (
        <div key={`${item.kind}-${item.key}`} className="mb-[10px]">
          <p className="mb-[2px] text-[13px] font-semibold">{changeLabel(item)}</p>
          {item.note !== undefined && <p className="mb-[8px] text-[11.5px] text-slate">{item.note}</p>}
          {item.kind === 'DOCUMENT' ? (
            <UploadBox
              region={`Add ${changeLabel(item)}`}
              label="Add requested evidence"
              attached={added.has(item.key)}
              busy={busy === item.key}
              onPick={(file) => void pick(item, file)}
            />
          ) : (
            <a className="text-[12px] font-semibold underline" href={STEP_HREF[stepForChange(item)]}>
              Fix {changeLabel(item).toLowerCase()}
            </a>
          )}
        </div>
      ))}
      {app.lastDecision !== null && (
        <>
          <SectionLabel>TrustOps note</SectionLabel>
          <p className="mb-[16px] text-[12px] leading-[1.6]">“{app.lastDecision.reason}”</p>
        </>
      )}
      {problem !== undefined && <RiskBanner>{problem}</RiskBanner>}
      <Button type="button" disabled={!ready} onClick={send}>
        {resubmit.isPending ? 'Sending…' : 'Resubmit for TrustOps review'}
      </Button>
    </ScreenColumn>
  );
}
