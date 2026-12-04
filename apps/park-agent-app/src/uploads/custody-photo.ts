// A custody photograph: ask for a ticket the server stamps with the agent's hub, send the bytes straight to the
// storage provider, then tell the platform it landed. The client never says when or where it was taken: the
// ticket carries the hub and the server stamps the time. Mirrors `uploadFile` in `@komtru/api-client`, which
// cannot be used here because a custody photo's ticket comes from the park route, not `/files/upload-url`.
import {
  PARK_EVIDENCE_TYPES,
  UploadError,
  finalizeUpload,
  requestParkEvidenceTicket,
  type ApiClient,
} from '@komtru/api-client';

type EvidenceType = (typeof PARK_EVIDENCE_TYPES)[number];

const isEvidenceType = (type: string): type is EvidenceType =>
  (PARK_EVIDENCE_TYPES as readonly string[]).includes(type);

export interface CustodyPhotoOptions {
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}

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
  await client.call(finalizeUpload, { params: { id: ticket.fileId } }, signal);
  return ticket.fileId;
}

/** What a photo failure should tell the agent. A photo needs a connection: it cannot be queued. */
export function describePhotoFailure(error: unknown): string {
  if (error instanceof UploadError) {
    if (error.reason === 'UNREACHABLE') {
      return 'The photo did not upload. A photo needs a connection: move to where you have signal and take it again.';
    }
    return error.message;
  }
  return 'The photo did not upload. A photo needs a connection: check it and try again.';
}
