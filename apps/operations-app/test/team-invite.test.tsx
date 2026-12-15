// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { InviteMember } from '../src/team/Invite';
import { Onboarding, stepsDone } from '../src/team/Onboarding';
import { expectNoAxeViolations } from './axe';
import { SHELL_RULES, answerWith, callsTo, id, renderWithQuery, staff, type CallFn } from './support/cases';
import { paged } from './support/kyc';
import { ALL_TEAM, NO_TEAM, READ_ONLY_TEAM, approval, invitation } from './support/team';

const router = vi.hoisted(() => ({ replace: vi.fn(), refresh: vi.fn(), push: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));
const api = vi.hoisted(() => ({ call: vi.fn<CallFn>() }));
vi.mock('@komtru/app-kit/react', () => ({ useApiClient: () => api }));

const INVITATIONS = '/admin/staff-invitations';
const INVITATION = '/admin/staff-invitations/:invitationId';
const APPROVALS = '/admin/approvals';

beforeEach(() => {
  api.call.mockReset();
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, value: true });
});
afterEach(cleanup);

const fill = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe('Invite a team member (OP-27)', () => {
  const serve = (extra: Record<string, unknown> = {}, permissions = ALL_TEAM) =>
    answerWith(api.call, { 'GET /admin/me': staff(permissions), ...extra });

  it('lists the platform’s roles and marks the ones that need a second approver', async () => {
    serve();
    const { container } = renderWithQuery(<InviteMember />);
    await screen.findByLabelText('Work email');
    const roles = screen.getAllByRole('radio');
    expect(roles).toHaveLength(14);
    expect(screen.getByRole('radio', { name: /Finance admin/ })).toBeTruthy();
    // Super admin, Finance admin and Compliance officer are the dual-approval roles.
    expect(screen.getAllByText('Needs a second approver')).toHaveLength(3);
    await expectNoAxeViolations(container, SHELL_RULES);
  });

  it('shows what a role allows before anything is sent, and warns when it needs two people', async () => {
    serve();
    renderWithQuery(<InviteMember />);
    await screen.findByLabelText('Work email');
    expect(screen.queryByRole('region', { name: /What .* can do/ })).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: /Finance admin/ }));
    const summary = screen.getByRole('region', { name: 'What Finance admin can do' });
    expect(within(summary).getByText('Refunds, settlement, reconciliation.')).toBeTruthy();
    expect(within(summary).getByText('Payouts')).toBeTruthy();
    expect(within(summary).getByText(/This role needs a second approver/)).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: /Analyst/ }));
    expect(screen.getByText(/This role is granted as soon as they accept/)).toBeTruthy();
  });

  it('will not send without a valid address, a role and a reason', async () => {
    serve();
    renderWithQuery(<InviteMember />);
    await screen.findByLabelText('Work email');
    const send = screen.getByRole<HTMLButtonElement>('button', { name: 'Send the invitation' });
    expect(send.disabled).toBe(true);
    fill('Work email', 'not-an-email');
    fireEvent.click(screen.getByRole('radio', { name: /Analyst/ }));
    fill('Reason for the invitation', 'Joining the analytics team');
    expect(send.disabled).toBe(true);
    fill('Work email', 'nneka@komtru.com');
    expect(send.disabled).toBe(false);
    fill('Reason for the invitation', 'short');
    expect(send.disabled).toBe(true);
  });

  it('sends the address, role, reason and end date, then hands over the link once', async () => {
    serve({
      [`POST ${INVITATIONS}`]: {
        invitationId: id(1),
        token: 'T'.repeat(43),
        maskedDestination: 'n•••@komtru.com',
        expiresAt: '2026-12-15T09:00:00.000Z',
      },
    });
    renderWithQuery(<InviteMember />);
    await screen.findByLabelText('Work email');
    fill('Work email', ' nneka@komtru.com ');
    fireEvent.click(screen.getByRole('radio', { name: /Analyst/ }));
    fill('Role ends on (optional)', '2027-06-30');
    fill('Reason for the invitation', 'Joining the analytics team');
    fireEvent.click(screen.getByRole('button', { name: 'Send the invitation' }));
    const link = await screen.findByLabelText<HTMLInputElement>('The invitation link');
    expect(link.value).toBe(`${window.location.origin}/welcome#token=${'T'.repeat(43)}`);
    expect(screen.getByText(/does not email it/)).toBeTruthy();
    expect(callsTo(api.call, INVITATIONS)[0]?.[1].body).toEqual({
      email: 'nneka@komtru.com',
      roleCode: 'ANALYST',
      reason: 'Joining the analytics team',
      grantExpiresAt: '2027-06-30T23:59:59.000Z',
    });
  });

  it('shows no link and no success when the platform refuses', async () => {
    api.call.mockImplementation((endpoint) =>
      endpoint.path === INVITATIONS ? Promise.reject(new Error('refused')) : Promise.resolve(staff(ALL_TEAM)),
    );
    renderWithQuery(<InviteMember />);
    await screen.findByLabelText('Work email');
    fill('Work email', 'nneka@komtru.com');
    fireEvent.click(screen.getByRole('radio', { name: /Analyst/ }));
    fill('Reason for the invitation', 'Joining the analytics team');
    fireEvent.click(screen.getByRole('button', { name: 'Send the invitation' }));
    expect(await screen.findByText(/We could not send this invitation/)).toBeTruthy();
    expect(screen.queryByLabelText('The invitation link')).toBeNull();
  });
});

describe('Onboarding progress (OP-29)', () => {
  const serve = (extra: Record<string, unknown> = {}, permissions = ALL_TEAM) =>
    answerWith(api.call, {
      'GET /admin/me': staff(permissions),
      [`GET ${INVITATIONS}`]: paged([
        invitation(1),
        invitation(2, { status: 'CLAIMED', roleCode: 'FINANCE_ADMIN', secured: false }),
        invitation(3, { status: 'EXPIRED' }),
      ]),
      [`GET ${APPROVALS}`]: paged([approval(1)]),
      ...extra,
    });

  it('counts the steps an invitation has really passed', () => {
    expect(stepsDone(invitation(1))).toBe(1);
    // Acceptance is the last thing the invitation knows; whether the role is live it does not.
    expect(stepsDone(invitation(1, { status: 'CLAIMED' }))).toBe(2);
    expect(stepsDone(invitation(1, { status: 'CANCELLED' }))).toBe(1);
  });

  // Accepted is not finished. Someone can claim an invitation and never set up two-step sign-in,
  // which leaves them unable to open the console and nothing on this page saying so.
  it('separates an invitation that is accepted from one whose person is actually set up', async () => {
    serve();
    renderWithQuery(<Onboarding />);
    const table = await screen.findByRole('table', { name: 'Staff invitations' });
    const claimed = within(table).getAllByRole('row')[2] as HTMLElement;
    expect(within(claimed).getByText('Accepted')).toBeDefined();
    expect(within(claimed).getByText(/has not set up two-step sign-in/)).toBeDefined();
  });

  it('says nothing about setting up for an invitation nobody has accepted', async () => {
    serve();
    renderWithQuery(<Onboarding />);
    const table = await screen.findByRole('table', { name: 'Staff invitations' });
    const pending = within(table).getAllByRole('row')[1] as HTMLElement;
    expect(within(pending).queryByText(/two-step sign-in/)).toBeNull();
  });

  it('lists each invitation with its role, where it stands and only a waiting one can be cancelled', async () => {
    serve();
    const { container } = renderWithQuery(<Onboarding />);
    const table = await screen.findByRole('table', { name: 'Staff invitations' });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(3);
    const first = within(rows[0] as HTMLElement);
    expect(first.getByText('Analyst')).toBeTruthy();
    expect(first.getByText('Waiting for them to accept')).toBeTruthy();
    expect(first.getByRole('button', { name: /Cancel the invitation to n1/ })).toBeTruthy();
    const second = within(rows[1] as HTMLElement);
    expect(second.getByText('Finance admin')).toBeTruthy();
    expect(second.getByText('Accepted')).toBeTruthy();
    // Not claimed as finished: the role may still be waiting for a second approver.
    expect(second.getByText(/Whether the role is live is not recorded here/)).toBeTruthy();
    expect(second.queryByRole('button')).toBeNull();
    expect(within(rows[2] as HTMLElement).getByText('Expired')).toBeTruthy();
    expect(within(rows[0] as HTMLElement).getByRole('list', { name: '1 of 3 steps known' })).toBeTruthy();
    expect(within(rows[1] as HTMLElement).getByRole('list', { name: '2 of 3 steps known' })).toBeTruthy();
    await expectNoAxeViolations(container, SHELL_RULES);
  });

  it('does not draw reminders or sign-offs the platform has nothing behind', async () => {
    serve();
    renderWithQuery(<Onboarding />);
    await screen.findByRole('table', { name: 'Staff invitations' });
    expect(screen.queryByRole('button', { name: /reminder/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /sign off/i })).toBeNull();
    expect(screen.getByText(/does not track setup steps/)).toBeTruthy();
  });

  it('cancels a waiting invitation with a reason, through the platform', async () => {
    serve({ [`DELETE ${INVITATION}`]: { cancelledAt: '2026-12-08T10:00:00.000Z' } });
    renderWithQuery(<Onboarding />);
    await screen.findByRole('table', { name: 'Staff invitations' });
    fireEvent.click(screen.getAllByRole('button', { name: /Cancel the invitation to n1/ })[0] as HTMLElement);
    const confirm = screen.getByRole<HTMLButtonElement>('button', { name: 'Cancel the invitation' });
    expect(confirm.disabled).toBe(true);
    fill('Reason for cancelling n1•••@komtru.com', 'Sent to the wrong address');
    fireEvent.click(confirm);
    await waitFor(() => expect(callsTo(api.call, INVITATION)).toHaveLength(1));
    expect(callsTo(api.call, INVITATION)[0]?.[1]).toEqual({
      params: { invitationId: invitation(1).id },
      body: { reason: 'Sent to the wrong address' },
    });
  });

  it('filters by status through the platform', async () => {
    serve();
    renderWithQuery(<Onboarding />);
    await screen.findByRole('table', { name: 'Staff invitations' });
    fill('Status', 'EXPIRED');
    await waitFor(() => {
      const listing = callsTo(api.call, INVITATIONS).filter(([, input]) => input.query?.['limit'] !== 1);
      expect(listing.at(-1)?.[1].query).toMatchObject({ status: 'EXPIRED' });
    });
  });

  it('says role requests are waiting for a second approver, and links to them', async () => {
    serve({ [`GET ${APPROVALS}`]: paged([approval(1)], 2) });
    renderWithQuery(<Onboarding />);
    expect(await screen.findByText(/2 role requests are waiting/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Open Approvals' }).getAttribute('href')).toBe('/team/approvals');
  });

  it('asks for nothing a viewer who cannot grant roles may not read', async () => {
    serve({}, READ_ONLY_TEAM);
    renderWithQuery(<Onboarding />);
    expect(await screen.findByText(/Your role cannot, so none are shown/)).toBeTruthy();
    expect(callsTo(api.call, INVITATIONS)).toHaveLength(0);
  });

  it('shows nothing to a role with no key to the section', async () => {
    serve({}, NO_TEAM);
    renderWithQuery(<Onboarding />);
    expect(await screen.findByText('This section is not part of your role')).toBeTruthy();
  });
});
