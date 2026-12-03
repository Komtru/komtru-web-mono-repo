'use client';

import { UploadError, uploadFile } from '@komtru/api-client';
import { useApiClient } from '@komtru/api-client/react';
import { cx } from '@komtru/ui-kit';
import { useState } from 'react';

const KYC_FILE = { category: 'KYC_DOCUMENT', visibility: 'PRIVATE_OWNER' } as const;
const ACCEPT = 'image/jpeg,image/png,image/webp,application/pdf';

/** Uploads one file as a private KYC document and answers with its id, or the sentence to show when it failed. */
export function useKycUpload(): {
  upload: (file: File) => Promise<{ fileId: string } | { problem: string }>;
  uploading: boolean;
} {
  const client = useApiClient();
  const [uploading, setUploading] = useState(false);
  const upload = async (file: File) => {
    setUploading(true);
    try {
      return { fileId: await uploadFile(client, file, KYC_FILE) };
    } catch (error) {
      return {
        problem:
          error instanceof UploadError && error.reason === 'TOO_LARGE'
            ? 'That file is too large. Choose a smaller one.'
            : 'That file didn’t upload. Check your connection and try again.',
      };
    } finally {
      setUploading(false);
    }
  };
  return { upload, uploading };
}

/** One upload box: a plus, what to upload and the formats. An attached file says so and can be replaced. */
export function UploadBox({
  label,
  region,
  attached,
  busy,
  compact = false,
  onPick,
}: {
  label: string;
  region: string;
  attached: boolean;
  busy: boolean;
  /** A square with only the plus, for the evidence grid of PH3. */
  compact?: boolean;
  onPick: (file: File) => void;
}): React.JSX.Element {
  const hint = busy ? 'Uploading…' : attached ? 'Attached. Tap to replace it' : 'PDF, JPG, PNG or WebP';
  return (
    <section aria-label={region}>
      <label
        className={cx(
          compact
            ? 'flex aspect-square cursor-pointer flex-col items-center justify-center rounded-md border-[1.5px] border-dashed p-[6px] text-center'
            : 'mb-[10px] block cursor-pointer rounded-md border-[1.5px] border-dashed p-[16px] text-center',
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
        <b className={compact ? 'sr-only' : 'block text-[12px]'}>{label}</b>
        <span className={compact ? 'sr-only' : 'text-[10.5px] text-slate'}>{hint}</span>
        <input
          type="file"
          accept={ACCEPT}
          className="sr-only"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file !== undefined) onPick(file);
          }}
        />
      </label>
    </section>
  );
}
