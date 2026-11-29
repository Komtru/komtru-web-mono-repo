// @vitest-environment jsdom
// OP-45 Watchlists & blocklists and OP-44 Compliance & legal (F-052).
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Compliance } from '../src/risk/Compliance';
import { Watchlists } from '../src/risk/Watchlists';
import { expectNoAxeViolations } from './axe';
import { SHELL_RULES, answerWith, callsTo, renderWithQuery, staff, type CallFn } from './support/cases';
import { ANALYST, COMPLIANCE, READER, hit, watchItem } from './support/risk';

const router = vi.hoisted(() => ({ replace: vi.fn(), refresh: vi.fn(), push: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router, usePathname: () => '/risk/watchlists' }));
const api = vi.hoisted(() => ({ call: vi.fn<CallFn>() }));
vi.mock('@komtru/app-kit/react', () => ({ useApiClient: () => api }));

const LIST = '/admin/risk/watchlist';
const COMPLIANCE_PATH = '/admin/risk/compliance';
const list = (items = [watchItem()]) => ({
  items,
  page: 1,
  limit: 50,
  total: items.length,
  counts: { DEVICE: 41, PHONE: 63, ACCOUNT: 12, HUB: 1 },
});

beforeEach(() => {
  api.call.mockReset();
});
afterEach(cleanup);

describe('watchlists and blocklists (OP-45)', () => {
  it('lists each entry with its reason, effect, end and hits, and the count on every kind', async () => {
    answerWith(api.call, { 'GET /admin/me': staff(READER), [`GET ${LIST}`]: list() });
    const { container } = renderWithQuery(<Watchlists />);
    const table = await screen.findByRole('table', { name: 'Devices on a watchlist or blocklist' });
    expect(within(table).getByText('device •••• 7f3a')).toBeTruthy();
    expect(within(table).getByText('Linked to 3 accounts; chargebacks')).toBeTruthy();
    expect(within(table).getByText('Block')).toBeTruthy();
    expect(within(table).getByText('4')).toBeTruthy();
    for (const label of ['Devices (41)', 'Phone numbers (63)', 'Accounts (12)', 'Hubs (1)']) {
      expect(screen.getByRole('button', { name: label })).toBeTruthy();
    }
    // A reader may look and may not add.
    expect(screen.queryByRole('region', { name: 'Add an entry' })).toBeNull();
    await expectNoAxeViolations(container, SHELL_RULES);
  });

  it('says a phone number’s hits are not counted rather than drawing a zero', async () => {
    answerWith(api.call, {
      'GET /admin/me': staff(READER),
      [`GET ${LIST}`]: list([watchItem({ kind: 'PHONE', display: 'number •••• 9921', hits30d: null })]),
    });
    renderWithQuery(<Watchlists />);
    expect(await screen.findByText('Not counted')).toBeTruthy();
  });

  it('adds an entry with a reason and an end date, and says a block waits for a second approver', async () => {
    answerWith(api.call, {
      'GET /admin/me': staff(ANALYST),
      [`GET ${LIST}`]: list(),
      [`POST ${LIST}`]: { id: watchItem().id, status: 'PENDING_APPROVAL', awaitingApproval: true },
    });
    renderWithQuery(<Watchlists />);
    const form = await screen.findByRole('region', { name: 'Add an entry' });
    const add = within(form).getByRole('button', { name: 'Add entry' });
    expect(add.hasAttribute('disabled')).toBe(true);
    fireEvent.change(within(form).getByLabelText('Value'), { target: { value: ' abcdef0123456789 ' } });
    fireEvent.change(within(form).getByLabelText('Effect'), { target: { value: 'BLOCK' } });
    fireEvent.change(within(form).getByLabelText('Why (required)'), { target: { value: 'Chargebacks' } });
    fireEvent.change(within(form).getByLabelText('Expires'), { target: { value: '90' } });
    expect(within(form).getByText(/Blocking needs a second approver/)).toBeTruthy();
    fireEvent.click(add);

    await waitFor(() => expect(callsTo(api.call, LIST).filter(([e]) => e.method === 'post')).toHaveLength(1));
    expect(callsTo(api.call, LIST).find(([e]) => e.method === 'post')?.[1].body).toEqual({
      kind: 'DEVICE',
      value: 'abcdef0123456789',
      effect: 'BLOCK',
      reason: 'Chargebacks',
      expiresInDays: 90,
    });
    expect(await screen.findByText(/takes effect when a second reviewer approves it/)).toBeTruthy();
  });

  it('lets a different reviewer approve a block that waits, and nobody approve their own', async () => {
    const waiting = watchItem({ status: 'PENDING_APPROVAL', canDecide: true });
    answerWith(api.call, {
      'GET /admin/me': staff(ANALYST),
      [`GET ${LIST}`]: list([waiting]),
      [`POST ${LIST}/:id/approve`]: { id: waiting.id, status: 'ACTIVE', awaitingApproval: false },
    });
    renderWithQuery(<Watchlists />);
    const table = await screen.findByRole('table');
    expect(within(table).getByText('Waiting for a second approver')).toBeTruthy();
    fireEvent.change(within(table).getByLabelText(/^Reason for/), { target: { value: 'Agreed' } });
    fireEvent.click(within(table).getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(callsTo(api.call, `${LIST}/:id/approve`)).toHaveLength(1));
    expect(callsTo(api.call, `${LIST}/:id/approve`)[0]?.[1].body).toEqual({ reason: 'Agreed' });
    cleanup();

    answerWith(api.call, {
      'GET /admin/me': staff(ANALYST),
      [`GET ${LIST}`]: list([watchItem({ status: 'PENDING_APPROVAL', canDecide: false })]),
    });
    renderWithQuery(<Watchlists />);
    const own = await screen.findByRole('table');
    expect(within(own).queryByRole('button', { name: 'Approve' })).toBeNull();
    expect(within(own).getByRole('button', { name: 'Remove' })).toBeTruthy();
  });

  it('is not part of a role without risk.view', async () => {
    answerWith(api.call, { 'GET /admin/me': staff(['cases.view']) });
    renderWithQuery(<Watchlists />);
    expect(await screen.findByText('This section is not part of your role')).toBeTruthy();
    expect(callsTo(api.call, LIST)).toHaveLength(0);
  });
});

describe('compliance and legal (OP-44)', () => {
  const page = (items = [hit()]) => ({
    items,
    page: 1,
    limit: 50,
    total: items.length,
    notYetAvailable: ['DATA_REQUESTS', 'LEGAL_REQUESTS'],
  });

  it('draws the screening hits masked, in a restricted view, and says what it cannot show yet', async () => {
    answerWith(api.call, { 'GET /admin/me': staff(COMPLIANCE), [`GET ${COMPLIANCE_PATH}`]: page() });
    const { container } = renderWithQuery(<Compliance />);
    const table = await screen.findByRole('table', { name: 'Screening hits' });
    expect(within(table).getByText('SCR-000071')).toBeTruthy();
    expect(within(table).getByText('KMT-U-••••9Q')).toBeTruthy();
    expect(screen.getByText(/Only named people can see these cases/)).toBeTruthy();
    expect(screen.getByText(/Data requests and legal requests are not on this page yet/)).toBeTruthy();
    const detail = screen.getByRole('region', { name: 'SCR-000071 · Screening hit' });
    expect(
      within(detail).getByText('Account frozen until the entry ends, and sent to a fraud review'),
    ).toBeTruthy();
    await expectNoAxeViolations(container, SHELL_RULES);
  });

  it('is closed to a role without compliance.view, and asks the platform for nothing', async () => {
    answerWith(api.call, { 'GET /admin/me': staff(ANALYST) });
    renderWithQuery(<Compliance />);
    expect(await screen.findByText('Compliance is not part of your role')).toBeTruthy();
    expect(callsTo(api.call, COMPLIANCE_PATH)).toHaveLength(0);
  });

  it('says so when there are no hits yet', async () => {
    answerWith(api.call, { 'GET /admin/me': staff(COMPLIANCE), [`GET ${COMPLIANCE_PATH}`]: page([]) });
    renderWithQuery(<Compliance />);
    expect(await screen.findByText('No screening hits')).toBeTruthy();
  });
});
