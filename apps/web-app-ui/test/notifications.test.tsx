// @vitest-environment jsdom
// F-031 (SP-M24): the durable notification list behind the bell. Built over `GET /notifications` and
// `POST /notifications/:id/mark-read`; the platform has no "mark all read", so that control marks the unread rows held.
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Notifications } from '../src/notifications/Notifications';
import { expectNoAxeViolations } from './axe';
import { problem } from './support/account';
import { SHELL_RULES, answerWith, callsTo, id, renderWithApi, type CallFn } from './support/workspace';

const api = vi.hoisted(() => ({ call: vi.fn<CallFn>() }));
beforeEach(() => {
  api.call.mockReset();
});
afterEach(cleanup);

const row = (n: number, over: Record<string, unknown> = {}) => ({
  id: id(n),
  templateKey: 'trade.inspection.started',
  category: 'TRADE',
  subject: `Subject ${String(n)}`,
  body: `Body ${String(n)}`,
  queuedAt: '2026-11-29T09:00:00.000Z',
  readAt: null,
  ...over,
});
const feed = (items: unknown[], nextCursor: string | null = null) => ({
  'GET /notifications': { items, nextCursor },
});

describe('Notifications (SP-M24)', () => {
  it('lists what came in, unread first in the eye, and says what each one is', async () => {
    answerWith(
      api.call,
      feed([
        row(1),
        row(2, { category: 'SECURITY', subject: null, body: 'New sign-in' }),
        row(3, { readAt: '2026-11-29T10:00:00.000Z' }),
      ]),
    );
    const { container } = renderWithApi(api.call, <Notifications />);
    expect(await screen.findByRole('heading', { name: 'Notifications' })).toBeDefined();
    const list = await screen.findByRole('list', { name: 'Notifications' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(3);
    expect(within(list).getByText('Subject 1')).toBeDefined();
    // A message with no subject leads with its body rather than an empty line.
    expect(within(list).getAllByText('New sign-in')).toHaveLength(1);
    expect(within(list).getAllByText('Unread')).toHaveLength(2);
    await expectNoAxeViolations(container, SHELL_RULES);
  });

  it('filters by what the person asked for, from what is loaded', async () => {
    answerWith(api.call, feed([row(1), row(2, { category: 'SECURITY', subject: 'Security row' })]));
    renderWithApi(api.call, <Notifications />);
    await screen.findByText('Subject 1');
    fireEvent.click(screen.getByRole('button', { name: 'Security' }));
    expect(screen.queryByText('Subject 1')).toBeNull();
    expect(screen.getByText('Security row')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Unread' }));
    expect(screen.getByText('Subject 1')).toBeDefined();
  });

  it('marks one read when asked, and reads the list again', async () => {
    let read = false;
    answerWith(api.call, {
      'GET /notifications': () => ({
        items: [row(1, read ? { readAt: '2026-11-29T10:00:00.000Z' } : {})],
        nextCursor: null,
      }),
      'POST /notifications/:id/mark-read': () => {
        read = true;
        return { read: true };
      },
    });
    renderWithApi(api.call, <Notifications />);
    fireEvent.click(await screen.findByRole('button', { name: 'Mark read' }));
    await waitFor(() => {
      expect(callsTo(api.call, 'POST', '/notifications/:id/mark-read')[0]?.params).toEqual({ id: id(1) });
    });
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Mark read' })).toBeNull();
    });
  });

  it('marks every unread row held when "Mark all read" is pressed, and is not offered with none unread', async () => {
    answerWith(api.call, {
      ...feed([row(1), row(2), row(3, { readAt: '2026-11-29T10:00:00.000Z' })]),
      'POST /notifications/:id/mark-read': { read: true },
    });
    renderWithApi(api.call, <Notifications />);
    fireEvent.click(await screen.findByRole('button', { name: 'Mark all read' }));
    await waitFor(() => {
      expect(callsTo(api.call, 'POST', '/notifications/:id/mark-read')).toHaveLength(2);
    });
  });

  it('says there is nothing, offline, and when the read failed, and can load older ones', async () => {
    answerWith(api.call, feed([]));
    const first = renderWithApi(api.call, <Notifications />);
    expect(await screen.findByText('Nothing needs you right now')).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Mark all read' })).toBeNull();
    first.unmount();

    answerWith(api.call, { 'GET /notifications': problem('INTERNAL', 500) });
    renderWithApi(api.call, <Notifications />);
    expect(await screen.findByText('Couldn’t load your notifications')).toBeDefined();
    cleanup();

    answerWith(api.call, feed([row(1)], 'next'));
    renderWithApi(api.call, <Notifications />);
    expect(await screen.findByRole('button', { name: 'Show older' })).toBeDefined();
  });
});
