// @vitest-environment jsdom
import { cleanup, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DashboardScreen } from '../src/screens/DashboardScreen';
import { expectNoAxeViolations } from './axe';
import {
  type Handler,
  HUB_A,
  assignment,
  json,
  navigation,
  on,
  parcel,
  platform,
  renderFrame,
  replace,
  ME,
} from './harness';

let client: ReturnType<typeof platform>['client'];
vi.mock('@komtru/app-kit/react', () => ({ useApiClient: () => client }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace, push: vi.fn() }),
  useParams: () => navigation.params,
  useSearchParams: () => navigation.search,
}));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

// Answers as the server does: the status filter narrows, and the unfiltered list carries every status.
const list =
  (items: ReturnType<typeof parcel>[]): Handler =>
  (url, init) => {
    if (init.method !== undefined && init.method !== 'GET') return undefined;
    if (!url.pathname.endsWith('/park/agent/parcels')) return undefined;
    const status = url.searchParams.get('status');
    const rows = status === null ? items : items.filter((p) => p.status === status);
    return json({ items: rows, page: 1, limit: 100, total: rows.length });
  };

describe('the hub dashboard (U1)', () => {
  it('draws Arriving, Awaiting pickup, Exceptions and the handover log, in that order', async () => {
    client = platform([
      list([
        parcel('RELEASED', { tradeCode: 'KMT-RELEASED' }),
        parcel('EXCEPTION', { tradeCode: 'KMT-HELD' }),
        parcel('AT_DESTINATION_HUB', { tradeCode: 'KMT-WAITING' }),
        parcel('IN_TRANSIT', { tradeCode: 'KMT-COMING' }),
      ]),
    ]).client;
    const { container } = renderFrame(client, <DashboardScreen />);
    await screen.findByText('KMT-COMING');
    const labels = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(labels).toEqual(['Arriving', 'Awaiting pickup', 'Exceptions', 'Handover log']);
    const arriving = screen.getByRole('region', { name: 'Arriving' });
    expect(within(arriving).getByText('KMT-COMING')).toBeTruthy();
    expect(within(screen.getByRole('region', { name: 'Exceptions' })).getByText('KMT-HELD')).toBeTruthy();
    expect(container.textContent).not.toMatch(/₦|\bNGN\b|earnings|balance|payout|fee/i);
    await expectNoAxeViolations(container);
  });

  it('reads the handover log on its own, so old releases are not crowded off the page', async () => {
    const p = platform([list([parcel('RELEASED', { tradeCode: 'KMT-OLD-RELEASE' }), parcel('IN_TRANSIT')])]);
    client = p.client;
    renderFrame(client, <DashboardScreen />);
    expect(await screen.findByText('KMT-OLD-RELEASE')).toBeTruthy();
    const asked = p.fetchMock.mock.calls.map((call) => String((call as unknown as [string])[0]));
    expect(asked.some((url) => url.includes('status=RELEASED'))).toBe(true);
  });

  it('shows only the hub on screen', async () => {
    client = platform([
      list([
        parcel('IN_TRANSIT', { tradeCode: 'KMT-ELSEWHERE', hubId: '0190b0a0-0000-7000-8000-0000000009ff' }),
      ]),
    ]).client;
    renderFrame(client, <DashboardScreen />);
    await screen.findByText('Nothing is on its way to this hub right now.');
    expect(screen.queryByText('KMT-ELSEWHERE')).toBeNull();
  });

  it('offers the arrival and incident actions to an agent who may', async () => {
    client = platform([list([])]).client;
    renderFrame(client, <DashboardScreen />);
    expect(await screen.findByRole('link', { name: 'Log an arriving parcel' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Report an incident' })).toBeTruthy();
  });

  it('hides the arrival action from an agent without can_receive', async () => {
    client = platform([list([])], ME, [
      assignment(HUB_A, 'Jibowu Park Hub', 'H-JIB-004', { canReceive: false, canInspect: true }),
    ]).client;
    renderFrame(client, <DashboardScreen />);
    await screen.findByText('Jibowu Park Hub');
    await screen.findByText('Nothing is on its way to this hub right now.');
    expect(screen.queryByRole('link', { name: 'Log an arriving parcel' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Report an incident' })).toBeTruthy();
  });

  it('hides both from an agent with no custody flag', async () => {
    client = platform([list([])], ME, [
      assignment(HUB_A, 'Jibowu Park Hub', 'H-JIB-004', {
        canReceive: false,
        canInspect: false,
        canRelease: false,
        canAddStaff: true,
      }),
    ]).client;
    renderFrame(client, <DashboardScreen />);
    await screen.findByText('Nothing is on its way to this hub right now.');
    expect(screen.queryByRole('navigation', { name: 'Hub actions' })).toBeNull();
  });

  it('says what failed, and offers a retry', async () => {
    client = platform([on('GET', '/park/agent/parcels', () => json({ title: 'x' }, 500))]).client;
    renderFrame(client, <DashboardScreen />);
    expect(await screen.findByText("We couldn't load your parcels")).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Try again' }).length).toBeGreaterThan(0);
  });

  it('shows a loading state before the parcels arrive', async () => {
    client = platform([
      (url) =>
        url.pathname.endsWith('/park/agent/parcels') ? (new Promise(() => undefined) as never) : undefined,
    ]).client;
    renderFrame(client, <DashboardScreen />);
    expect(await screen.findByRole('status', { name: 'Loading parcels' })).toBeTruthy();
  });
});
