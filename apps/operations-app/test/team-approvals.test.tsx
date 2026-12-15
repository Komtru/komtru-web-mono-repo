// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Approvals, approveBlock, declineBlock } from '../src/team/Approvals';
import { expectNoAxeViolations } from './axe';
import {
  ME,
  SHELL_RULES,
  answerWith,
  callsTo,
  id,
  renderWithQuery,
  staff,
  type CallFn,
} from './support/cases';
import { paged } from './support/kyc';
import { ADA_ID, ALL_TEAM, NO_TEAM, approval } from './support/team';

const router = vi.hoisted(() => ({ replace: vi.fn(), refresh: vi.fn(), push: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));
const api = vi.hoisted(() => ({ call: vi.fn<CallFn>() }));
vi.mock('@komtru/app-kit/react', () => ({ useApiClient: () => api }));

const APPROVALS = '/admin/approvals';
const APPROVE = '/admin/approvals/:approvalId/approve';
const REJECT = '/admin/approvals/:approvalId/reject';

beforeEach(() => {
  api.call.mockReset();
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, value: true });
});
afterEach(cleanup);

const OTHER = approval(1);
const MINE = approval(2, { requestedBy: ME, action: 'MFA_RESET', reason: 'Lost their phone' });
const AIMED_AT_ME = approval(3, { subjectUserId: ME });
const MFA = approval(4, { action: 'MFA_RESET', reason: 'Lost their phone' });
const MY_GRANT = approval(5, { requestedBy: ME, action: 'ROLE_GRANT' });

const serve = (rows = [OTHER, MINE], extra: Record<string, unknown> = {}, permissions = ALL_TEAM) =>
  answerWith(api.call, {
    'GET /admin/me': staff(permissions),
    [`GET ${APPROVALS}`]: ({ query }: { query?: Record<string, unknown> }) =>
      paged(rows.filter((row) => row.state === (query?.['status'] ?? 'PENDING'))),
    ...extra,
  });

const fill = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe('the platform’s two-person rule, as the screen mirrors it', () => {
  it('stops approving your own request and anything aimed at you', () => {
    expect(approveBlock(MINE, ME)).toMatch(/requested yourself/);
    expect(approveBlock(AIMED_AT_ME, ME)).toMatch(/aimed at you/);
    expect(approveBlock(OTHER, ME)).toBeNull();
    expect(approveBlock(OTHER, undefined)).toBeNull();
  });

  // Owner ruling, 2026-12-15. The one request you may sign yourself, because the people who would
  // be your second signature are onboarded by exactly this request.
  it('lets you approve a role grant you asked for, but still not one aimed at you', () => {
    expect(approveBlock(MY_GRANT, ME)).toBeNull();
    expect(
      approveBlock(approval(6, { requestedBy: ME, action: 'ROLE_GRANT', subjectUserId: ME }), ME),
    ).toMatch(/aimed at you/);
  });

  it('lets you decline your own request (withdraw it) but not one aimed at you', () => {
    expect(declineBlock(MINE, ME)).toBeNull();
    expect(declineBlock(AIMED_AT_ME, ME)).toMatch(/aimed at you/);
  });
});

describe('Tiers & approvals (OP-25)', () => {
  it('lists what waits, who asked and for whom, and says there are no tiers', async () => {
    serve();
    const { container } = renderWithQuery(<Approvals />);
    const table = await screen.findByRole('table', { name: 'Approvals' });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(2);
    const first = within(rows[0] as HTMLElement);
    expect(first.getByText('Grant a staff role')).toBeTruthy();
    expect(first.getByText('Covering the settlement run')).toBeTruthy();
    expect(first.getByText('Waiting')).toBeTruthy();
    expect(first.getByRole('link', { name: `…${ADA_ID.slice(-6)}` }).getAttribute('href')).toBe(
      `/team/people/${ADA_ID}`,
    );
    expect(within(rows[1] as HTMLElement).getByText('You')).toBeTruthy();
    expect(screen.getByText(/The platform has no tiers and sets no amount thresholds/)).toBeTruthy();
    expect(screen.queryByText('Tier 2')).toBeNull();
    await expectNoAxeViolations(container, SHELL_RULES);
  });

  it('asks for the waiting ones, with a reason for the log', async () => {
    serve();
    renderWithQuery(<Approvals />);
    await screen.findByRole('table', { name: 'Approvals' });
    expect(callsTo(api.call, APPROVALS)[0]?.[1].query).toMatchObject({ status: 'PENDING' });
    expect(String(callsTo(api.call, APPROVALS)[0]?.[1].query?.['reason']).length).toBeGreaterThan(9);
  });

  it('approves another person’s request with a reason, and says it was done even after the row leaves the list', async () => {
    let decided = false;
    serve([OTHER], {
      [`GET ${APPROVALS}`]: () => paged(decided ? [] : [OTHER]),
      [`POST ${APPROVE}`]: () => {
        decided = true;
        return { approvalId: OTHER.id, action: 'ROLE_GRANT', state: 'EXECUTED' };
      },
    });
    renderWithQuery(<Approvals />);
    await screen.findByRole('table', { name: 'Approvals' });
    fireEvent.click(screen.getByRole('button', { name: /^Review Grant a staff role/ }));
    expect(screen.getAllByText('a human decides, always').length).toBeGreaterThan(0);
    const approve = screen.getByRole<HTMLButtonElement>('button', { name: 'Approve' });
    expect(approve.disabled).toBe(true);
    fill('Reason for your decision', 'Checked with the settlement lead');
    expect(approve.disabled).toBe(false);
    fireEvent.click(approve);
    expect(await screen.findByText('You approved it and it has been done.')).toBeTruthy();
    // The refetch has happened and the list is empty, and the confirmation is still there.
    await waitFor(() => expect(screen.getByText('Nothing waiting for you')).toBeTruthy());
    expect(screen.getByText('You approved it and it has been done.')).toBeTruthy();
    expect(callsTo(api.call, APPROVE)[0]?.[1]).toEqual({
      params: { approvalId: OTHER.id },
      body: { reason: 'Checked with the settlement lead' },
    });
  });

  it('declines with a reason and says nothing was changed, after the row has left the list', async () => {
    let decided = false;
    serve([OTHER], {
      [`GET ${APPROVALS}`]: () => paged(decided ? [] : [OTHER]),
      [`POST ${REJECT}`]: () => {
        decided = true;
        return { approvalId: OTHER.id, action: 'ROLE_GRANT', state: 'REJECTED' };
      },
    });
    renderWithQuery(<Approvals />);
    await screen.findByRole('table', { name: 'Approvals' });
    fireEvent.click(screen.getByRole('button', { name: /^Review Grant a staff role/ }));
    fill('Reason for your decision', 'Not the right person for this role');
    fireEvent.click(screen.getByRole('button', { name: 'Decline' }));
    expect(await screen.findByText('You declined it. Nothing was changed.')).toBeTruthy();
    await waitFor(() => expect(screen.getByText('Nothing waiting for you')).toBeTruthy());
    expect(screen.getByText('You declined it. Nothing was changed.')).toBeTruthy();
    expect(callsTo(api.call, REJECT)).toHaveLength(1);
    expect(callsTo(api.call, APPROVE)).toHaveLength(0);
  });

  it('will not offer to approve one’s own request, and says why', async () => {
    serve([MINE]);
    renderWithQuery(<Approvals />);
    await screen.findByRole('table', { name: 'Approvals' });
    fireEvent.click(screen.getByRole('button', { name: /^Review Reset two-step sign-in/ }));
    fill('Identity challenge reference', 'CALL-4411');
    fill('Reason for your decision', 'Checked with the settlement lead');
    expect(screen.getByText('You can’t approve something you requested yourself.')).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Approve' }).disabled).toBe(true);
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Decline' }).disabled).toBe(false);
  });

  it('asks for the identity challenge before an MFA reset can be approved, and sends it', async () => {
    serve([MFA], { [`POST ${APPROVE}`]: { approvalId: MFA.id, action: 'MFA_RESET', state: 'EXECUTED' } });
    renderWithQuery(<Approvals />);
    await screen.findByRole('table', { name: 'Approvals' });
    fireEvent.click(screen.getByRole('button', { name: /^Review Reset two-step sign-in/ }));
    fill('Reason for your decision', 'Verified by video call');
    const approve = screen.getByRole<HTMLButtonElement>('button', { name: 'Approve' });
    expect(approve.disabled).toBe(true);
    fill('Identity challenge reference', 'CALL-4411');
    expect(approve.disabled).toBe(false);
    fireEvent.click(approve);
    await waitFor(() => expect(callsTo(api.call, APPROVE)).toHaveLength(1));
    expect(callsTo(api.call, APPROVE)[0]?.[1].body).toEqual({
      reason: 'Verified by video call',
      identityChallengeRef: 'CALL-4411',
    });
  });

  it('does not ask for an identity challenge on an action that has none', async () => {
    serve([OTHER]);
    renderWithQuery(<Approvals />);
    await screen.findByRole('table', { name: 'Approvals' });
    fireEvent.click(screen.getByRole('button', { name: /^Review Grant a staff role/ }));
    expect(screen.queryByLabelText('Identity challenge reference')).toBeNull();
  });

  it('shows the platform’s refusal and does not claim the approval went through', async () => {
    api.call.mockImplementation((endpoint) => {
      if (endpoint.path === APPROVE) return Promise.reject(new Error('refused'));
      if (endpoint.path === '/admin/me') return Promise.resolve(staff(ALL_TEAM));
      return Promise.resolve(paged([OTHER]));
    });
    renderWithQuery(<Approvals />);
    await screen.findByRole('table', { name: 'Approvals' });
    fireEvent.click(screen.getByRole('button', { name: /^Review Grant a staff role/ }));
    fill('Reason for your decision', 'Checked with the settlement lead');
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    expect(await screen.findByText(/We could not decide this/)).toBeTruthy();
    expect(screen.queryByText('You approved it and it has been done.')).toBeNull();
  });

  it('filters by state through the platform, and offers no decision on a settled one', async () => {
    const done = approval(5, { state: 'EXECUTED', approvedBy: id(960) });
    serve([OTHER, done]);
    renderWithQuery(<Approvals />);
    await screen.findByRole('table', { name: 'Approvals' });
    fill('State', 'EXECUTED');
    await waitFor(() =>
      expect(callsTo(api.call, APPROVALS).at(-1)?.[1].query).toMatchObject({ status: 'EXECUTED' }),
    );
    expect(await screen.findByText('Approved and done')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Review/ })).toBeNull();
  });

  it('says nothing is waiting when nothing is', async () => {
    serve([]);
    renderWithQuery(<Approvals />);
    expect(await screen.findByText('Nothing waiting for you')).toBeTruthy();
  });

  it('shows nothing to a role with no key to the section', async () => {
    serve([OTHER], {}, NO_TEAM);
    renderWithQuery(<Approvals />);
    expect(await screen.findByText('This section is not part of your role')).toBeTruthy();
    expect(callsTo(api.call, APPROVALS)).toHaveLength(0);
  });
});
