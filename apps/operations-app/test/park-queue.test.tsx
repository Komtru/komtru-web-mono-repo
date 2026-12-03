// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ParkQueue } from '../src/park/ParkQueue';
import { expectNoAxeViolations } from './axe';
import { callsTo, type CallFn, SHELL_RULES, answerWith, id, renderWithQuery, staff } from './support/cases';
import { HOURS_AGO, paged } from './support/kyc';
import { VIEWER, queueRow } from './support/park';

const router = vi.hoisted(() => ({ replace: vi.fn(), refresh: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));
const api = vi.hoisted(() => ({ call: vi.fn<CallFn>() }));
vi.mock('@komtru/app-kit/react', () => ({ useApiClient: () => api }));

const QUEUE = '/admin/park/applications';

const rows = [
  queueRow(1, { slaDueAt: '2000-01-01T00:00:00.000Z', submittedAt: HOURS_AGO(30), submissionCount: 2 }),
  queueRow(2, { origin: 'TRUSTOPS_REGISTERED', status: 'IN_REVIEW', caseState: 'INVESTIGATING' }),
  queueRow(3, { operatorName: 'Ojota Park', status: 'CHANGES_REQUESTED', caseState: 'CLOSED' }),
];

const serve = (permissions = VIEWER, items: unknown[] = rows) =>
  answerWith(api.call, {
    'GET /admin/me': staff(permissions),
    [`GET ${QUEUE}`]: paged(items),
    'GET /admin/park/applications/count': { awaitingReview: 2 },
  });

beforeEach(() => {
  api.call.mockReset();
});
afterEach(cleanup);

describe('Park network applications, the queue (OP-07)', () => {
  it('lists each application with its hub, city, origin, status and clock, opening its review', async () => {
    serve();
    const { container } = renderWithQuery(<ParkQueue />);
    const table = await screen.findByRole('table', { name: 'Park hub applications' });
    const bodyRows = within(table).getAllByRole('row').slice(1);
    expect(bodyRows).toHaveLength(3);

    const first = within(bodyRows[0] as HTMLElement);
    expect(first.getByText('Jibowu Motor Park · Terminal 2')).toBeTruthy();
    expect(first.getByText(/C-003101 · KMT-U-PK12C1 · submission 2/)).toBeTruthy();
    expect(first.getByText('Yaba, Lagos')).toBeTruthy();
    expect(first.getByText('Applied by the agent')).toBeTruthy();
    expect(first.getByText('Awaiting review')).toBeTruthy();
    expect(first.getByText('Overdue')).toBeTruthy();
    expect(
      first
        .getByRole('link', { name: /Review Jibowu Motor Park · Terminal 2 C-003101/ })
        .getAttribute('href'),
    ).toBe(`/custody/applications/${id(701)}`);

    expect(within(bodyRows[1] as HTMLElement).getByText('Registered by TrustOps')).toBeTruthy();
    const third = within(bodyRows[2] as HTMLElement);
    expect(third.getByText('Waiting on the applicant')).toBeTruthy();
    expect(third.getByText('Stopped')).toBeTruthy();
    await expectNoAxeViolations(container, SHELL_RULES);
  });

  it('asks for what awaits a person, then for exactly the status a chip names', async () => {
    serve();
    renderWithQuery(<ParkQueue />);
    await screen.findByRole('table', { name: 'Park hub applications' });
    expect(callsTo(api.call, QUEUE)[0]?.[1].query).toMatchObject({ show: 'open', page: 1 });
    expect(callsTo(api.call, QUEUE)[0]?.[1].query).not.toHaveProperty('status');

    fireEvent.click(screen.getByRole('button', { name: 'Rejected' }));
    await waitFor(() =>
      expect(callsTo(api.call, QUEUE).at(-1)?.[1].query).toMatchObject({ status: 'REJECTED', show: 'all' }),
    );
  });

  it('says so when nothing is waiting, and when the role does not include the queue', async () => {
    serve(VIEWER, []);
    renderWithQuery(<ParkQueue />);
    expect(await screen.findByText('No applications here')).toBeTruthy();
    cleanup();
    api.call.mockReset();

    serve(['logistics.manage']);
    renderWithQuery(<ParkQueue />);
    expect(await screen.findByText('Park applications are not part of your role')).toBeTruthy();
    expect(callsTo(api.call, QUEUE)).toHaveLength(0);
  });
});
