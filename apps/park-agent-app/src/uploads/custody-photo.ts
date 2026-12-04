// A custody photograph: ask for a ticket the server stamps with the agent's hub, send the bytes straight to the
// storage provider, then tell the platform it landed. The client never says when or where it was taken: the
// ticket carries the hub and the server stamps the time. Mirrors `uploadFile` in `@komtru/api-client`, which
// cannot be used here because a custody photo's ticket comes from the park route, not `/files/upload-url`.
import {
  PARK_EVIDENCE_TYPES,
  UploadError,
  finalizeParkEvidence,
  requestParkEvidenceTicket,
  type ApiClient,
} from '@komtru/api-client';

type EvidenceType = (typeof PARK_EVIDENCE_TYPES)[number];

const isEvidenceType = (type: string): type is EvidenceType =>
  (PARK_EVIDENCE_TYPES as readonly string[]).includes(type);

export interface CustodyPhotoOptions {
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
  /** Injected so a test does not wait. */
  sleep?: (ms: number) => Promise<void>;
}

/** How long to wait for the server to confirm the file: 10 looks at 1.2s. */
export const FINALIZE_LOOKS = 10;
const FINALIZE_WAIT_MS = 1200;

/** Uploads one photo for a parcel and returns the file id the custody call takes. */
export async function uploadCustodyPhoto(
  client: ApiClient,
  parcelId: string,
  file: File,
  options: CustodyPhotoOptions = {},
): Promise<string> {
  if (!isEvidenceType(file.type)) {
    throw new UploadError('Use a JPEG, PNG or WebP photo', 'REJECTED');
  }
  const doFetch = options.fetchImpl ?? fetch;
  const signal = options.signal ? { signal: options.signal } : {};
  const ticket = await client.call(
    requestParkEvidenceTicket,
    { params: { id: parcelId }, body: { contentType: file.type } },
    signal,
  );
  if (file.size > ticket.maxBytes) throw new UploadError('That photo is too large', 'TOO_LARGE');

  const form = new FormData();
  for (const [name, value] of Object.entries(ticket.params)) form.append(name, value);
  form.append('file', file);
  let response: Response;
  try {
    response = await doFetch(ticket.uploadUrl, { method: 'POST', body: form, ...signal });
  } catch (cause) {
    if (cause instanceof DOMException && cause.name === 'AbortError') throw cause;
    throw new UploadError('The photo did not reach the storage service', 'UNREACHABLE');
  }
  if (!response.ok) throw new UploadError('The storage service refused that photo', 'REJECTED');
  // 202 answers RECONCILING until a job has confirmed the file with the provider, and READY on a repeat after.
  // Nothing attaches a file that is not READY, so wait for it here rather than let the inspection 422.
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  for (let look = 0; look < FINALIZE_LOOKS; look += 1) {
    const state = await client.call(
      finalizeParkEvidence,
      { params: { id: parcelId, fileId: ticket.fileId } },
      signal,
    );
    if (state.uploadState === 'READY') return ticket.fileId;
    if (state.uploadState === 'REJECTED') throw new UploadError('The photo was not accepted', 'REJECTED');
    await sleep(FINALIZE_WAIT_MS);
  }
  throw new UploadError(
    'The photo is still being checked. Take it again, or wait a moment and retry',
    'UNREACHABLE',
  );
}

/** What a photo failure should tell the agent. A photo needs a connection: it cannot be queued. */
export function describePhotoFailure(error: unknown): string {
  if (error instanceof UploadError) {
    if (error.reason === 'UNREACHABLE' && error.message.includes('still being checked')) return error.message;
    if (error.reason === 'UNREACHABLE') {
      return 'The photo did not upload. A photo needs a connection: move to where you have signal and take it again.';
    }
    return error.message;
  }
  return 'The photo did not upload. A photo needs a connection: check it and try again.';
}
