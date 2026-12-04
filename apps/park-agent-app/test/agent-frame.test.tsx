// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { expectNoAxeViolations } from './axe';
import {
  HUB_B,
  JIBOWU,
  ME,
  assignment,
  json,
  navigation,
  on,
  platform,
  renderFrame,
  replace,
} from './harness';

let client: ReturnType<typeof platform>['client'];
vi.mock('@komtru/app-kit/react', () => ({ useApiClient: () => client }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace, push: vi.fn() }),
  useParams: () => navigation.params,
  useSearchParams: () => navigation.search,
}));

const assign = vi.fn();
beforeEach(() => {
  Object.defineProperty(window, 'location', { value: { assign }, writable: true });
  window.localStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('the agent frame', () => {
  it('names the hub and its code at the top, whatever the screen', async () => {
    client = platform([]).client;
    const { container } = renderFrame(client, <p>Body</p>, { title: 'Log Arrival' });
    expect(await screen.findByText('Jibowu Park Hub')).toBeTruthy();
    expect(screen.getByText('H-JIB-004')).toBeTruthy();
    expect(screen.getByText('Log Arrival')).toBeTruthy();
    await expectNoAxeViolations(container);
  });

  it('offers no hub picker to an agent at one hub', async () => {
    client = platform([]).client;
    renderFrame(client, <p>Body</p>);
    await screen.findByText('Jibowu Park Hub');
    expect(screen.queryByLabelText('Switch hub')).toBeNull();
  });

  it('lets an agent at two hubs switch, and the top bar follows', async () => {
    const second = assignment(HUB_B, 'Ojota Park Hub', 'H-OJO-002');
    client = platform([], ME, [JIBOWU, second]).client;
    renderFrame(client, <p>Body</p>);
    const picker = await screen.findByLabelText('Switch hub');
    fireEvent.change(picker, { target: { value: HUB_B } });
    expect(await screen.findByText('H-OJO-002')).toBeTruthy();
    expect(window.localStorage.getItem('komtru.park.hub')).toBe(HUB_B);
  });

  it('sends a member of another company to the logistics portal', async () => {
    client = platform([on('POST', '/auth/logout', () => json({}))], {
      ...ME,
      company: { ...ME.company, isDefault: false, name: 'Swift Couriers' },
    }).client;
    renderFrame(client, <p>Body</p>);
    await waitFor(() => {
      expect(assign).toHaveBeenCalled();
    });
    expect(screen.queryByText('Body')).toBeNull();
  });

  it('tells an agent with no hub so, and draws no body', async () => {
    client = platform([], ME, []).client;
    renderFrame(client, <p>Body</p>);
    expect(await screen.findByText('You are not assigned to a hub')).toBeTruthy();
    expect(screen.queryByText('Body')).toBeNull();
  });

  it('says plainly that the hub could not load, and tries again', async () => {
    client = platform([on('GET', '/park/agent/me', () => json({ title: 'x' }, 500))]).client;
    renderFrame(client, <p>Body</p>);
    expect(await screen.findByText("We couldn't load your hub")).toBeTruthy();
    expect(within(document.body).getByRole('button', { name: 'Try again' })).toBeTruthy();
  });

  it('shows the offline banner when the phone has no line', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    client = platform([]).client;
    renderFrame(client, <p>Body</p>);
    expect(await screen.findByText("You're offline")).toBeTruthy();
    expect(screen.getByText(/Komtru has not recorded it until then/)).toBeTruthy();
  });
});
