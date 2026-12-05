// @vitest-environment jsdom
// T-162's list: filterable by status, accept and reject prominent on a REQUESTED package, and the
// four states every data-backed screen owes a person — loading, empty, error and offline.
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PackagesScreen } from '../src/packages/PackagesScreen';
import { expectNoAxeViolations } from './axe';
import {
  ME,
  answer,
  callsTo,
  detail,
  disabled,
  paged,
  pkg,
  problem,
  renderWithQuery,
  setOnline,
  type CallFn,
} from './support/packages';

const api = vi.hoisted(() => ({ call: vi.fn<CallFn>() }));
vi.mock('@komtru/app-kit/react', () => ({ useApiClient: () => api }));
vi.mock('@komtru/api-client/react', () => ({ useSocket: () => ({ socket: null, connected: false }) }));

const LIST = '/logistics/packages';

const ROWS = [
  pkg(1),
  pkg(2, { status: 'ACCEPTED', acceptedAt: '2026-11-18T09:05:00.000Z' }),
  pkg(3, {
    status: 'SHIPPED',
    acceptedAt: '2026-11-18T09:05:00.000Z',
    pickedUpAt: '2026-11-18T11:20:00.000Z',
    packagedAt: '2026-11-18T12:40:00.000Z',
    shippedAt: '2026-11-18T15:00:00.000Z',
    trackingNumber: 'SWD-4471028',
  }),
];

const serve = (extra: Record<string, unknown> = {}) =>
  answer(api.call, { [`GET ${LIST}`]: paged(ROWS), ...extra });

beforeEach(() => {
  api.call.mockReset();
});
afterEach(() => {
  cleanup();
  setOnline(true);
});

describe('PackagesScreen', () => {
  it('names every wait rather than spinning', () => {
    answer(api.call, { [`GET ${LIST}`]: () => new Promise(() => undefined) });
    renderWithQuery(<PackagesScreen me={ME} />);
    expect(screen.getByRole('status').textContent).toMatch(/loading/i);
  });

  it('lists this company’s packages with their stage, and links each one to its detail', async () => {
    serve();
    const { container } = renderWithQuery(<PackagesScreen me={ME} />);

    const link = await screen.findByRole('link', { name: 'KT-0001-AA' });
    expect(link.getAttribute('href')).toBe(`/packages/${ROWS[0]!.id}`);
    for (const [code, stage] of [
      ['KT-0001-AA', 'Requested'],
      ['KT-0002-AA', 'Accepted'],
      ['KT-0003-AA', 'Shipped'],
    ]) {
      const row = within(screen.getByRole('listitem', { name: code }));
      expect(row.getAllByText(stage!).length).toBeGreaterThan(0);
    }
    // The shipped package shows the number the buyer follows it by.
    expect(
      within(screen.getByRole('listitem', { name: 'KT-0003-AA' })).getByText('SWD-4471028'),
    ).toBeDefined();
    await expectNoAxeViolations(container);
  });

  it('gives a board row the towns and the size, and nothing that names anybody', async () => {
    // Owner decision, 2026-12-05: before the accept a company sees the city and the item size.
    serve();
    renderWithQuery(<PackagesScreen me={ME} />);
    await screen.findByRole('link', { name: 'KT-0001-AA' });

    const waiting = within(screen.getByRole('listitem', { name: 'KT-0001-AA' }));
    expect(waiting.getByText('Ikeja, Lagos → Jos, Plateau · Medium')).toBeDefined();
    // The board is a board: no street, no landmark, no name, no number, at any row.
    const board = screen.getByRole('list', { name: 'Packages' }).textContent ?? '';
    for (const leak of ['Allen Avenue', 'Rukuba', 'Chidi', 'Ada', '2348031112222']) {
      expect(board, leak).not.toContain(leak);
    }
  });

  it('never names a company: the platform scopes the list to the session’s own', async () => {
    serve();
    renderWithQuery(<PackagesScreen me={ME} />);
    await screen.findByRole('link', { name: 'KT-0001-AA' });
    expect(callsTo(api.call, 'get', LIST).length).toBeGreaterThan(0);
    for (const [, input] of callsTo(api.call, 'get', LIST)) {
      expect(JSON.stringify(input ?? {})).not.toContain('companyId');
    }
  });

  it('filters by status, and asks the platform rather than the browser', async () => {
    serve();
    renderWithQuery(<PackagesScreen me={ME} />);
    await screen.findByRole('link', { name: 'KT-0001-AA' });

    answer(api.call, { [`GET ${LIST}`]: paged([ROWS[0]]) });
    fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'REQUESTED' } });

    await waitFor(() => {
      expect(
        callsTo(api.call, 'get', LIST).some(([, input]) => {
          const query = (input as { query?: Record<string, unknown> } | undefined)?.query;
          return query?.['status'] === 'REQUESTED';
        }),
      ).toBe(true);
    });
  });

  it('puts accept and reject on a REQUESTED package, and on no other', async () => {
    serve();
    renderWithQuery(<PackagesScreen me={ME} />);
    await screen.findByRole('link', { name: 'KT-0001-AA' });

    const requested = screen.getByRole('listitem', { name: 'KT-0001-AA' });
    expect(within(requested).getByRole('button', { name: 'Accept' })).toBeDefined();
    expect(within(requested).getByRole('button', { name: 'Reject' })).toBeDefined();

    const accepted = screen.getByRole('listitem', { name: 'KT-0002-AA' });
    expect(within(accepted).queryByRole('button', { name: 'Accept' })).toBeNull();
    expect(within(accepted).queryByRole('button', { name: 'Reject' })).toBeNull();
  });

  it('accepts a package from the row, with no body', async () => {
    serve({
      [`POST ${LIST}/:id/accept`]: detail(
        pkg(1, { status: 'ACCEPTED', acceptedAt: '2026-11-19T08:00:00.000Z' }),
      ),
    });
    renderWithQuery(<PackagesScreen me={ME} />);
    await screen.findByRole('link', { name: 'KT-0001-AA' });

    const requested = screen.getByRole('listitem', { name: 'KT-0001-AA' });
    fireEvent.click(within(requested).getByRole('button', { name: 'Accept' }));

    await waitFor(() => expect(callsTo(api.call, 'post', `${LIST}/:id/accept`)).toHaveLength(1));
    const [, input] = callsTo(api.call, 'post', `${LIST}/:id/accept`)[0]!;
    expect(input).toEqual({ params: { id: ROWS[0]!.id } });
  });

  it('will not refuse a package without a reason', async () => {
    serve({ [`POST ${LIST}/:id/reject`]: detail(pkg(1, { status: 'REJECTED' })) });
    renderWithQuery(<PackagesScreen me={ME} />);
    await screen.findByRole('link', { name: 'KT-0001-AA' });

    const requested = screen.getByRole('listitem', { name: 'KT-0001-AA' });
    fireEvent.click(within(requested).getByRole('button', { name: 'Reject' }));
    fireEvent.click(within(requested).getByRole('button', { name: 'Send refusal' }));

    expect(await screen.findByText(/say why in a few words/i)).toBeDefined();
    expect(callsTo(api.call, 'post', `${LIST}/:id/reject`)).toHaveLength(0);
  });

  it('sends the refusal with its reason once one is given', async () => {
    serve({
      [`POST ${LIST}/:id/reject`]: detail(
        pkg(1, {
          status: 'REJECTED',
          rejectedAt: '2026-11-19T08:00:00.000Z',
          rejectionReason: 'Outside our area',
        }),
      ),
    });
    renderWithQuery(<PackagesScreen me={ME} />);
    await screen.findByRole('link', { name: 'KT-0001-AA' });

    const requested = screen.getByRole('listitem', { name: 'KT-0001-AA' });
    fireEvent.click(within(requested).getByRole('button', { name: 'Reject' }));
    fireEvent.change(within(requested).getByLabelText('Why are you refusing it?'), {
      target: { value: 'Outside our area' },
    });
    fireEvent.click(within(requested).getByRole('button', { name: 'Send refusal' }));

    await waitFor(() => expect(callsTo(api.call, 'post', `${LIST}/:id/reject`)).toHaveLength(1));
    const [, input] = callsTo(api.call, 'post', `${LIST}/:id/reject`)[0]!;
    expect(input).toEqual({ params: { id: ROWS[0]!.id }, body: { reason: 'Outside our area' } });
  });

  it('withholds every action while the company is disabled, rather than letting a button 403', async () => {
    serve();
    const { container } = renderWithQuery(<PackagesScreen me={disabled()} />);
    await screen.findByRole('link', { name: 'KT-0001-AA' });

    expect(screen.queryByRole('button', { name: 'Accept' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Reject' })).toBeNull();
    await waitFor(() =>
      expect(api.call.mock.calls.every(([endpoint]) => endpoint.method === 'get')).toBe(true),
    );
    await expectNoAxeViolations(container);
  });

  it('says what an empty list means, and says it differently when a filter made it empty', async () => {
    answer(api.call, { [`GET ${LIST}`]: paged([]) });
    const { container } = renderWithQuery(<PackagesScreen me={ME} />);
    expect(await screen.findByText('No packages yet')).toBeDefined();
    await expectNoAxeViolations(container);

    fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'DELIVERED' } });
    expect(await screen.findByText('No delivered packages')).toBeDefined();
  });

  it('offers the one thing that helps when the read fails', async () => {
    answer(api.call, { [`GET ${LIST}`]: () => Promise.reject(problem('INTERNAL', 500)) });
    const { container } = renderWithQuery(<PackagesScreen me={ME} />);
    expect(await screen.findByText('We could not load your packages')).toBeDefined();
    await expectNoAxeViolations(container);

    serve();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('link', { name: 'KT-0001-AA' })).toBeDefined();
  });

  it('says the device is offline, and that what is on screen is simply older', async () => {
    serve();
    renderWithQuery(<PackagesScreen me={ME} />);
    await screen.findByRole('link', { name: 'KT-0001-AA' });

    setOnline(false);
    const banner = await screen.findByText(/you’re offline/i);
    expect(banner).toBeDefined();
  });
});
