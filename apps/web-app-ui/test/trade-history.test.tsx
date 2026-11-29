// @vitest-environment jsdom
// F-031 (SP-M21): every trade the person has, by month, with a filter by outcome and a search over what is loaded.
// Built over `GET /trades`; the platform has no search or outcome filter, so both are applied to the pages read.
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TradeHistory } from '../src/trade/lifecycle/TradeHistory';
import { expectNoAxeViolations } from './axe';
import {
  SHELL_RULES,
  answerWith,
  callsTo,
  counterparty,
  id,
  listItem,
  renderWithApi,
  type CallFn,
} from './support/trade';

const api = vi.hoisted(() => ({ call: vi.fn<CallFn>() }));
beforeEach(() => {
  api.call.mockReset();
});
afterEach(cleanup);

const closed = (n: number, status: string, over: Record<string, unknown> = {}) =>
  listItem(n, { status, attention: null, awaiting: null, ...over });
const list = (items: unknown[], nextCursor: string | null = null) => ({
  'GET /trades': { items, nextCursor },
});

const completed = closed(1, 'SETTLED', {
  item: { title: 'iPhone 13 Pro', categoryCode: null, categoryName: null },
  counterparty: counterparty({ displayName: 'TechEdge NG', username: 'techedge' }),
  updatedAt: '2026-10-06T10:00:00.000Z',
});
const cancelled = closed(2, 'CANCELLED', {
  item: { title: 'Ankara set', categoryCode: null, categoryName: null },
  counterparty: counterparty({ displayName: 'Zaza Fashion', username: 'zaza' }),
  updatedAt: '2026-10-02T10:00:00.000Z',
});
const earlier = closed(3, 'DISPUTED', {
  item: { title: 'Galaxy Buds Pro', categoryCode: null, categoryName: null },
  updatedAt: '2026-09-28T10:00:00.000Z',
});

describe('Trade history (SP-M21)', () => {
  it('groups trades by month and says what became of each', async () => {
    answerWith(api.call, list([completed, cancelled, earlier]));
    const { container } = renderWithApi(api.call, <TradeHistory />);
    expect(await screen.findByRole('heading', { name: 'History' })).toBeTruthy();
    expect(await screen.findByText('October 2026')).toBeTruthy();
    expect(screen.getByText('September 2026')).toBeTruthy();
    const rows = screen.getAllByRole('listitem');
    expect(rows).toHaveLength(3);
    expect(rows[0]?.textContent).toContain('iPhone 13 Pro');
    expect(rows[0]?.textContent).toContain('6 Oct');
    expect(callsTo(api.call, 'GET', '/trades')[0]?.query).toEqual({ state: 'ALL', limit: 20 });
    await expectNoAxeViolations(container, SHELL_RULES);
  });

  it('filters by outcome', async () => {
    answerWith(api.call, list([completed, cancelled, earlier]));
    renderWithApi(api.call, <TradeHistory />);
    await screen.findByText(/iPhone 13 Pro/);
    fireEvent.click(screen.getByRole('button', { name: 'Cancelled' }));
    expect(screen.queryByText(/iPhone 13 Pro/)).toBeNull();
    expect(screen.getByText(/Ankara set/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Disputed' }));
    expect(screen.getByText(/Galaxy Buds Pro/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Completed' }));
    expect(screen.getByText(/iPhone 13 Pro/)).toBeTruthy();
  });

  it('searches by item, party or code', async () => {
    answerWith(api.call, list([completed, cancelled]));
    renderWithApi(api.call, <TradeHistory />);
    await screen.findByText(/iPhone 13 Pro/);
    const box = screen.getByRole('searchbox', { name: 'Search by item, seller or code' });
    fireEvent.change(box, { target: { value: 'zaza' } });
    expect(screen.queryByText(/iPhone 13 Pro/)).toBeNull();
    expect(screen.getByText(/Ankara set/)).toBeTruthy();
    fireEvent.change(box, { target: { value: 'kmt-9000100' } });
    expect(screen.getByText(/iPhone 13 Pro/)).toBeTruthy();
    fireEvent.change(box, { target: { value: 'nothing matches this' } });
    expect(screen.getByText('No trades match')).toBeTruthy();
  });

  it('opens a trade, reads on for a search, offers the statement, and says when there are none', async () => {
    answerWith(api.call, list([completed]));
    renderWithApi(api.call, <TradeHistory />);
    const row = await screen.findByRole('link', { name: /iPhone 13 Pro/ });
    expect(row.getAttribute('href')).toBe(`/trade/${id(1)}`);
    expect(screen.getByRole('link', { name: 'Export statement' }).getAttribute('href')).toBe(
      '/account/statements',
    );
    cleanup();
    answerWith(api.call, list([]));
    renderWithApi(api.call, <TradeHistory />);
    expect(await screen.findByText('No trades yet')).toBeTruthy();
  });

  it('keeps reading pages while a search is typed, so it covers every trade', async () => {
    answerWith(api.call, {
      'GET /trades': (input: { query?: { cursor?: string } }) =>
        input.query?.cursor === undefined
          ? { items: [completed], nextCursor: 'c2' }
          : { items: [cancelled], nextCursor: null },
    });
    renderWithApi(api.call, <TradeHistory />);
    await screen.findByText(/iPhone 13 Pro/);
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'ankara' } });
    await waitFor(() => {
      expect(screen.getByText(/Ankara set/)).toBeTruthy();
    });
  });
});
