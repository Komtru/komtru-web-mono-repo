// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ParkHub } from '../src/park/ParkHub';
import { ParkHubs } from '../src/park/ParkHubs';
import { expectNoAxeViolations } from './axe';
import { callsTo, type CallFn, SHELL_RULES, answerWith, id, renderWithQuery, staff } from './support/cases';
import { paged } from './support/kyc';
import { DECIDER, VIEWER, hubDetail, hubRow } from './support/park';

const router = vi.hoisted(() => ({ replace: vi.fn(), refresh: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));
const api = vi.hoisted(() => ({ call: vi.fn<CallFn>() }));
vi.mock('@komtru/app-kit/react', () => ({ useApiClient: () => api }));

const HUBS = '/admin/park/hubs';
const HUB = '/admin/park/hubs/:id';
const lifecycle = (a: string) => `/admin/park/hubs/:id/${a}`;
const HUB_ID = id(801);

const fill = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

beforeEach(() => {
  api.call.mockReset();
});
afterEach(cleanup);

describe('All hubs (OP-09)', () => {
  const serveList = (items: unknown[], permissions = VIEWER) =>
    answerWith(api.call, {
      'GET /admin/me': staff(permissions),
      [`GET ${HUBS}`]: paged(items),
      'GET /admin/park/applications/count': { awaitingReview: 0 },
    });

  it('lists each hub with its status, whether it takes parcels, its agent and its review date', async () => {
    serveList([
      hubRow(1),
      hubRow(2, { status: 'SUSPENDED', operatingState: 'UNABLE_TO_RECEIVE', primaryAgent: null }),
    ]);
    const { container } = renderWithQuery(<ParkHubs />);
    const table = await screen.findByRole('table', { name: 'Park hubs' });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(2);
    const first = within(rows[0] as HTMLElement);
    expect(first.getByText('H-YAB-001')).toBeTruthy();
    expect(first.getByText('Active')).toBeTruthy();
    expect(first.getAllByText('Open')).toHaveLength(2);
    expect(first.getByText('KMT-U-PK12C1')).toBeTruthy();
    expect(first.getByRole('link', { name: /Open Jibowu.*H-YAB-001/ }).getAttribute('href')).toBe(
      `/hubs/${HUB_ID}`,
    );
    const second = within(rows[1] as HTMLElement);
    expect(second.getByText('Suspended')).toBeTruthy();
    expect(second.getByText('Unable to receive')).toBeTruthy();
    expect(second.getByText('None')).toBeTruthy();
    await expectNoAxeViolations(container, SHELL_RULES);
  });

  it('filters by status through the platform, and says so when no hub exists', async () => {
    serveList([hubRow(1)]);
    renderWithQuery(<ParkHubs />);
    await screen.findByRole('table', { name: 'Park hubs' });
    fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'SUSPENDED' } });
    await waitFor(() =>
      expect(callsTo(api.call, HUBS).at(-1)?.[1].query).toMatchObject({ status: 'SUSPENDED' }),
    );
    cleanup();
    serveList([]);
    renderWithQuery(<ParkHubs />);
    expect(await screen.findByText('No hubs here')).toBeTruthy();
  });
});

describe('One hub', () => {
  const serveHub = (
    hub: ReturnType<typeof hubDetail>,
    permissions = DECIDER,
    extra: Record<string, unknown> = {},
  ) =>
    answerWith(api.call, {
      'GET /admin/me': staff(permissions),
      [`GET ${HUB}`]: hub,
      'GET /admin/park/applications/count': { awaitingReview: 0 },
      ...extra,
    });

  it('shows the hub, each agent with the rights held, and the log', async () => {
    serveHub(hubDetail(1));
    renderWithQuery(<ParkHub hubId={HUB_ID} />);
    const agents = await screen.findByRole('region', { name: 'Agents' });
    expect(within(agents).getByText(/receive parcels, inspect, release, add staff/)).toBeTruthy();
    expect(within(agents).getByText(/Can: receive parcels$/)).toBeTruthy();
    expect(within(screen.getByRole('region', { name: 'Hub log' })).getByText('Activated')).toBeTruthy();
  });

  it('suspends with a reason, and not without one', async () => {
    serveHub(hubDetail(1), DECIDER, {
      [`POST ${lifecycle('suspend')}`]: {
        hubId: HUB_ID,
        code: 'H-YAB-001',
        status: 'SUSPENDED',
        operatingState: 'UNABLE_TO_RECEIVE',
        reviewDueAt: null,
      },
    });
    renderWithQuery(<ParkHub hubId={HUB_ID} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Suspend' }));
    const submit = screen.getAllByRole('button', { name: 'Suspend' }).at(-1) as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    fill('Reason', 'Complaints about missing parcels');
    fireEvent.click(submit);
    await waitFor(() => expect(callsTo(api.call, lifecycle('suspend'))).toHaveLength(1));
    expect(callsTo(api.call, lifecycle('suspend'))[0]?.[1].body).toEqual({
      reason: 'Complaints about missing parcels',
    });
  });

  it('changes the primary agent to another active agent', async () => {
    serveHub(hubDetail(1), DECIDER, {
      [`POST ${lifecycle('change-primary')}`]: {
        hubId: HUB_ID,
        code: 'H-YAB-001',
        status: 'ACTIVE',
        operatingState: 'OPEN',
        reviewDueAt: null,
      },
    });
    renderWithQuery(<ParkHub hubId={HUB_ID} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Change primary agent' }));
    fill('New primary agent', id(351));
    fill('Reason', 'Agent moved on');
    const submit = screen
      .getAllByRole('button', { name: 'Change primary agent' })
      .at(-1) as HTMLButtonElement;
    fireEvent.click(submit);
    await waitFor(() => expect(callsTo(api.call, lifecycle('change-primary'))).toHaveLength(1));
    expect(callsTo(api.call, lifecycle('change-primary'))[0]?.[1].body).toEqual({
      reason: 'Agent moved on',
      newPrimaryUserId: id(351),
    });
  });

  it('offers reinstate and close on a suspended hub, and reopen on a closed one', async () => {
    serveHub(hubDetail(1, { status: 'SUSPENDED', operatingState: 'UNABLE_TO_RECEIVE' }));
    renderWithQuery(<ParkHub hubId={HUB_ID} />);
    const group = await screen.findByRole('group', { name: 'Hub actions' });
    expect(
      within(group)
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['Reinstate', 'Close']);
    cleanup();
    serveHub(hubDetail(1, { status: 'PENDING', operatingState: 'CLOSED' }));
    renderWithQuery(<ParkHub hubId={HUB_ID} />);
    expect(
      within(await screen.findByRole('group', { name: 'Hub actions' }))
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['Reopen']);
  });

  it('shows a read-only role the hub with no actions', async () => {
    serveHub(hubDetail(1), VIEWER);
    renderWithQuery(<ParkHub hubId={HUB_ID} />);
    expect(await screen.findByText(/can read Park hubs but not change them/)).toBeTruthy();
    expect(screen.queryByRole('group', { name: 'Hub actions' })).toBeNull();
  });
});
