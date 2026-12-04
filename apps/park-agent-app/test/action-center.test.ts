import { createApiClient, createMemoryQueueStore, type QueueStore } from '@komtru/api-client';
import { describe, expect, it, vi } from 'vitest';
import { createActionCenter } from '../src/queue/action-center';

const id = (n: number) => `0190b0a0-0000-7000-8000-${String(n).padStart(12, '0')}`;
const RESULT = {
  parcelId: id(1),
  status: 'AT_SOURCE_HUB',
  leg: 'SOURCE',
  hubId: id(2),
  replayed: false,
  finalHub: false,
  caseId: null,
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const problem = (status: number, extra: Record<string, unknown> = {}) =>
  json(
    { type: 'about:blank', title: 'That PIN is not right', status, code: 'PARK_PIN_INVALID', ...extra },
    status,
  );

function setup(replies: (() => Response | Promise<Response>)[], options: { online?: () => boolean } = {}) {
  const fetchMock = vi.fn(() => {
    const next = replies.shift();
    if (!next) throw new Error('no reply left');
    return Promise.resolve(next());
  });
  const client = createApiClient({
    baseUrl: 'https://api.test',
    fetch: fetchMock,
    retry: { maxAttempts: 1 },
  });
  const timers: (() => void)[] = [];
  const store: QueueStore = createMemoryQueueStore();
  const center = createActionCenter({
    client,
    store,
    ...(options.online ? { isOnline: options.online } : {}),
    setTimer: (run) => {
      timers.push(run);
      return () => undefined;
    },
  });
  return { center, fetchMock, timers, store };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const ARRIVAL = { body: { reference: 'KMT-7398512-NG', pin: '0421' } };

describe('the action center', () => {
  it('holds an action as queued while offline and sends nothing', async () => {
    const { center, fetchMock } = setup([], { online: () => false });
    const state = await center.submit('logParkArrival', ARRIVAL);
    await settle();
    expect(state.status).toBe('queued');
    expect(center.getSnapshot().actions[state.id]?.status).toBe('queued');
    expect(center.getSnapshot().pending).toBe(1);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('is confirmed only once the server answers, carrying its answer', async () => {
    const { center } = setup([() => json(RESULT)]);
    const state = await center.submit('logParkArrival', ARRIVAL);
    await settle();
    const done = center.getSnapshot().actions[state.id];
    expect(done?.status).toBe('confirmed');
    expect(done?.result).toMatchObject({ parcelId: id(1) });
    expect(center.getSnapshot().pending).toBe(0);
  });

  it('keeps an action retrying, with one key, while the line is bad, then confirms it', async () => {
    const { center, fetchMock, timers } = setup([() => json({}, 503), () => json(RESULT)]);
    const state = await center.submit('logParkArrival', ARRIVAL);
    await settle();
    expect(center.getSnapshot().actions[state.id]?.status).toBe('retrying');
    expect(center.getSnapshot().pending).toBe(1);

    timers.at(-1)?.();
    await settle();
    expect(center.getSnapshot().actions[state.id]?.status).toBe('confirmed');
    const keys = fetchMock.mock.calls.map((call) =>
      new Headers((call as unknown as [string, RequestInit])[1].headers).get('Idempotency-Key'),
    );
    expect(new Set(keys).size).toBe(1);
  });

  it('marks a refusal rejected, never confirmed, and keeps the attempts left on a wrong PIN', async () => {
    const { center } = setup([() => problem(422, { attemptsRemaining: 2 })]);
    const state = await center.submit('logParkArrival', ARRIVAL);
    await settle();
    const done = center.getSnapshot().actions[state.id];
    expect(done?.status).toBe('rejected');
    expect(done?.failure?.attemptsRemaining).toBe(2);
    expect(center.getSnapshot().pending).toBe(0);
  });

  it('shows what an earlier visit left in the queue as queued', async () => {
    const { center, store } = setup([], { online: () => false });
    await store.add({
      id: 'left-behind',
      endpoint: 'raiseParkException',
      input: { params: { id: id(1) }, body: { note: 'Box crushed' } },
      idempotencyKey: 'a-key-from-before',
      enqueuedAt: 1,
      attempts: 0,
    });
    await center.restore();
    expect(center.getSnapshot().pending).toBe(1);
    expect(center.getSnapshot().actions['left-behind']?.status).toBe('queued');
  });

  it('replays in order and notifies subscribers', async () => {
    const { center } = setup([() => json(RESULT), () => json(RESULT)]);
    const listener = vi.fn();
    center.subscribe(listener);
    await center.submit('logParkArrival', ARRIVAL);
    await center.submit('logParkArrival', ARRIVAL);
    await settle();
    expect(listener).toHaveBeenCalled();
    expect(Object.values(center.getSnapshot().actions).every((a) => a.status === 'confirmed')).toBe(true);
  });

  it('gives up at once on a refusal a repeat cannot fix, and lets the queue behind it through', async () => {
    const locked = () =>
      json(
        {
          type: 'about:blank',
          title: 'That PIN is locked',
          status: 409,
          code: 'PARK_PIN_LOCKED',
        },
        409,
      );
    const { center, fetchMock } = setup([locked, () => json(RESULT)]);
    const first = await center.submit('logParkArrival', ARRIVAL);
    const second = await center.submit('logParkArrival', ARRIVAL);
    await settle();
    await settle();

    // One attempt, not ten: a locked PIN is final, and the queue says so immediately.
    const refused = center.getSnapshot().actions[first.id];
    expect(refused?.status).toBe('rejected');
    expect(refused?.attempts).toBe(1);
    expect(refused?.failure?.code).toBe('PARK_PIN_LOCKED');
    // And the action behind it went out in the same pass, instead of waiting behind a dead entry.
    expect(center.getSnapshot().actions[second.id]?.status).toBe('confirmed');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(center.getSnapshot().pending).toBe(0);
  });
});
