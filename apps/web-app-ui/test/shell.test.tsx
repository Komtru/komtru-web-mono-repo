// @vitest-environment jsdom
import type { ApiClient } from '@komtru/api-client';
import { ApiClientProvider } from '@komtru/api-client/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AccountSections } from '../src/shell/AccountSections';
import { AppShell } from '../src/shell/AppShell';
import { ANONYMOUS_VIEWER, type TabId, type Viewer } from '../src/shell/nav';
import { expectNoAxeViolations } from './axe';

const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const viewer = (overrides: Partial<Viewer> = {}): Viewer => ({ ...ANONYMOUS_VIEWER, ...overrides });
const links = { parkUrl: 'https://park.komtru.com' };

const shell = (overrides: Partial<Viewer> = {}, tab: TabId = 'trades') =>
  render(
    <AppShell tab={tab} viewer={viewer(overrides)}>
      <h1>My Trades</h1>
    </AppShell>,
  );

describe('AppShell', () => {
  it('draws the page content once, under one main landmark', () => {
    // The reason the shell composes the navigations instead of rendering `<MobileShell>` and
    // `<DesktopShell>` side by side: two shells means two mains and the content twice.
    const { container } = shell();
    expect(container.querySelectorAll('main')).toHaveLength(1);
    expect(screen.getAllByRole('heading', { name: 'My Trades' })).toHaveLength(1);
  });

  it('carries all three navigations, each under its own name', () => {
    shell();
    expect(screen.getByRole('navigation', { name: 'Sections' })).toBeDefined();
    expect(screen.getByRole('navigation', { name: 'Sections menu' })).toBeDefined();
    expect(screen.getByRole('navigation', { name: 'Sections sidebar' })).toBeDefined();
  });

  it('hides the tab bar from md up and the rails below their own widths', () => {
    const { container } = shell();
    expect(screen.getByRole('navigation', { name: 'Sections' }).className).toContain('md:hidden');
    // The tablet nav's wrapper, because `<TopNav>` is a flex row and `hidden` has to beat that.
    // `<TopNav>` is a `<header>` holding the `<nav>`, so the wrapper is the header's parent.
    const tabletNav = screen.getByRole('navigation', { name: 'Sections menu' });
    expect(tabletNav.closest('header')?.parentElement?.className).toBe('hidden md:block lg:hidden');
    expect(container.querySelector('aside')?.className).toContain('hidden lg:block');
  });

  it('marks the current destination once, in every navigation that is drawn', () => {
    const { container } = shell();
    const current = [...container.querySelectorAll('[aria-current="page"]')];
    // One per navigation: the tab bar, the tablet nav and the sidebar each mark Trades.
    expect(current).toHaveLength(3);
    for (const node of current) expect(node.textContent).toContain('Trades');
  });

  it('marks nothing on a screen that belongs to no tab, rather than guessing one', () => {
    const { container } = render(
      <AppShell viewer={viewer()}>
        <h1>Offline</h1>
      </AppShell>,
    );
    expect(container.querySelectorAll('[aria-current="page"]')).toHaveLength(0);
  });

  it('draws the five destinations in all three navigations, and no Alerts tab', () => {
    shell();
    for (const name of ['Home', 'Trades', 'Messages', 'Account']) {
      expect(screen.getAllByRole('link', { name })).toHaveLength(3);
    }
    // The mobile bar gives Discover's place to Start a trade (owner ruling 2026-11-20).
    expect(screen.getAllByRole('link', { name: 'Discover' })).toHaveLength(2);
    expect(screen.queryByRole('link', { name: 'Explore' })).toBeNull();
    // Alerts is the bell, not a tab: one in the desktop bar and one in the tablet nav.
    expect(screen.getAllByRole('link', { name: 'Alerts' })).toHaveLength(2);
  });

  // Owner ruling 2026-11-20: one navigation for everyone, a certified merchant included.
  it('draws the same five for a certified merchant, and no Shop, Orders or Listings', () => {
    shell({ certifiedMerchant: true });
    for (const name of ['Home', 'Trades', 'Messages', 'Account'])
      expect(screen.getAllByRole('link', { name })).toHaveLength(3);
    for (const name of ['Shop', 'Orders', 'Listings'])
      expect(screen.queryByRole('link', { name })).toBeNull();
  });

  it('raises Start a trade in the middle of the mobile bar, in place of Discover', () => {
    shell();
    const bar = screen.getByRole('navigation', { name: 'Sections' });
    const names = [...bar.querySelectorAll('a')].map(
      (link) => link.getAttribute('aria-label') ?? link.textContent,
    );
    expect(names).toEqual(['Home', 'Trades', 'Start a trade', 'Messages', 'Account']);
    const start = screen.getByRole('link', { name: 'Start a trade' });
    expect(start.getAttribute('href')).toBe('/trade/new');
    expect(start.getAttribute('aria-current')).toBeNull();
    // Just the plus, no caption (owner, 2026-11-20).
    expect(start.textContent).toBe('');
    // Only the mobile bar carries it: the tablet and desktop navigations keep their five.
    expect(screen.getAllByRole('link', { name: 'Start a trade' })).toHaveLength(1);
  });

  it('points Discover at search', () => {
    shell();
    expect(screen.getAllByRole('link', { name: 'Discover' })[0]?.getAttribute('href')).toBe('/search');
  });

  it('collapses the desktop sidebar to icons and expands it again', () => {
    const { container } = shell();
    const aside = container.querySelector('aside');
    fireEvent.click(screen.getByRole('button', { name: 'Collapse navigation' }));
    expect(aside?.className).toContain('w-[64px]');
    fireEvent.click(screen.getByRole('button', { name: 'Collapse navigation' }));
    expect(aside?.className).toContain('w-[180px]');
  });
});

describe('the top bar tools (v2: DX-03, TX-02)', () => {
  // F-083: the switch is back, for everyone, merchants included, and never locked.
  it('draws the Buy/Sell switch for everyone, unlocked, with the current mode pressed', () => {
    shell({ certifiedMerchant: true });
    const switches = screen.getAllByRole('group', { name: 'Buy or sell mode' });
    expect(switches.length).toBeGreaterThan(0);
    for (const group of switches) {
      const buy = within(group).getByRole('button', { name: 'Buy' });
      expect(buy.getAttribute('aria-pressed')).toBe('true');
      expect(buy.getAttribute('aria-disabled')).not.toBe('true');
    }
  });

  it('draws Sell’s destinations in Sell, and marks a trade screen under Orders there', () => {
    render(
      <AppShell tab="trades" mode="sell" viewer={viewer()}>
        <h1>A trade</h1>
      </AppShell>,
    );
    const sidebar = screen.getByRole('navigation', { name: 'Sections sidebar' });
    expect(within(sidebar).getByRole('link', { name: 'Shop' }).getAttribute('href')).toBe('/shop');
    expect(within(sidebar).getByRole('link', { name: 'Payouts' }).getAttribute('href')).toBe(
      '/account/payouts',
    );
    expect(within(sidebar).queryByRole('link', { name: 'Home' })).toBeNull();
    expect(within(sidebar).getByRole('link', { name: 'Orders' }).getAttribute('aria-current')).toBe('page');
  });

  it('remembers a switch to Sell in the mode cookie and opens Shop', () => {
    shell();
    const group = screen.getAllByRole('group', { name: 'Buy or sell mode' })[0];
    if (group === undefined) throw new Error('no switch');
    fireEvent.click(within(group).getByRole('button', { name: 'Sell' }));
    expect(document.cookie).toContain('komtru_mode=sell');
    expect(router.push).toHaveBeenCalledWith('/shop');
    expect(router.refresh).toHaveBeenCalled();
  });

  it('draws each duplicated copy of the tools inside an ancestor that hides it at the other widths', () => {
    shell();
    for (const name of ['Alerts', 'Your account']) {
      for (const link of screen.getAllByRole('link', { name })) {
        expect(link.closest('[class~="hidden"]'), name).not.toBeNull();
      }
    }
    for (const search of screen.getAllByRole('search')) {
      expect(search.closest('[class~="hidden"]')).not.toBeNull();
    }
  });

  it('searches by Trade Code and by words from the one bar', () => {
    shell();
    const search = screen.getByRole('searchbox', { name: 'Search' });
    expect(search.getAttribute('placeholder')).toBe('Search your trades — or enter a Trade Code');
    fireEvent.change(search, { target: { value: 'KMT-88213' } });
    fireEvent.submit(screen.getByRole('search'));
    expect(router.push).toHaveBeenCalledWith('/trades/KMT-88213-NG');

    fireEvent.change(search, { target: { value: 'iphone' } });
    fireEvent.submit(screen.getByRole('search'));
    expect(router.push).toHaveBeenLastCalledWith('/search?q=iphone');
  });

  it('links the bell to Alerts and the profile to Account', () => {
    shell();
    expect(screen.getAllByRole('link', { name: 'Alerts' })[0]?.getAttribute('href')).toBe('/alerts');
    expect(screen.getAllByRole('link', { name: 'Your account' })[0]?.getAttribute('href')).toBe('/account');
  });
});

describe('AppShell chrome', () => {
  it('steps the content padding from mobile through tablet to desktop', () => {
    const { container } = shell();
    const main = container.querySelector('main');
    // `.scr-body`'s 16px, with clearance for the fixed tab bar, its raised Start a trade button and
    // the safe area; `.tweb-content`'s 20px, then `.dweb-content`'s 24px.
    expect(main?.className).toContain('p-[16px]');
    expect(main?.className).toContain('pb-[calc(120px+env(safe-area-inset-bottom,0px))]');
    expect(main?.className).toContain('md:p-[20px]');
    expect(main?.className).toContain('lg:p-[24px]');
  });

  it('lets a route replace the rail, which is what Account does (D9)', () => {
    render(
      <AppShell
        tab="account"
        viewer={viewer()}
        nav={{ label: 'Account', items: [{ label: 'Personal info', href: '/account/personal-info' }] }}
      >
        <h1>Account</h1>
      </AppShell>,
    );
    const sidebar = screen.getByRole('navigation', { name: 'Sections sidebar' });
    expect(sidebar.textContent).toBe('Personal info');
    // The tab bar is still the app's: the person is in Account, not in another app.
    expect(screen.getByRole('navigation', { name: 'Sections' }).textContent).toContain('Messages');
  });

  it('has no serious accessibility violations', async () => {
    const { container } = shell();
    // The two landmark-duplication rules are off here and only here. jsdom applies no stylesheet,
    // so the mobile brand row and the tablet top nav — one page header, drawn at two widths — are
    // both present and both count as a banner; in a browser exactly one of them is displayed and
    // the other is `display:none`, which takes it out of the accessibility tree entirely. The
    // assertions above are what hold that true: each chrome carries the variant that hides it.
    await expectNoAxeViolations(container, ['landmark-no-duplicate-banner', 'landmark-unique']);
  });
});

// The Park Agent row reads the person's application (T-130). Here the platform cannot be reached, which is the case
// that keeps the row the server drew; park-application.test.tsx covers the states it reads.
const unreachable = { call: () => Promise.reject(new Error('no platform')) } as unknown as ApiClient;
const renderSections = (ui: React.ReactElement) =>
  render(ui, {
    wrapper: ({ children }) => (
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ApiClientProvider client={unreachable}>{children}</ApiClientProvider>
      </QueryClientProvider>
    ),
  });

describe('Account’s sections', () => {
  it('splits what every account has from what this person has done', () => {
    renderSections(<AccountSections viewer={viewer({ hasSold: true })} links={links} />);
    expect(screen.getByRole('heading', { name: 'Your account' })).toBeDefined();
    expect(screen.getByRole('heading', { name: 'Selling and Park' })).toBeDefined();
    expect(screen.getByRole('link', { name: 'Payouts' })).toBeDefined();
  });

  it('states the Park Agent row’s state on the row, and leaves the app only once it is active', () => {
    const { rerender } = renderSections(<AccountSections viewer={viewer()} links={links} />);
    expect(screen.getByRole('link', { name: /Park Agent/ }).getAttribute('href')).toBe('/hub/register');

    rerender(<AccountSections viewer={viewer({ parkAgent: 'active' })} links={links} />);
    const active = screen.getByRole('link', { name: /Park Agent/ });
    expect(active.getAttribute('href')).toBe(links.parkUrl);
    expect(active.textContent).toContain('Active');
  });

  it('has no serious accessibility violations', async () => {
    const { container } = renderSections(
      <AccountSections viewer={viewer({ hasSold: true, parkAgent: 'pending' })} links={links} />,
    );
    await expectNoAxeViolations(container);
  });
});
