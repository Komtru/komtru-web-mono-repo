// @vitest-environment jsdom
// "Every action idempotent" (T-162), for a *person* rather than for the transport.
//
// `@komtru/api-client` mints an `Idempotency-Key` per `call` on a `retryable` endpoint, which covers
// its own backoff. It does not cover a second tap, or a "try again" after the connection died
// mid-request: those are second calls, and without this they would carry second keys and the server
// would run the handler twice. One key is held per user intent — the package, the action, and the
// body — for as long as the outcome of that intent is unknown.
import { NetworkError } from '@komtru/api-client';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PackageDetailScreen } from '../src/packages/PackageDetailScreen';
import { ME, answer, callsTo, detail, pkg, problem, renderWithQuery, type CallFn } from './support/packages';

const api = vi.hoisted(() => ({ call: vi.fn<CallFn>() }));
vi.mock('@komtru/app-kit/react', () => ({ useApiClient: () => api }));
vi.mock('@komtru/api-client/react', () => ({ useSocket: () => ({ socket: null, connected: false }) }));

const ONE = '/logistics/packages/:id';
const ACCEPT = '/logistics/packages/:id/accept';
const REJECT = '/logistics/packages/:id/reject';

const REQUESTED = pkg(1);
const ID = REQUESTED.id;

const keysSentTo = (path: string): (string | undefined)[] =>
  callsTo(api.call, 'post', path).map(([, , options]) => options?.idempotencyKey);

const show = () => renderWithQuery(<PackageDetailScreen me={ME} id={ID} />);

const openRejectForm = (): void => {
  fireEvent.click(screen.getByRole('button', { name: 'Reject' }));
};

const refuseWith = (reason: string): void => {
  fireEvent.change(screen.getByLabelText('Why are you refusing it?'), { target: { value: reason } });
  fireEvent.click(screen.getByRole('button', { name: 'Send refusal' }));
};

beforeEach(() => {
  api.call.mockReset();
});
afterEach(cleanup);

describe('one key per user intent', () => {
  it('turns two taps of one button into one action', async () => {
    let settle: ((value: unknown) => void) | undefined;
    answer(api.call, {
      [`GET ${ONE}`]: detail(REQUESTED),
      [`POST ${ACCEPT}`]: () =>
        new Promise((resolve) => {
          settle = resolve;
        }),
    });
    show();
    await screen.findByRole('list', { name: 'Pipeline' });

    const button = screen.getByRole('button', { name: 'Accept' });
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() => expect(keysSentTo(ACCEPT).length).toBeGreaterThan(0));

    // Either the second tap never reached the platform, or it reached it as the same action.
    const keys = keysSentTo(ACCEPT);
    expect(keys.length).toBeLessThanOrEqual(2);
    expect(new Set(keys).size).toBe(1);
    expect(keys[0]).toBeTypeOf('string');
    settle?.(detail(pkg(1, { status: 'ACCEPTED', acceptedAt: '2026-11-19T08:00:00.000Z' })));
  });

  it('replays the same key when the person tries again after the connection died', async () => {
    let attempts = 0;
    answer(api.call, {
      [`GET ${ONE}`]: detail(REQUESTED),
      [`POST ${ACCEPT}`]: () => {
        attempts += 1;
        return attempts === 1
          ? Promise.reject(new NetworkError('the connection went away'))
          : Promise.resolve(detail(pkg(1, { status: 'ACCEPTED', acceptedAt: '2026-11-19T08:00:00.000Z' })));
      },
    });
    show();
    await screen.findByRole('list', { name: 'Pipeline' });

    fireEvent.click(screen.getByRole('button', { name: 'Accept' }));
    expect(await screen.findByText('That did not go through')).toBeDefined();

    fireEvent.click(await screen.findByRole('button', { name: 'Accept' }));
    await waitFor(() => expect(keysSentTo(ACCEPT)).toHaveLength(2));

    const [first, second] = keysSentTo(ACCEPT);
    expect(first).toBeTypeOf('string');
    expect(second).toBe(first);
  });

  it('starts a fresh key once the platform has definitively refused: nothing happened', async () => {
    answer(api.call, {
      [`GET ${ONE}`]: detail(REQUESTED),
      [`POST ${REJECT}`]: () => Promise.reject(problem('VALIDATION_FAILED', 422)),
    });
    show();
    await screen.findByRole('list', { name: 'Pipeline' });

    openRejectForm();
    refuseWith('Outside our area');
    expect(await screen.findByText('Check what you entered')).toBeDefined();

    refuseWith('Outside our area');
    await waitFor(() => expect(keysSentTo(REJECT)).toHaveLength(2));

    const [first, second] = keysSentTo(REJECT);
    expect(first).toBeTypeOf('string');
    expect(second).not.toBe(first);
  });

  it('treats an edited reason as a different intent, because the platform hashes the body', async () => {
    answer(api.call, {
      [`GET ${ONE}`]: detail(REQUESTED),
      [`POST ${REJECT}`]: () => Promise.reject(new NetworkError('the connection went away')),
    });
    show();
    await screen.findByRole('list', { name: 'Pipeline' });

    openRejectForm();
    refuseWith('Outside our area');
    await waitFor(() => expect(keysSentTo(REJECT)).toHaveLength(1));

    refuseWith('Outside our area, and we are full today');
    await waitFor(() => expect(keysSentTo(REJECT)).toHaveLength(2));

    const [first, second] = keysSentTo(REJECT);
    expect(second).not.toBe(first);

    // The same reason again is the first intent once more, not a third one.
    refuseWith('Outside our area');
    await waitFor(() => expect(keysSentTo(REJECT)).toHaveLength(3));
    expect(keysSentTo(REJECT)[2]).toBe(first);
  });
});
