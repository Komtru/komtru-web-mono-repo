// @vitest-environment jsdom
import { cleanup, screen } from '@testing-library/react';
import { onlineManager } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CountStartScreen } from '../src/screens/CountStartScreen';
import { HandoversScreen } from '../src/screens/HandoversScreen';
import { ScanScreen } from '../src/screens/ScanScreen';
import { StatementScreen } from '../src/screens/StatementScreen';
import { navigation, platform, renderFrame, replace } from './harness';

let client: ReturnType<typeof platform>['client'];
vi.mock('@komtru/app-kit/react', () => ({ useApiClient: () => client }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace, push: vi.fn() }),
  useParams: () => navigation.params,
  useSearchParams: () => navigation.search,
}));

// A phone with no line at first load. TanStack's default network mode does not fail such a query: it holds it
// "paused", neither pending data nor an error, so a screen that only branches on `isError` shows a skeleton for
// ever. The fetch here never settles, which is what a dead connection does.
beforeEach(() => {
  vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
  const seen = new Set<string>();
  client = platform([
    // The frame loads while there is a line; the line drops as it answers, so the screen's own query starts
    // offline, which is what holds it "paused".
    (url) => {
      if (/\/(logistics|park\/agent)\/me$/.test(url.pathname)) {
        seen.add(url.pathname);
        if (seen.size === 2) setTimeout(() => onlineManager.setOnline(false), 0);
      }
      return undefined;
    },
    (url) =>
      /\/park\/agent\/(handovers|parcels)$/.test(url.pathname)
        ? new Promise<Response>(() => undefined)
        : undefined,
  ]).client;
});
afterEach(() => {
  cleanup();
  onlineManager.setOnline(true);
  vi.restoreAllMocks();
});

describe.each([
  ['the handover log', <HandoversScreen key="h" />],
  ['the statement', <StatementScreen key="s" />],
  ['your parcels', <ScanScreen key="p" />],
  ['what the hub holds', <CountStartScreen key="c" />],
])('%s with no line on first load', (_what, screenElement) => {
  it('says it is offline with a way to retry, not a skeleton for ever', async () => {
    renderFrame(client, screenElement);
    expect(await screen.findByText(/Loads when you have a line/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  });
});
