// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HubProfileScreen } from '../src/screens/HubProfileScreen';
import { ScanScreen } from '../src/screens/ScanScreen';
import { ShiftScreen } from '../src/screens/ShiftScreen';
import { StatementScreen } from '../src/screens/StatementScreen';
import { statementCsv } from '../src/hubs/statement';
import { expectNoAxeViolations } from './axe';
import {
  HUB_A,
  JIBOWU,
  assignment,
  id,
  json,
  navigation,
  on,
  parcel,
  platform,
  problem,
  renderFrame,
  replace,
  type Handler,
} from './harness';

let client: ReturnType<typeof platform>['client'];
vi.mock('@komtru/app-kit/react', () => ({ useApiClient: () => client }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace, push: vi.fn() }),
  useParams: () => navigation.params,
  useSearchParams: () => navigation.search,
}));
beforeEach(() => {
  globalThis.localStorage?.clear();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const MONEY = /₦|\bNGN\b|earning|balance|withdraw|payout|commission|\bfee\b/i;

describe('the hub & agent profile (PA9)', () => {
  it('names the role and what it may do, drops the payout row, and shows no money', async () => {
    client = platform([]).client;
    const { container } = renderFrame(client, <HubProfileScreen />);
    expect(await screen.findByText('Primary Park Agent')).toBeTruthy();
    expect(screen.getByText('Receive, inspect and hand over')).toBeTruthy();
    expect(screen.getByText('Operating hours')).toBeTruthy();
    expect(screen.getByText('Authorization')).toBeTruthy();
    expect(screen.queryByText(/payout account/i)).toBeNull();
    expect(container.textContent).not.toMatch(MONEY);
    await expectNoAxeViolations(container);
  });

  it('offers "+ Add staff" only to an agent who can add staff, with the TrustOps caveat', async () => {
    client = platform([], undefined, [
      assignment(HUB_A, 'Jibowu Park Hub', 'H-JIB-004', { canAddStaff: true }),
    ]).client;
    renderFrame(client, <HubProfileScreen />);
    expect(await screen.findByText('+ Add staff')).toBeTruthy();
    expect(screen.getByText('Requires TrustOps approval before release rights')).toBeTruthy();
    cleanup();

    client = platform([], undefined, [JIBOWU]).client;
    renderFrame(client, <HubProfileScreen />);
    await screen.findByText('Primary Park Agent');
    expect(screen.queryByText('+ Add staff')).toBeNull();
    expect(screen.queryByText(/requires trustops approval/i)).toBeNull();
  });

  it('says a suspended hub is suspended', async () => {
    const suspended = {
      ...JIBOWU,
      hub: { ...JIBOWU.hub, status: 'SUSPENDED' as const },
    };
    client = platform([], undefined, [suspended]).client;
    renderFrame(client, <HubProfileScreen />);
    expect((await screen.findAllByText('Suspended')).length).toBeGreaterThan(0);
  });
});

describe('shift & hours (SP-M31)', () => {
  it('reads the hub state and hours as Komtru holds them, and offers no switch', async () => {
    const withHours = {
      ...JIBOWU,
      hub: { ...JIBOWU.hub, operatingHours: 'Mon–Sat · 7:00 AM–8:00 PM', operatingState: 'FULL' as const },
    };
    client = platform([], undefined, [withHours]).client;
    const { container } = renderFrame(client, <ShiftScreen />);
    expect(await screen.findByText('Mon–Sat · 7:00 AM–8:00 PM')).toBeTruthy();
    expect(screen.getByText('Full')).toBeTruthy();
    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.getByText(/not possible from this app yet/i)).toBeTruthy();
    await expectNoAxeViolations(container);
  });

  it('says the hours are not set when they are not', async () => {
    client = platform([]).client;
    renderFrame(client, <ShiftScreen />);
    expect(await screen.findByText('Not set yet')).toBeTruthy();
  });
});

const log = (items: { n: number; code: string }[]) =>
  json({
    hub: { id: HUB_A, code: 'H-JIB-004', name: 'Jibowu Park Hub' },
    counts: { today: 1, last7Days: 4, last30Days: 30, allTime: 141 },
    items: items.map(({ n, code }) => ({
      parcelId: id(400 + n),
      tradeCode: code,
      hubId: HUB_A,
      releasedAt: '2026-12-08T10:00:00.000Z',
    })),
    page: 1,
    limit: 100,
    total: items.length,
  });

describe('the handover statement (SP-M32)', () => {
  it('is counts and handovers, not commission: no amount, no rate, no pay day', async () => {
    client = platform([on('GET', '/park/agent/handovers', () => log([{ n: 1, code: 'KMT-88213' }]))]).client;
    const { container } = renderFrame(client, <StatementScreen />);
    expect(await screen.findByText('KMT-88213')).toBeTruthy();
    expect(screen.getByText('Last 30 days').nextElementSibling?.textContent).toBe('30');
    expect(container.textContent).not.toMatch(MONEY);
    expect(container.textContent).not.toMatch(/paid every|rate/i);
    expect(await screen.findByRole('button', { name: 'Download statement' })).toBeTruthy();
    await expectNoAxeViolations(container);
  });

  it('writes a file with the handovers as the server recorded them and no amount column', () => {
    const csv = statementCsv('H-JIB-004', [
      { parcelId: id(1), tradeCode: 'KMT-1', hubId: HUB_A, releasedAt: '2026-12-08T10:00:00.000Z' },
      { parcelId: id(2), tradeCode: null, hubId: HUB_A, releasedAt: '2026-12-07T09:00:00.000Z' },
    ]);
    expect(csv.split('\n')[0]).toBe('hub,trade_code,handed_over_at');
    expect(csv).toContain('H-JIB-004,KMT-1,2026-12-08T10:00:00.000Z');
    expect(csv).not.toMatch(/amount|fee|₦/i);
  });

  it('has an empty state, an error state and a disabled download when there is nothing', async () => {
    client = platform([on('GET', '/park/agent/handovers', () => log([]))]).client;
    renderFrame(client, <StatementScreen />);
    expect(await screen.findByText('Nothing to show yet')).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Download statement' }).disabled).toBe(true);
    cleanup();

    client = platform([on('GET', '/park/agent/handovers', () => problem(500, 'INTERNAL', 'Broke'))]).client;
    renderFrame(client, <StatementScreen />);
    expect(await screen.findByText("We couldn't load the statement")).toBeTruthy();
  });
});

const list =
  (items: ReturnType<typeof parcel>[]): Handler =>
  (url, init) => {
    if (init.method !== undefined && init.method !== 'GET') return undefined;
    if (!url.pathname.endsWith('/park/agent/parcels')) return undefined;
    const status = url.searchParams.get('status');
    const rows = status === null ? items : items.filter((p) => p.status === status);
    return json({ items: rows, page: 1, limit: 100, total: rows.length });
  };

describe('scan a parcel (SP-M30)', () => {
  it('shows the match before anything is logged, and links to the arrival with the code', async () => {
    client = platform([
      list([parcel('AWAITING_SOURCE_DROPOFF', { tradeCode: 'KMT-88213', waybill: 'PKG-44821' })]),
    ]).client;
    const { container } = renderFrame(client, <ScanScreen />);
    fireEvent.change(await screen.findByLabelText('Waybill or trade code'), {
      target: { value: 'pkg-44821' },
    });
    expect(await screen.findByText('KMT-88213 · matched')).toBeTruthy();
    const log = screen.getByRole('link', { name: 'Log arrival' });
    expect(log.getAttribute('href')).toBe('/arrival?reference=KMT-88213');
    expect(screen.getByRole('link', { name: 'Type the code instead' })).toBeTruthy();
    await expectNoAxeViolations(container);
  });

  it('says a code the hub does not expect is not expected, and will not log it', async () => {
    client = platform([list([parcel('AT_DESTINATION_HUB', { tradeCode: 'KMT-1' })])]).client;
    renderFrame(client, <ScanScreen />);
    fireEvent.change(await screen.findByLabelText('Waybill or trade code'), {
      target: { value: 'PKG-50012' },
    });
    expect(await screen.findByText('Not expected at this hub')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Log arrival' })).toBeNull();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Log arrival' }).disabled).toBe(true);
  });

  it('does not match a parcel that is at another hub, even with the right code', async () => {
    client = platform([
      list([
        parcel('AT_DESTINATION_HUB', { tradeCode: 'KMT-OTHER', hubId: id(101), destinationHubId: id(101) }),
      ]),
    ]).client;
    renderFrame(client, <ScanScreen />);
    fireEvent.change(await screen.findByLabelText('Waybill or trade code'), {
      target: { value: 'KMT-OTHER' },
    });
    expect(await screen.findByText('Not expected at this hub')).toBeTruthy();
    expect(screen.queryByText('KMT-OTHER · matched')).toBeNull();
  });

  it('does not offer logging to an agent without receive rights', async () => {
    client = platform([list([parcel('AT_DESTINATION_HUB', { tradeCode: 'KMT-1' })])], undefined, [
      assignment(HUB_A, 'Jibowu Park Hub', 'H-JIB-004', { canReceive: false }),
    ]).client;
    renderFrame(client, <ScanScreen />);
    await screen.findByLabelText('Waybill or trade code');
    expect(screen.queryByRole('button', { name: 'Log arrival' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Log arrival' })).toBeNull();
  });

  it('has a loading state and an error state', async () => {
    client = platform([on('GET', '/park/agent/parcels', () => problem(500, 'INTERNAL', 'Broke'))]).client;
    renderFrame(client, <ScanScreen />);
    expect(await screen.findByText("We couldn't load your parcels")).toBeTruthy();
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
    });
  });
});
