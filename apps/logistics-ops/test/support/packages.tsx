// What the three T-162 suites share: the stub `ApiClient`, the fixtures, and the render helper.
// Kept out of the suites so a change to the contract is made once.
import { ProblemError } from '@komtru/api-client';
import type { LogisticsMe, LogisticsPackage, LogisticsPackageDetail } from '@komtru/api-client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, type RenderResult } from '@testing-library/react';
import { vi, type Mock } from 'vitest';

export type Endpoint = { method: string; path: string };
export type CallOptions = { idempotencyKey?: string } | undefined;
export type CallFn = (
  endpoint: Endpoint,
  input?: Record<string, unknown>,
  options?: CallOptions,
) => Promise<unknown>;

export const id = (n: number): string => `0190b0a0-0000-7000-8000-${String(n).padStart(12, '0')}`;

export const COMPANY_ID = id(1);

export const ME: LogisticsMe = {
  company: {
    id: COMPANY_ID,
    name: 'Swift Couriers',
    status: 'ENABLED',
    isDefault: false,
    createdAt: '2026-11-01T00:00:00.000Z',
  },
  member: { id: id(10), role: 'ADMIN' },
};

export const disabled = (): LogisticsMe => ({ ...ME, company: { ...ME.company, status: 'DISABLED' } });

/**
 * What the backend discloses at each level (owner decision, 2026-12-05). A fixture built from
 * `disclosureAt` cannot accidentally hand a suite a street address on the board, which is the
 * mistake these fixtures exist to make impossible.
 */
export const disclosureAt = (status: LogisticsPackage['status']) =>
  status === 'REQUESTED' || status === 'REJECTED'
    ? {
        disclosure: 'BOARD' as const,
        pickup: {
          city: 'Ikeja',
          state: 'Lagos',
          streetLine: null,
          landmark: null,
          firstName: null,
        },
        delivery: { city: 'Jos', state: 'Plateau', streetLine: null, landmark: null, firstName: null },
        item: { size: 'Medium', description: null },
      }
    : {
        disclosure: 'WORKING' as const,
        pickup: {
          city: 'Ikeja',
          state: 'Lagos',
          streetLine: '12 Allen Avenue',
          landmark: 'Beside the bank',
          firstName: 'Chidi',
        },
        delivery: {
          city: 'Jos',
          state: 'Plateau',
          streetLine: '5 Rukuba Road',
          landmark: 'Near the market',
          firstName: 'Ada',
        },
        item: { size: 'Medium', description: 'Apple iPhone 15' },
      };

export const pkg = (n: number, over: Partial<LogisticsPackage> = {}): LogisticsPackage => ({
  ...disclosureAt(over.status ?? 'REQUESTED'),
  id: id(100 + n),
  tradeId: id(200 + n),
  tradeCode: `KT-000${String(n)}-AA`,
  companyId: COMPANY_ID,
  companyName: 'Swift Couriers',
  status: 'REQUESTED',
  trackingNumber: null,
  rejectionReason: null,
  assignedOperatorId: null,
  requestedAt: '2026-11-19T07:40:00.000Z',
  acceptedAt: null,
  rejectedAt: null,
  pickedUpAt: null,
  packagedAt: null,
  shippedAt: null,
  deliveredAt: null,
  updatedAt: '2026-11-19T07:40:00.000Z',
  ...over,
});

/** A detail whose history is whatever stamps the package carries, oldest first — as the backend's is. */
export const detail = (item: LogisticsPackage): LogisticsPackageDetail => {
  const stages: [LogisticsPackageDetail['status'], string | null][] = [
    ['REQUESTED', item.requestedAt],
    ['ACCEPTED', item.acceptedAt],
    ['REJECTED', item.rejectedAt],
    ['PICKED_UP', item.pickedUpAt],
    ['PACKAGED', item.packagedAt],
    ['SHIPPED', item.shippedAt],
    ['DELIVERED', item.deliveredAt],
  ];
  const walked = stages.filter(([, at]) => at !== null);
  return {
    ...item,
    history: walked.map(([status, at], index) => ({
      id: `${item.id}-${String(index)}`,
      fromStatus: index === 0 ? null : (walked[index - 1]?.[0] ?? null),
      toStatus: status,
      actorUserId: index === 0 ? null : id(10),
      note: status === 'REJECTED' ? item.rejectionReason : null,
      createdAt: at as string,
    })),
  };
};

export const paged = (items: readonly unknown[]) => ({
  items,
  page: 1,
  limit: 100,
  total: items.length,
});

export const problem = (code: string, status = 409, extra: Record<string, unknown> = {}): ProblemError =>
  new ProblemError(
    { type: 'about:blank', status, code, title: code, ...extra },
    { status, requestId: undefined, replayed: false, retryAfterMs: undefined, rateLimit: undefined },
    false,
  );

/** Routes a call by `METHOD /path`, so a suite names only the routes it cares about. */
export function answer(call: Mock<CallFn>, handlers: Record<string, unknown>): void {
  call.mockImplementation((endpoint, input = {}) => {
    const key = `${endpoint.method.toUpperCase()} ${endpoint.path}`;
    if (!(key in handlers)) return Promise.reject(new Error(`no handler for ${key}`));
    const handler = handlers[key];
    return typeof handler === 'function'
      ? (handler as (input: Record<string, unknown>) => Promise<unknown>)(input)
      : Promise.resolve(handler);
  });
}

export const callsTo = (call: Mock<CallFn>, method: string, path: string) =>
  call.mock.calls.filter(([endpoint]) => endpoint.method === method && endpoint.path === path);

export const renderWithQuery = (node: React.ReactNode): RenderResult =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      {node}
    </QueryClientProvider>,
  );

/** jsdom reports `navigator.onLine` as true and has no way to change it. */
export const setOnline = (online: boolean): void => {
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => online });
  act(() => {
    window.dispatchEvent(new Event(online ? 'online' : 'offline'));
  });
};

/** A socket the suites drive by hand: `emitWithAck` answers a join, `fire` pushes an event. */
export function fakeSocket(joined = true) {
  const listeners = new Map<string, ((payload: unknown) => void)[]>();
  return {
    emitWithAck: vi.fn(async () => Promise.resolve(joined ? { joined: true } : { joined: false })),
    emit: vi.fn(),
    disconnect: vi.fn(),
    io: { on: vi.fn(), off: vi.fn() },
    on: vi.fn((event: string, handler: (payload: unknown) => void) => {
      listeners.set(event, [...(listeners.get(event) ?? []), handler]);
    }),
    off: vi.fn((event: string, handler: (payload: unknown) => void) => {
      listeners.set(
        event,
        (listeners.get(event) ?? []).filter((item) => item !== handler),
      );
    }),
    fire: (event: string, payload?: unknown) => {
      for (const handler of listeners.get(event) ?? []) handler(payload);
    },
  };
}
