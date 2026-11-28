'use client';

import {
  UploadError,
  uploadFile,
  type MerchantApplication,
  type MerchantDocumentType,
} from '@komtru/api-client';
import { useApiClient, useMyMerchantApplication, useSaveMerchantDraft } from '@komtru/api-client/react';
import { Banner, Button, RiskBanner, SectionLabel, TextField, cx } from '@komtru/ui-kit';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { LoadProblem, Loading } from '../account/states';
import { SellFrame } from './Frame';
import { REQUIRED_DOCUMENTS, STEP_HREF, stepBody, valuesFrom, type SellValues } from './rules';

const KYC_FILE = { category: 'KYC_DOCUMENT', visibility: 'PRIVATE_OWNER' } as const;
const ACCEPT = 'image/jpeg,image/png,image/webp,application/pdf';

const INFO_MARK = (
  <svg viewBox="0 0 24 24" fill="none" strokeWidth="2" strokeLinecap="round">
    <circle cx="12" cy="12" r="9" />
    <path d="M12 16v-4M12 8h.01" />
  </svg>
);

/** The three slots, in the order the reference lists them, each with the name a reviewer will know it by. */
const SLOTS: { docType: MerchantDocumentType; region: string; upload: string }[] = [
  { docType: 'CAC_CERTIFICATE', region: 'CAC certificate', upload: 'Upload CAC certificate' },
  {
    docType: 'STATUS_REPORT',
    region: 'CAC status report or memorandum',
    upload: 'Upload CAC status report or memorandum',
  },
  { docType: 'DIRECTOR_ID', region: 'Proprietor or director ID', upload: 'Upload proprietor or director ID' },
];

/**
 * SO3 (T-121): "Business Verification", the step that makes a business a merchant. Unlike the reference, which offers
 * this as an optional step to skip, the CAC number and the three documents are required:
 * submit is refused without them, so the person is not offered a skip. The three documents are a KYC file each, kept
 * private to the owner the way VF1's ID is.
 */
export function SellVerifyBusiness(): React.JSX.Element {
  const application = useMyMerchantApplication();

  if (application.isPending) {
    return (
      <SellFrame title="Business verification" step={3} backHref={STEP_HREF.category} action={null}>
        <Loading label="Loading your application" lines={4} />
      </SellFrame>
    );
  }
  if (application.data === undefined) {
    return (
      <SellFrame title="Business verification" step={3} backHref={STEP_HREF.category} action={null}>
        <LoadProblem what="your application" onRetry={() => void application.refetch()} />
      </SellFrame>
    );
  }
  return <VerifyForm application={application.data} />;
}

function VerifyForm({ application }: { application: MerchantApplication | null }): React.JSX.Element {
  const router = useRouter();
  const client = useApiClient();
  const save = useSaveMerchantDraft();
  const [values, setValues] = useState<SellValues>(valuesFrom(application));
  const [fileIds, setFileIds] = useState<Partial<Record<MerchantDocumentType, string | null>>>(() =>
    Object.fromEntries((application?.documents ?? []).map((document) => [document.docType, document.fileId])),
  );
  const [uploading, setUploading] = useState<MerchantDocumentType | null>(null);
  const [problem, setProblem] = useState<string | undefined>(undefined);

  const attachedIds = (docType: MerchantDocumentType): string | null => fileIds[docType] ?? null;
  const documentsReady = REQUIRED_DOCUMENTS.every((docType) => attachedIds(docType) !== null);
  const ready = values.cacRcNumber.trim() !== '' && documentsReady && uploading === null && !save.isPending;

  const add = async (docType: MerchantDocumentType, files: File[]) => {
    const file = files[0];
    if (file === undefined) return;
    setProblem(undefined);
    setUploading(docType);
    try {
      const fileId = await uploadFile(client, file, KYC_FILE);
      setFileIds((current) => ({ ...current, [docType]: fileId }));
    } catch (error) {
      setProblem(
        error instanceof UploadError && error.reason === 'TOO_LARGE'
          ? 'That file is too large. Choose a smaller one.'
          : 'That file didn’t upload. Check your connection and try again.',
      );
    } finally {
      setUploading(null);
    }
  };

  const next = () => {
    if (!ready) return;
    setProblem(undefined);
    const documents = REQUIRED_DOCUMENTS.flatMap((docType) => {
      const fileId = attachedIds(docType);
      return fileId === null ? [] : [{ docType, fileId }];
    });
    save.mutate(
      { ...stepBody('verify-business', values), documents },
      {
        onSuccess: () => router.push(STEP_HREF.payout),
        onError: () =>
          setProblem('Couldn’t save your verification details. Check your connection and try again.'),
      },
    );
  };

  return (
    <SellFrame
      title="Business verification"
      step={3}
      backHref={STEP_HREF.category}
      action={
        <>
          {problem !== undefined && <RiskBanner>{problem}</RiskBanner>}
          <Button type="button" disabled={!ready} onClick={next}>
            {save.isPending ? 'Saving…' : 'Continue to payout account'}
          </Button>
        </>
      }
    >
      <p className="mb-[16px] text-[12px] leading-[1.6] text-slate">
        Verifying your business makes you a merchant. Until then you sell as a default seller, and the amount
        you can transact is limited.
      </p>
      <TextField
        label="CAC registration number"
        placeholder="RC 1487XXX"
        autoComplete="off"
        value={values.cacRcNumber}
        onChange={(event) => setValues((current) => ({ ...current, cacRcNumber: event.target.value }))}
      />
      <SectionLabel>Proof of registration</SectionLabel>
      {SLOTS.map((slot) => (
        <section key={slot.docType} aria-label={slot.region}>
          <DocumentSlot
            label={slot.upload}
            attached={attachedIds(slot.docType) !== null}
            uploading={uploading === slot.docType}
            onAdd={(file) => void add(slot.docType, [file])}
          />
        </section>
      ))}
      <Banner tone="info" icon={INFO_MARK}>
        All three are required before you can send your application. A person checks them before any Verified
        Merchant badge is given.
      </Banner>
    </SellFrame>
  );
}

/**
 * One document's upload box: the reference's `.m-upload` (a plus, what to upload, the formats), one per document. A
 * document is a single file, so the shared photo grid (two squares per box) would only stack six squares down the
 * screen. An attached document says so and can be replaced.
 */
function DocumentSlot({
  label,
  attached,
  uploading,
  onAdd,
}: {
  label: string;
  attached: boolean;
  uploading: boolean;
  onAdd: (file: File) => void;
}): React.JSX.Element {
  const hint = uploading ? 'Uploading…' : attached ? 'Attached. Tap to replace it' : 'PDF, JPG, PNG or WebP';
  return (
    <label
      className={cx(
        'mb-[10px] block cursor-pointer rounded-md border-[1.5px] border-dashed p-[16px] text-center',
        attached ? 'border-success bg-success-soft' : 'border-border-hairline bg-surface-primary',
        'focus-within:outline-[2.5px] focus-within:outline-trust-indigo focus-within:outline-offset-[2px]',
      )}
    >
      <svg
        aria-hidden
        viewBox="0 0 24 24"
        fill="none"
        strokeWidth={1.8}
        strokeLinecap="round"
        className={cx(
          'mx-auto mb-[6px] h-[20px] w-[20px]',
          attached ? 'stroke-success' : 'stroke-trust-gray',
        )}
      >
        <path d={attached ? 'M5 12.5l4.5 4.5L19 7.5' : 'M12 5v14M5 12h14'} />
      </svg>
      <b className="block text-[12px]">{label}</b>
      <span className="text-[10.5px] text-slate">{hint}</span>
      <input
        type="file"
        accept={ACCEPT}
        className="sr-only"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file !== undefined) onAdd(file);
        }}
      />
    </label>
  );
}
