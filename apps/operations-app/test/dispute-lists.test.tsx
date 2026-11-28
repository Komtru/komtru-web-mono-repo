// @vitest-environment jsdom
// The Disputes queue and OP-21 Returns & settlements (F-035).
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DisputeQueue } from '../src/disputes/DisputeQueue';
import { Settlements } from '../src/disputes/Settlements';
import { expectNoAxeViolations } from './axe';
import { SHELL_RULES, answerWith, callsTo, renderWithQuery, staff, type CallFn } from './support/cases';
import { REVIEWER, settlementRow, staffDispute } from './support/disputes';

const router = vi.hoisted(() => ({ replace: vi.fn(), refresh: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router, usePathname: () => '/disputes' }));
const api = vi.hoisted(() => ({ call: vi.fn<CallFn>() }));
vi.mock('@komtru/app-kit/react', () => ({ useApiClient: () => api }));

beforeEach(() => {
  api.call.mockReset();
});
afterEach(cleanup);

describe('the disputes queue', () => {
  it('lists each case with its money and state, and switches views', async () => {
    answerWith(api.call, {
      'GET /admin/me': staff(REVIEWER),
      'GET /admin/disputes/queue': { items: [staffDispute()], nextCursor: null },
    });
    const { container } = renderWithQuery(<DisputeQueue />);
    const table = await screen.findByRole('table', { name: 'Disputes waiting for a decision' });
    expect(within(table).getByText('DIS-088213')).toBeTruthy();
    expect(within(table).getByText('₦195,000')).toBeTruthy();
    expect(within(table).getByText('Needs a decision')).toBeTruthy();
    expect(within(table).getByRole('link', { name: 'Open DIS-088213' }).getAttribute('href')).toBe(
      `/disputes/${staffDispute().id}`,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Appeals' }));
    await waitFor(() =>
      expect(
        callsTo(api.call, '/admin/disputes/queue').some(([, input]) => input.query?.view === 'appeals'),
      ).toBe(true),
    );
    await expectNoAxeViolations(container, SHELL_RULES);
  });

  it('tells a person without the permission that it is not their view', async () => {
    answerWith(api.call, { 'GET /admin/me': staff(['cases.view']) });
    renderWithQuery(<DisputeQueue />);
    expect(await screen.findByText('This section is not part of your role')).toBeTruthy();
    expect(callsTo(api.call, '/admin/disputes/queue')).toHaveLength(0);
  });
});

describe('returns and settlements (OP-21)', () => {
  it('draws the tiles and what each decided case’s money did, and points at the ones that need a person', async () => {
    const stuck = settlementRow(2, {
      money: {
        settledJournalId: settlementRow(2).money.settledJournalId,
        settledAt: settlementRow(2).money.settledAt,
        refund: { ...settlementRow(2).money.refund!, status: 'FAILED' },
      },
    });
    answerWith(api.call, {
      'GET /admin/me': staff(REVIEWER),
      'GET /admin/disputes/settlements': { items: [settlementRow(1), stuck], nextCursor: null },
      'GET /admin/disputes/settlements/summary': { inProgress: 2, needsYou: 1, agreedThisMonth: 4 },
    });
    const { container } = renderWithQuery(<Settlements />);

    const table = await screen.findByRole('table', { name: 'Decided disputes and their money' });
    expect(within(table).getByText('Refund on its way')).toBeTruthy();
    expect(within(table).getByText('Refund failed')).toBeTruthy();
    expect(within(table).getByRole('link', { name: `Open ${stuck.code}` })).toBeTruthy();
    expect(await screen.findByText('4')).toBeTruthy();
    expect(screen.getByText('Refund failed or waiting for a person')).toBeTruthy();
    await expectNoAxeViolations(container, SHELL_RULES);
  });
});
