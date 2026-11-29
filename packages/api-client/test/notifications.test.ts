import { describe, expect, it, vi } from 'vitest';
import { createApiClient } from '../src/client.js';
import { listNotifications, markNotificationRead } from '../src/notifications.js';

const id = '0190b0a0-0000-7000-8000-000000000001';
const item = {
  id,
  templateKey: 'trade.inspection.started',
  category: 'TRADE',
  subject: 'Inspection ends in 41 hours',
  body: 'KMT-90431 · confirm or report a problem',
  queuedAt: '2026-11-29T09:00:00.000Z',
  readAt: null,
};

const recording = (body: unknown) => {
  const calls: { url: string; method: string }[] = [];
  const fetch = vi.fn((input: URL | RequestInfo, init?: RequestInit) => {
    calls.push({
      url: typeof input === 'string' ? input : input instanceof URL ? input.href : input.url,
      method: init?.method ?? 'GET',
    });
    return Promise.resolve(
      new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } }),
    );
  });
  return { calls, client: createApiClient({ baseUrl: 'https://api.test/v1', fetch }) };
};

describe('notifications', () => {
  it('lists the feed by cursor', async () => {
    expect(listNotifications).toMatchObject({ method: 'get', path: '/notifications', paginated: 'cursor' });
    const { calls, client } = recording({ items: [item], nextCursor: null });
    const page = await client.call(listNotifications, { query: { limit: 20 } });
    expect(page.items[0]?.subject).toBe('Inspection ends in 41 hours');
    expect(calls[0]?.url).toBe('https://api.test/v1/notifications?limit=20');
  });

  it('marks one read without an idempotency key', async () => {
    expect(markNotificationRead).toMatchObject({ method: 'post', retryable: false });
    const { calls, client } = recording({ read: true });
    await client.call(markNotificationRead, { params: { id } });
    expect(calls[0]).toEqual({ url: `https://api.test/v1/notifications/${id}/mark-read`, method: 'POST' });
  });
});
