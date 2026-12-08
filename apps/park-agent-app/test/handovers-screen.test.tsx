// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HandoversScreen } from '../src/screens/HandoversScreen';
import { expectNoAxeViolations } from './axe';
import { HUB_A, id, json, navigation, on, platform, problem, renderFrame, replace } from './harness';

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

const release = (n: number, code: string) => ({
  parcelId: id(300 + n),
  tradeCode: code,
  hubId: HUB_A,
  releasedAt: '2026-12-08T10:00:00.000Z',
});

const log = (items: ReturnType<typeof release>[], total = items.length) =>
  json({
    hub: { id: HUB_A, code: 'H-JIB-004', name: 'Jibowu Park Hub' },
    counts: { today: 2, last7Days: 9, last30Days: 40, allTime: 120 },
    items,
    page: 1,
    limit: 20,
    total,
  });

describe('the handover log (PE1)', () => {
  it('shows counts per period and the recent releases, for the hub on screen, and no money', async () => {
    const p = platform([on('GET', '/park/agent/handovers', () => log([release(1, 'KMT-88213')]))]);
    client = p.client;
    const { container } = renderFrame(client, <HandoversScreen />);
    expect(await screen.findByText('KMT-88213')).toBeTruthy();
    expect(screen.getByText('Today').nextElementSibling?.textContent).toBe('2');
    expect(screen.getByText('Last 7 days').nextElementSibling?.textContent).toBe('9');
    expect(screen.getByText('All time').nextElementSibling?.textContent).toBe('120');
    // The hub is named by the shell, and asked for by id.
    expect(screen.getByText('Jibowu Park Hub')).toBeTruthy();
    const asked = p.fetchMock.mock.calls.map((call) => String((call as unknown as [string])[0]));
    expect(asked.some((url) => url.includes('/park/agent/handovers') && url.includes(`hubId=${HUB_A}`))).toBe(
      true,
    );
    // C23: not an earning, a balance or a withdrawal anywhere, and no currency sign.
    expect(container.textContent).not.toMatch(
      /₦|\bNGN\b|earning|balance|withdraw|payout|commission|\bfee\b/i,
    );
    expect(screen.queryByRole('button', { name: /withdraw/i })).toBeNull();
    await expectNoAxeViolations(container);
  });

  it('says so when nothing has been handed over, and does not call it an error', async () => {
    client = platform([on('GET', '/park/agent/handovers', () => log([]))]).client;
    renderFrame(client, <HandoversScreen />);
    expect(await screen.findByText('No handovers yet')).toBeTruthy();
  });

  it('shows a loading state, then an error with a way to retry', async () => {
    let calls = 0;
    client = platform([
      on('GET', '/park/agent/handovers', () => {
        calls += 1;
        return calls === 1 ? problem(500, 'INTERNAL', 'Broke') : log([release(2, 'KMT-RETRY')]);
      }),
    ]).client;
    renderFrame(client, <HandoversScreen />);
    expect(await screen.findByText("We couldn't load the handover log")).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('KMT-RETRY')).toBeTruthy();
  });

  it('says the phone is offline when it is', async () => {
    vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
    client = platform([
      on('GET', '/park/agent/handovers', () => problem(503, 'UNAVAILABLE', 'No line')),
    ]).client;
    renderFrame(client, <HandoversScreen />);
    // The screen's own state, not just the shell's banner: it says what to expect and offers the retry.
    expect(await screen.findByText(/Loads when you have a line/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(screen.queryByText("We couldn't load the handover log")).toBeNull();
  });

  it('asks for more when there are older handovers than the page', async () => {
    const p = platform([on('GET', '/park/agent/handovers', () => log([release(3, 'KMT-NEWEST')], 45))]);
    client = p.client;
    renderFrame(client, <HandoversScreen />);
    fireEvent.click(await screen.findByRole('button', { name: 'Show older handovers' }));
    await waitFor(() => {
      const asked = p.fetchMock.mock.calls.map((call) => String((call as unknown as [string])[0]));
      expect(asked.some((url) => url.includes('limit=40'))).toBe(true);
    });
  });
});
