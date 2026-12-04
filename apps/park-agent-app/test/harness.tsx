// Shared by the screen suites: a platform that answers by route, the real action center over a memory store, and
// the real frame. `fetch` is the only fake, so a screen's reads, writes and Idempotency-Key are the real ones.
import { createApiClient, type ParkAgentAssignment, type ParkParcel } from '@komtru/api-client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { vi } from 'vitest';
import { ActionProvider } from '../src/queue/ActionProvider';
import { AgentFrame, type AgentFrameProps } from '../src/shell/AgentFrame';

export const id = (n: number) => `0190b0a0-0000-7000-8000-${String(n).padStart(12, '0')}`;
export const HUB_A = id(100);
export const HUB_B = id(101);

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

export const problem = (status: number, code: string, title: string, extra: Record<string, unknown> = {}) =>
  json({ type: 'about:blank', title, status, code, ...extra }, status);

export const ME = {
  company: {
    id: id(1),
    name: 'Park',
    status: 'ENABLED' as const,
    isDefault: true,
    createdAt: '2026-11-01T00:00:00.000Z',
  },
  member: { id: id(2), role: 'OPERATOR' as const },
};

export const assignment = (
  hubId: string,
  name: string,
  code: string,
  flags: Partial<ParkAgentAssignment> = {},
): ParkAgentAssignment => ({
  hub: {
    id: hubId,
    code,
    name,
    branch: 'Main',
    addressLine: '1 Park Road',
    landmark: null,
    operatingHours: null,
    status: 'ACTIVE',
    operatingState: 'OPEN',
  },
  roleLabel: 'PRIMARY_AGENT',
  canReceive: true,
  canInspect: true,
  canRelease: true,
  canAddStaff: false,
  ...flags,
});

export const JIBOWU = assignment(HUB_A, 'Jibowu Park Hub', 'H-JIB-004');

let counter = 200;
export const parcel = (status: ParkParcel['status'], extra: Partial<ParkParcel> = {}): ParkParcel => ({
  id: id(counter++),
  tradeCode: `KMT-${String(88000 + counter)}`,
  status,
  statusBeforeException: null,
  leg: null,
  hubId: HUB_A,
  originHubId: null,
  destinationHubId: HUB_A,
  waybill: null,
  transitCarrier: null,
  driverPhone: null,
  vehiclePlate: null,
  createdAt: '2026-12-01T08:00:00.000Z',
  updatedAt: '2026-12-01T09:00:00.000Z',
  ...extra,
});

export type Handler = (url: URL, init: RequestInit) => Response | Promise<Response> | undefined;

export interface Platform {
  fetchMock: ReturnType<typeof vi.fn>;
  writes: { path: string; key: string | null; body: unknown }[];
}

/** `routes` are tried in order; `/logistics/me` and `/park/agent/me` default to a signed-in agent at Jibowu. */
export function platform(routes: Handler[], me = ME, assignments: ParkAgentAssignment[] = [JIBOWU]) {
  const writes: Platform['writes'] = [];
  const fetchMock = vi.fn((input: string, init: RequestInit = {}) => {
    const url = new URL(String(input));
    if (init.method !== undefined && init.method !== 'GET') {
      writes.push({
        path: url.pathname,
        key: new Headers(init.headers).get('Idempotency-Key'),
        body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined,
      });
    }
    for (const route of routes) {
      const reply = route(url, init);
      if (reply !== undefined) return Promise.resolve(reply);
    }
    if (url.pathname.endsWith('/logistics/me')) return Promise.resolve(json(me));
    if (url.pathname.endsWith('/park/agent/me')) {
      return Promise.resolve(json({ items: assignments, page: 1, limit: 100, total: assignments.length }));
    }
    return Promise.resolve(problem(404, 'NOT_FOUND', 'Not found'));
  });
  const client = createApiClient({
    baseUrl: 'https://api.test',
    fetch: fetchMock as unknown as typeof fetch,
    retry: { maxAttempts: 1 },
  });
  return { client, fetchMock, writes };
}

export const on =
  (method: 'GET' | 'POST', suffix: RegExp | string, reply: () => Response): Handler =>
  (url, init) => {
    const verb = init.method ?? 'GET';
    const hit = typeof suffix === 'string' ? url.pathname.endsWith(suffix) : suffix.test(url.pathname);
    return verb === method && hit ? reply() : undefined;
  };

export const replace = vi.fn();
export const navigation = { params: {} as Record<string, string>, search: new URLSearchParams() };

export function renderFrame(
  client: ReturnType<typeof platform>['client'],
  children: React.ReactNode,
  frame: Omit<AgentFrameProps, 'children'> = {},
) {
  const queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queries}>
      <ActionProvider>
        <AgentFrame {...frame}>{children}</AgentFrame>
      </ActionProvider>
    </QueryClientProvider>,
  );
}
