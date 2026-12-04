'use client';

import { useApiClient } from '@komtru/app-kit/react';
import { Banner, Button } from '@komtru/ui-kit';
import { useEffect, useRef, useState } from 'react';
import { describePhotoFailure, uploadCustodyPhoto } from '../uploads/custody-photo';

export type PhotoState =
  | { kind: 'none' }
  | { kind: 'uploading' }
  | { kind: 'ready'; fileId: string; preview: string }
  | { kind: 'failed'; message: string };

/**
 * Takes a photo with the phone's camera (or picks one) and uploads it for this parcel. It is not queued: the
 * bytes need a line, and the screen says so rather than pretending. `onChange` carries the file id only once
 * the upload finished.
 */
export function PhotoCapture({
  parcelId,
  label,
  onChange,
}: {
  parcelId: string;
  label: string;
  onChange: (fileId: string | undefined) => void;
}): React.JSX.Element {
  const client = useApiClient();
  const [state, setState] = useState<PhotoState>({ kind: 'none' });
  const input = useRef<HTMLInputElement>(null);
  const preview = state.kind === 'ready' ? state.preview : undefined;
  useEffect(
    () => () => {
      if (preview !== undefined) URL.revokeObjectURL(preview);
    },
    [preview],
  );

  const pick = async (file: File | undefined): Promise<void> => {
    if (file === undefined) return;
    onChange(undefined);
    setState({ kind: 'uploading' });
    try {
      const fileId = await uploadCustodyPhoto(client, parcelId, file);
      setState({ kind: 'ready', fileId, preview: URL.createObjectURL(file) });
      onChange(fileId);
    } catch (error) {
      setState({ kind: 'failed', message: describePhotoFailure(error) });
    }
  };

  return (
    <div className="mb-[14px]">
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        capture="environment"
        aria-label={label}
        className="sr-only"
        onChange={(event) => {
          void pick(event.target.files?.[0]);
          event.target.value = '';
        }}
      />
      {state.kind === 'ready' && (
        // eslint-disable-next-line @next/next/no-img-element -- a local blob preview, not a hosted image
        <img
          src={state.preview}
          alt="The photo you took"
          className="mb-[8px] aspect-square w-[96px] rounded-[10px] object-cover"
        />
      )}
      {state.kind === 'failed' && (
        <Banner tone="risk" title="Photo not uploaded">
          {state.message}
        </Banner>
      )}
      <Button
        type="button"
        variant="secondary"
        disabled={state.kind === 'uploading'}
        onClick={() => input.current?.click()}
      >
        {state.kind === 'uploading'
          ? 'Uploading and checking the photo…'
          : state.kind === 'ready'
            ? 'Retake photo'
            : state.kind === 'failed'
              ? 'Take the photo again'
              : 'Take a photo'}
      </Button>
      <p className="mt-[6px] text-[10.5px] text-slate">Timestamp and hub identity attach automatically.</p>
    </div>
  );
}
