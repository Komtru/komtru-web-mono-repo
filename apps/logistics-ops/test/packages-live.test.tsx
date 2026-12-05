// @vitest-environment jsdom
// T-162's "realtime updates", and the three traps `useTradeLive` names: rejoin on every `connect`,
// refetch on every push whatever its `occurredAt`, and poll whenever there is no live connection or
// the room was refused.
import { PACKAGE_ROOM_PREFIX, PACKAGE_UPDATED_EVENT } from '@komtru/shared-types';
import { act, cleanup, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PackagesScreen } from '../src/packages/PackagesScreen';
import { FALLBACK_POLL_MS } from '../src/packages/live';
import {
  COMPANY_ID,
  ME,
  answer,
  callsTo,
  fakeSocket,
  paged,
  pkg,
  renderWithQuery,
  setOnline,
  type CallFn,
} from './support/packages';

const api = vi.hoisted(() => ({ call: vi.fn<CallFn>() }));
vi.mock('@komtru/app-kit/react', () => ({ useApiClient: () => api }));

const live = vi.hoisted((): { value: { socket: unknown; connected: boolean } } => ({
  value: { socket: null, connected: false },
}));
vi.mock('@komtru/api-client/react', () => ({ useSocket: () => live.value }));

const LIST = '/logistics/packages';
const reads = () => callsTo(api.call, 'get', LIST).length;

let socket: ReturnType<typeof fakeSocket>;

const connect = (joined = true): void => {
  socket = fakeSocket(joined);
  live.value = { socket, connected: true };
};

beforeEach(() => {
  api.call.mockReset();
  answer(api.call, { [`GET ${LIST}`]: paged([pkg(1)]) });
  live.value = { socket: null, connected: false };
});
afterEach(() => {
  cleanup();
  setOnline(true);
  vi.useRealTimers();
});

describe('usePackagesLive, through the board it keeps current', () => {
  it('joins the company room by the viewer’s own company, never by anything in a URL', async () => {
    connect();
    renderWithQuery(<PackagesScreen me={ME} />);
    await screen.findByRole('link', { name: 'KT-0001-AA' });

    await waitFor(() => expect(socket.emitWithAck).toHaveBeenCalled());
    expect(socket.emitWithAck).toHaveBeenCalledWith('room:join', {
      prefix: PACKAGE_ROOM_PREFIX,
      id: COMPANY_ID,
    });
    expect(PACKAGE_ROOM_PREFIX).toBe('company');
  });

  it('reads the board again once the room is answered: a missed push is never replayed', async () => {
    connect();
    renderWithQuery(<PackagesScreen me={ME} />);
    await screen.findByRole('link', { name: 'KT-0001-AA' });
    // The first read is the board's own; the second is the one the answered join asks for.
    await waitFor(() => expect(socket.emitWithAck).toHaveBeenCalled());
    await waitFor(() => expect(reads()).toBeGreaterThanOrEqual(2));
  });

  it('joins again on every connect, because a disconnect loses the room', async () => {
    connect();
    renderWithQuery(<PackagesScreen me={ME} />);
    await screen.findByRole('link', { name: 'KT-0001-AA' });
    await waitFor(() => expect(socket.emitWithAck).toHaveBeenCalledTimes(1));

    act(() => {
      socket.fire('connect');
    });
    await waitFor(() => expect(socket.emitWithAck).toHaveBeenCalledTimes(2));

    act(() => {
      socket.fire('connect');
    });
    await waitFor(() => expect(socket.emitWithAck).toHaveBeenCalledTimes(3));
  });

  it('reads on every push, however old the push says it is', async () => {
    connect();
    renderWithQuery(<PackagesScreen me={ME} />);
    await screen.findByRole('link', { name: 'KT-0001-AA' });
    await waitFor(() => expect(socket.emitWithAck).toHaveBeenCalled());
    const before = reads();

    act(() => {
      socket.fire(PACKAGE_UPDATED_EVENT, {
        packageId: pkg(1).id,
        companyId: COMPANY_ID,
        status: 'ACCEPTED',
        previousStatus: 'REQUESTED',
        // Dated well before the read that just happened: an earlier version compared the server's
        // clock against this device's and silently stopped updating on a machine a few minutes fast.
        occurredAt: '2020-01-01T00:00:00.000Z',
      });
    });
    await waitFor(() => expect(reads()).toBeGreaterThan(before));
  });

  it('never renders a push: what is on screen comes from the read, which re-authorises', async () => {
    connect();
    renderWithQuery(<PackagesScreen me={ME} />);
    await screen.findByRole('link', { name: 'KT-0001-AA' });
    await waitFor(() => expect(socket.emitWithAck).toHaveBeenCalled());

    act(() => {
      socket.fire(PACKAGE_UPDATED_EVENT, {
        packageId: pkg(1).id,
        companyId: COMPANY_ID,
        status: 'DELIVERED',
        previousStatus: 'SHIPPED',
        occurredAt: '2026-11-19T09:00:00.000Z',
      });
    });

    // The platform still says REQUESTED, so the screen still says Requested.
    const row = within(await screen.findByRole('listitem', { name: 'KT-0001-AA' }));
    expect(row.getAllByText('Requested').length).toBeGreaterThan(0);
    expect(row.queryByText('Delivered')).toBeNull();
  });

  it('ignores a push that is not the platform’s shape', async () => {
    connect();
    renderWithQuery(<PackagesScreen me={ME} />);
    await screen.findByRole('link', { name: 'KT-0001-AA' });
    await waitFor(() => expect(socket.emitWithAck).toHaveBeenCalled());
    await waitFor(() => expect(reads()).toBeGreaterThan(1));
    const before = reads();

    act(() => {
      socket.fire(PACKAGE_UPDATED_EVENT, { nonsense: true });
    });
    expect(reads()).toBe(before);
  });

  it('reads on a timer while there is no live connection at all', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    renderWithQuery(<PackagesScreen me={ME} />);
    await screen.findByRole('link', { name: 'KT-0001-AA' });
    const before = reads();

    await act(async () => {
      vi.advanceTimersByTime(FALLBACK_POLL_MS);
      await Promise.resolve();
    });
    await waitFor(() => expect(reads()).toBeGreaterThan(before));
    expect(FALLBACK_POLL_MS).toBe(30_000);
  });

  it('reads on a timer when the gateway refuses the room', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    connect(false);
    renderWithQuery(<PackagesScreen me={ME} />);
    await screen.findByRole('link', { name: 'KT-0001-AA' });
    await waitFor(() => expect(socket.emitWithAck).toHaveBeenCalled());
    // The join answered, so the post-join read has happened; count from there.
    await waitFor(() => expect(reads()).toBeGreaterThan(1));
    const before = reads();

    await act(async () => {
      vi.advanceTimersByTime(FALLBACK_POLL_MS);
      await Promise.resolve();
    });
    await waitFor(() => expect(reads()).toBeGreaterThan(before));
  });
});
