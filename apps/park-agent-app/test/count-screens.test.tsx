// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ActionProviderModule from '../src/queue/ActionProvider';
import { CountScanScreen } from '../src/screens/CountScanScreen';
import { CountStartScreen } from '../src/screens/CountStartScreen';
import { CountSummaryScreen } from '../src/screens/CountSummaryScreen';
import { loadCount, loadLast } from '../src/hubs/count';
import { expectNoAxeViolations } from './axe';
import {
  HUB_A,
  HUB_B,
  assignment,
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
const push = vi.fn();
vi.mock('@komtru/app-kit/react', () => ({ useApiClient: () => client }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace, push }),
  useParams: () => navigation.params,
  useSearchParams: () => navigation.search,
}));
// Lets a test make the Nth queueing call fail, the way a full or locked phone store would.
const failing = { onCall: 0, calls: 0 };
vi.mock('../src/queue/ActionProvider', async (importOriginal) => {
  const real = await importOriginal<typeof ActionProviderModule>();
  return {
    ...real,
    useActions: () => {
      const actions = real.useActions();
      return {
        ...actions,
        submit: (endpoint: Parameters<typeof actions.submit>[0], input: unknown) => {
          failing.calls += 1;
          if (failing.calls === failing.onCall) return Promise.reject(new Error('store full'));
          return actions.submit(endpoint, input);
        },
      };
    },
  };
});
beforeEach(() => {
  failing.onCall = 0;
  failing.calls = 0;
  globalThis.localStorage?.clear();
  push.mockClear();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const held = [
  parcel('AT_DESTINATION_HUB', { tradeCode: 'KMT-88213', waybill: 'PKG-44821' }),
  parcel('AT_SOURCE_HUB', { tradeCode: 'KMT-88301', waybill: 'PKG-44822' }),
  parcel('EXCEPTION', {
    tradeCode: 'KMT-90001',
    waybill: 'RTN-719311',
    statusBeforeException: 'AT_SOURCE_HUB',
  }),
  // Not in custody: never expected on the shelves.
  parcel('IN_TRANSIT', { tradeCode: 'KMT-ONWAY' }),
  parcel('RELEASED', { tradeCode: 'KMT-GONE' }),
  // Another hub's.
  parcel('AT_DESTINATION_HUB', { tradeCode: 'KMT-ELSEWHERE', hubId: HUB_B }),
];

const list =
  (items: ReturnType<typeof parcel>[]): Handler =>
  (url, init) => {
    if (init.method !== undefined && init.method !== 'GET') return undefined;
    if (!url.pathname.endsWith('/park/agent/parcels')) return undefined;
    const status = url.searchParams.get('status');
    const rows = status === null ? items : items.filter((p) => p.status === status);
    return json({ items: rows, page: 1, limit: 100, total: rows.length });
  };

describe('count the hub — start (SP-M43)', () => {
  it('expects exactly what is in custody at this hub, frozen included, and starts a count', async () => {
    client = platform([list(held)]).client;
    const { container } = renderFrame(client, <CountStartScreen />);
    expect(await screen.findByText('Weekly count')).toBeTruthy();
    expect(screen.getByText('Expected').nextElementSibling?.textContent).toBe('3');
    expect(screen.getByText('Frozen').nextElementSibling?.textContent).toBe('1');
    expect(screen.getByText('Not on this phone yet')).toBeTruthy();
    await expectNoAxeViolations(container);

    fireEvent.click(screen.getByRole('button', { name: 'Start counting' }));
    expect(push).toHaveBeenCalledWith('/count/scan');
    const stored = loadCount(HUB_A);
    expect(stored?.expected.map((e) => e.tradeCode).sort()).toEqual(['KMT-88213', 'KMT-88301', 'KMT-90001']);
  });

  it('offers to continue a count in progress', async () => {
    client = platform([list(held)]).client;
    const first = renderFrame(client, <CountStartScreen />);
    fireEvent.click(await screen.findByRole('button', { name: 'Start counting' }));
    first.unmount();
    renderFrame(client, <CountStartScreen />);
    expect(await screen.findByRole('link', { name: /Continue counting \(0 of 3\)/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Start again' })).toBeTruthy();
  });

  it('has an error state with a retry', async () => {
    client = platform([on('GET', '/park/agent/parcels', () => problem(500, 'INTERNAL', 'Broke'))]).client;
    renderFrame(client, <CountStartScreen />);
    expect(await screen.findByText("We couldn't load what the hub holds")).toBeTruthy();
  });
});

const startCountedAt = async () => {
  client = platform([list(held)]).client;
  const first = renderFrame(client, <CountStartScreen />);
  fireEvent.click(await screen.findByRole('button', { name: 'Start counting' }));
  first.unmount();
};

const typeCode = (code: string) => {
  fireEvent.change(screen.getByLabelText('Type a waybill or trade code'), { target: { value: code } });
  fireEvent.click(screen.getByRole('button', { name: 'Add to the count' }));
};

describe('count the hub — scanning (SP-M44)', () => {
  it('shows progress, found, not-on-our-list and still-to-find, and counts a frozen parcel unopened', async () => {
    await startCountedAt();
    const { container } = renderFrame(client, <CountScanScreen />);
    expect(await screen.findByText('0 of 3 found')).toBeTruthy();
    typeCode('pkg-44821');
    typeCode('RTN-719311');
    typeCode('PKG-50012');
    expect(await screen.findByText('2 of 3 found')).toBeTruthy();
    const found = screen.getByRole('region', { name: 'Found' });
    expect(within(found).getByText('KMT-88213')).toBeTruthy();
    expect(within(found).getByText('Frozen · counted, not opened')).toBeTruthy();
    expect(
      within(screen.getByRole('region', { name: 'Not on our list' })).getByText('PKG-50012'),
    ).toBeTruthy();
    const still = screen.getByRole('region', { name: 'Still to find' });
    expect(within(still).getByText('KMT-88301')).toBeTruthy();
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('2');
    await expectNoAxeViolations(container);
    expect(loadCount(HUB_A)?.found).toHaveLength(2);
  });

  it('sends nothing to the server while counting', async () => {
    const p = platform([list(held)]);
    client = p.client;
    const first = renderFrame(client, <CountStartScreen />);
    fireEvent.click(await screen.findByRole('button', { name: 'Start counting' }));
    first.unmount();
    renderFrame(client, <CountScanScreen />);
    await screen.findByText('0 of 3 found');
    typeCode('KMT-88213');
    expect(p.writes).toEqual([]);
  });

  it('says there is no count in progress rather than drawing an empty one', async () => {
    client = platform([list(held)]).client;
    renderFrame(client, <CountScanScreen />);
    expect(await screen.findByText('No count in progress')).toBeTruthy();
  });

  it('goes to the summary', async () => {
    await startCountedAt();
    renderFrame(client, <CountScanScreen />);
    fireEvent.click(await screen.findByRole('button', { name: 'Finish the count' }));
    expect(push).toHaveBeenCalledWith('/count/summary');
  });
});

describe('count the hub — summary (SP-M45)', () => {
  const countUpTo = async (scanned: string[]) => {
    await startCountedAt();
    const scanning = renderFrame(client, <CountScanScreen />);
    await screen.findByText('0 of 3 found');
    for (const code of scanned) typeCode(code);
    await screen.findByText(`${String(scanned.filter((c) => !c.startsWith('PKG-5')).length)} of 3 found`);
    scanning.unmount();
  };

  it('names matched, missing, extra and frozen, and asks why each missing parcel is missing', async () => {
    await countUpTo(['KMT-88213', 'RTN-719311', 'PKG-50012']);
    const { container } = renderFrame(client, <CountSummaryScreen />);
    expect(await screen.findByText('Almost done')).toBeTruthy();
    expect(screen.getByText('Matched').nextElementSibling?.textContent).toBe('2');
    expect(screen.getByText('Missing').nextElementSibling?.textContent).toBe('1');
    expect(screen.getByText('Extra').nextElementSibling?.textContent).toBe('1');
    expect(screen.getByText('Frozen').nextElementSibling?.textContent).toBe('1');
    expect(screen.getByText('KMT-88301 is missing')).toBeTruthy();
    expect(screen.getByLabelText("I can't find it")).toBeTruthy();
    // It cannot be sent until the missing parcel is explained.
    expect(
      screen.getByRole<HTMLButtonElement>('button', { name: 'Save the count on this phone' }).disabled,
    ).toBe(true);
    await expectNoAxeViolations(container);
  });

  it('reports a parcel the agent cannot find as an incident through the queue, with a stable key, and says what stays on the phone', async () => {
    await countUpTo(['KMT-88213', 'RTN-719311']);
    const p = platform([
      list(held),
      on('POST', /\/exceptions$/, () =>
        json({ parcelId: held[1]?.id, status: 'EXCEPTION', hubId: HUB_A, replayed: false, caseId: null }),
      ),
    ]);
    client = p.client;
    renderFrame(client, <CountSummaryScreen />);
    fireEvent.click(await screen.findByLabelText("I can't find it"));
    fireEvent.click(screen.getByRole('button', { name: 'Save the count on this phone' }));
    expect(await screen.findByText('Count saved on this phone')).toBeTruthy();
    await waitFor(() => {
      expect(p.writes).toHaveLength(1);
    });
    const [write] = p.writes;
    expect(write?.path).toBe(`/v1/park/agent/parcels/${String(held[1]?.id)}/exceptions`.replace('/v1', ''));
    expect(write?.key).toMatch(/\S/);
    expect(String((write?.body as { note: string }).note)).toMatch(
      /Raised from a hub count at Jibowu Park Hub \(H-JIB-004\)/,
    );
    expect(await screen.findByText('Recorded by Komtru')).toBeTruthy();
    expect(loadLast(HUB_A)?.differences).toBe(1);
    expect(loadCount(HUB_A)?.sent).toBe(true);
  });

  it('raises no incident when the agent has no right to, and says it stays on the phone', async () => {
    await countUpTo(['KMT-88213', 'RTN-719311']);
    const readOnly = assignment(HUB_A, 'Jibowu Park Hub', 'H-JIB-004', {
      canReceive: false,
      canInspect: false,
      canRelease: false,
    });
    const p = platform([list(held)], undefined, [readOnly]);
    client = p.client;
    renderFrame(client, <CountSummaryScreen />);
    fireEvent.click(await screen.findByLabelText("I can't find it"));
    expect(await screen.findByText('You can’t report incidents here')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Save the count on this phone' }));
    expect(await screen.findByText('Count saved on this phone')).toBeTruthy();
    expect(p.writes).toEqual([]);
    expect(screen.queryByText('Recorded by Komtru')).toBeNull();
    expect(screen.queryByText(/could not be recorded|Not recorded|rejected/i)).toBeNull();
    expect(loadCount(HUB_A)?.sent).toBe(true);
  });

  it('queues each report once on a double tap', async () => {
    await countUpTo(['KMT-88213', 'RTN-719311']);
    const p = platform([
      list(held),
      on('POST', /\/exceptions$/, () =>
        json({ parcelId: held[1]?.id, status: 'EXCEPTION', hubId: HUB_A, replayed: false, caseId: null }),
      ),
    ]);
    client = p.client;
    renderFrame(client, <CountSummaryScreen />);
    fireEvent.click(await screen.findByLabelText("I can't find it"));
    const button = screen.getByRole('button', { name: 'Save the count on this phone' });
    // Both taps land before React has drawn the disabled button, as a quick double tap can.
    act(() => {
      fireEvent.click(button);
      fireEvent.click(button);
    });
    expect(await screen.findByText('Count saved on this phone')).toBeTruthy();
    await waitFor(() => {
      expect(p.writes).toHaveLength(1);
    });
    expect(failing.calls).toBe(1);
  });

  it('keeps the receipt after a reload', async () => {
    await countUpTo(['KMT-88213', 'RTN-719311']);
    const p = platform([
      list(held),
      on('POST', /\/exceptions$/, () =>
        json({ parcelId: held[1]?.id, status: 'EXCEPTION', hubId: HUB_A, replayed: false, caseId: null }),
      ),
    ]);
    client = p.client;
    const first = renderFrame(client, <CountSummaryScreen />);
    fireEvent.click(await screen.findByLabelText("I can't find it"));
    fireEvent.click(screen.getByRole('button', { name: 'Save the count on this phone' }));
    expect(await screen.findByText('Count saved on this phone')).toBeTruthy();
    expect(Object.keys(loadCount(HUB_A)?.actionIds ?? {})).toEqual([String(held[1]?.id)]);
    first.unmount();
    // The same phone, a new page load: the saved count, and its receipt entry, are read back.
    renderFrame(client, <CountSummaryScreen />);
    expect(await screen.findByText('Count saved on this phone')).toBeTruthy();
    expect(loadCount(HUB_A)?.sent).toBe(true);
  });

  it('does not say saved when queueing fails part way, keeps what was queued and does not queue it twice on retry', async () => {
    const two = [
      parcel('AT_DESTINATION_HUB', { tradeCode: 'KMT-88213', waybill: 'PKG-44821' }),
      parcel('AT_SOURCE_HUB', { tradeCode: 'KMT-88301', waybill: 'PKG-44822' }),
      parcel('AT_SOURCE_HUB', { tradeCode: 'KMT-88302', waybill: 'PKG-44823' }),
    ];
    client = platform([list(two)]).client;
    const start = renderFrame(client, <CountStartScreen />);
    fireEvent.click(await screen.findByRole('button', { name: 'Start counting' }));
    start.unmount();
    const p = platform([
      list(two),
      on('POST', /\/exceptions$/, () =>
        json({ parcelId: two[1]?.id, status: 'EXCEPTION', hubId: HUB_A, replayed: false, caseId: null }),
      ),
    ]);
    client = p.client;
    failing.onCall = 2;
    renderFrame(client, <CountSummaryScreen />);
    for (const box of await screen.findAllByLabelText("I can't find it")) fireEvent.click(box);
    const save = (): void => {
      fireEvent.click(screen.getByRole('button', { name: 'Save the count on this phone' }));
    };
    save();
    expect(await screen.findByText('Not everything was queued')).toBeTruthy();
    expect(screen.queryByText('Count saved on this phone')).toBeNull();
    expect(loadCount(HUB_A)?.sent).toBe(false);
    expect(Object.keys(loadCount(HUB_A)?.actionIds ?? {})).toHaveLength(1);
    save();
    expect(await screen.findByText('Count saved on this phone')).toBeTruthy();
    await waitFor(() => {
      expect(p.writes).toHaveLength(3);
    });
    expect(new Set(p.writes.map((w) => w.path)).size).toBe(3);
  });

  it('sends no incident for "a courier took it" or "something else", only keeps the count', async () => {
    await countUpTo(['KMT-88213', 'RTN-719311']);
    const p = platform([list(held)]);
    client = p.client;
    renderFrame(client, <CountSummaryScreen />);
    fireEvent.click(await screen.findByLabelText("A courier collected it; the scan wasn't done"));
    fireEvent.click(screen.getByRole('button', { name: 'Save the count on this phone' }));
    expect(await screen.findByText('Count saved on this phone')).toBeTruthy();
    expect(p.writes).toEqual([]);
  });

  it('says everything matched when it did', async () => {
    await countUpTo(['KMT-88213', 'KMT-88301', 'RTN-719311']);
    renderFrame(client, <CountSummaryScreen />);
    expect(await screen.findByText('Everything matches')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Save the count on this phone' }));
    expect(await screen.findByText(/Everything matched/)).toBeTruthy();
    expect(loadLast(HUB_A)?.allMatched).toBe(true);
  });

  it('says there is no count to summarise when none was started', async () => {
    client = platform([list(held)]).client;
    renderFrame(client, <CountSummaryScreen />);
    expect(await screen.findByText('No count to summarise')).toBeTruthy();
  });
});
