import { createApiClient } from '@komtru/api-client';
import { describe, expect, it, vi } from 'vitest';
import { describePhotoFailure, uploadCustodyPhoto } from '../src/uploads/custody-photo';

const id = (n: number) => `0190b0a0-0000-7000-8000-${String(n).padStart(12, '0')}`;
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const TICKET = {
  fileId: id(9),
  hubId: id(2),
  cloudName: 'komtru',
  uploadUrl: 'https://upload.test/v1',
  params: { signature: 'abc', folder: 'custody' },
  maxBytes: 1000,
  expiresAt: '2026-12-01T10:00:00.000Z',
};

function setup(finalize: Response = json({ fileId: id(9), uploadState: 'RECONCILING' }, 202)) {
  const calls: string[] = [];
  const api = createApiClient({
    baseUrl: 'https://api.test',
    retry: { maxAttempts: 1 },
    fetch: ((url: string) => {
      calls.push(String(url));
      return Promise.resolve(String(url).endsWith('/evidence') ? json(TICKET) : finalize);
    }) as unknown as typeof fetch,
  });
  return { api, calls };
}

describe('uploadCustodyPhoto', () => {
  it('takes a ticket from the park route, uploads, finalizes and returns the file id', async () => {
    const { api, calls } = setup();
    const storage = vi.fn(() => Promise.resolve(new Response('{}', { status: 200 })));
    const file = new File(['x'], 'p.jpg', { type: 'image/jpeg' });
    const fileId = await uploadCustodyPhoto(api, id(1), file, {
      fetchImpl: storage as unknown as typeof fetch,
    });
    expect(fileId).toBe(id(9));
    expect(calls[0]).toContain(`/park/agent/parcels/${id(1)}/evidence`);
    expect(calls[1]).toContain(`/files/${id(9)}/finalize`);
    const body = (storage.mock.calls[0] as unknown as [string, { body: FormData }])[1].body;
    expect(body.get('signature')).toBe('abc');
  });

  it('sends the client no timestamp and no hub', async () => {
    const { api } = setup();
    const storage = vi.fn(() => Promise.resolve(new Response('{}')));
    await uploadCustodyPhoto(api, id(1), new File(['x'], 'p.png', { type: 'image/png' }), {
      fetchImpl: storage as unknown as typeof fetch,
    });
    const form = (storage.mock.calls[0] as unknown as [string, { body: FormData }])[1].body;
    expect([...form.keys()].sort()).toEqual(['file', 'folder', 'signature']);
  });

  it('refuses a type the server refuses and a file over the limit before sending a byte', async () => {
    const { api } = setup();
    const storage = vi.fn();
    await expect(
      uploadCustodyPhoto(api, id(1), new File(['x'], 'a.gif', { type: 'image/gif' }), {
        fetchImpl: storage as unknown as typeof fetch,
      }),
    ).rejects.toThrow(/JPEG, PNG or WebP/);
    await expect(
      uploadCustodyPhoto(api, id(1), new File([new Uint8Array(2000)], 'big.jpg', { type: 'image/jpeg' }), {
        fetchImpl: storage as unknown as typeof fetch,
      }),
    ).rejects.toThrow(/too large/);
    expect(storage).not.toHaveBeenCalled();
  });

  it('says a dropped connection needs signal rather than queueing the photo', async () => {
    const { api } = setup();
    const storage = vi.fn(() => Promise.reject(new TypeError('offline')));
    const failure = await uploadCustodyPhoto(api, id(1), new File(['x'], 'p.jpg', { type: 'image/jpeg' }), {
      fetchImpl: storage as unknown as typeof fetch,
    }).catch((error: unknown) => error);
    expect(describePhotoFailure(failure)).toMatch(/needs a connection/);
  });
});
