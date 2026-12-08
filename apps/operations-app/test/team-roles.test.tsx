// @vitest-environment jsdom
import { cleanup, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AccessReview } from '../src/team/AccessReview';
import { RoleDetail } from '../src/team/Role';
import { Roles } from '../src/team/Roles';
import { ROLES } from '../src/team/catalogue';
import { expectNoAxeViolations } from './axe';
import { SHELL_RULES, answerWith, callsTo, renderWithQuery, staff, type CallFn } from './support/cases';
import { ALL_TEAM, NO_TEAM } from './support/team';

const router = vi.hoisted(() => ({ replace: vi.fn(), refresh: vi.fn(), push: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));
const api = vi.hoisted(() => ({ call: vi.fn<CallFn>() }));
vi.mock('@komtru/app-kit/react', () => ({ useApiClient: () => api }));

beforeEach(() => {
  api.call.mockReset();
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, value: true });
});
afterEach(cleanup);

const serve = (permissions = ALL_TEAM) => answerWith(api.call, { 'GET /admin/me': staff(permissions) });

describe('Roles & privileges (OP-30)', () => {
  it('lists the platform’s fourteen roles, each with its permission count and a way in', async () => {
    serve();
    const { container } = renderWithQuery(<Roles />);
    const list = await screen.findByRole('region', { name: 'Roles' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(ROLES.length);
    expect(ROLES).toHaveLength(14);
    expect(within(list).getByRole('link', { name: 'Finance admin' }).getAttribute('href')).toBe(
      '/team/roles/finance-admin',
    );
    expect(within(list).getByText('48 permissions')).toBeTruthy();
    expect(within(list).getAllByText('Needs a second approver')).toHaveLength(3);
    await expectNoAxeViolations(container, SHELL_RULES);
  });

  it('draws the area-by-role matrix as held-out-of-total counts, and a dash for none', async () => {
    serve();
    renderWithQuery(<Roles />);
    const table = await screen.findByRole('table', { name: 'Permissions each role holds, by area' });
    const headers = within(table).getAllByRole('columnheader');
    expect(headers).toHaveLength(15);
    const row = within(table).getByRole('row', { name: /^Roles / });
    const cells = within(row)
      .getAllByRole('cell')
      .map((cell) => cell.textContent);
    // Super admin holds all three role permissions; Read only holds one of them; Analyst none.
    expect(cells[0]).toBe('3/3');
    expect(cells[13]).toBe('1/3');
    expect(cells[12]).toBe('—');
  });

  it('does not invent levels or tiers, and says why', async () => {
    serve();
    renderWithQuery(<Roles />);
    await screen.findByRole('region', { name: 'Roles' });
    expect(screen.getByText(/The platform has no tiers/)).toBeTruthy();
    expect(screen.queryByText('Approve')).toBeNull();
    expect(screen.queryByText('People in this role')).toBeNull();
  });

  it('makes no call but the one that says who is looking', async () => {
    serve();
    renderWithQuery(<Roles />);
    await screen.findByRole('region', { name: 'Roles' });
    expect(api.call.mock.calls.every(([endpoint]) => endpoint.path === '/admin/me')).toBe(true);
  });

  it('shows nothing to a role with no key to the section', async () => {
    serve(NO_TEAM);
    renderWithQuery(<Roles />);
    expect(await screen.findByText('This section is not part of your role')).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Roles' })).toBeNull();
  });
});

describe('One role (OP-31)', () => {
  it('shows what the role is, each permission it holds and what that permission is', async () => {
    serve();
    const { container } = renderWithQuery(<RoleDetail slug="finance-admin" />);
    expect(await screen.findByRole('heading', { name: 'Finance admin' })).toBeTruthy();
    const can = await screen.findByRole('region', { name: 'What it can do' });
    expect(within(can).getByText('payout.retry')).toBeTruthy();
    expect(within(can).getByText('Payouts')).toBeTruthy();
    expect(within(can).queryByText('role.grant')).toBeNull();
    await expectNoAxeViolations(container, SHELL_RULES);
  });

  it('says granting it needs a second approver when it does, and not when it does not', async () => {
    serve();
    renderWithQuery(<RoleDetail slug="finance-admin" />);
    expect(await screen.findByText(/Granting this role needs a second approver/)).toBeTruthy();
    cleanup();
    renderWithQuery(<RoleDetail slug="analyst" />);
    await screen.findByRole('heading', { name: 'Analyst' });
    expect(screen.queryByText(/Granting this role needs a second approver/)).toBeNull();
  });

  it('names the sections the role opens, by the sidebar’s own rule', async () => {
    serve();
    renderWithQuery(<RoleDetail slug="kyc-analyst" />);
    const sees = await screen.findByRole('region', { name: 'What they see' });
    expect(within(sees).getByText('Identity / KYB')).toBeTruthy();
    expect(within(sees).queryByText('Payments / Settlement')).toBeNull();
  });

  it('lists a conditional grant under limits with the condition in words', async () => {
    serve();
    renderWithQuery(<RoleDetail slug="support-agent" />);
    const limits = await screen.findByRole('region', { name: 'Limits' });
    expect(within(limits).getByText('user.view_pii')).toBeTruthy();
    expect(within(limits).getByText('Only with an open ticket on that person')).toBeTruthy();
  });

  it('does not offer to change a role or list who holds it', async () => {
    serve();
    renderWithQuery(<RoleDetail slug="finance-admin" />);
    const who = await screen.findByRole('region', { name: 'Who holds it' });
    expect(within(who).getByText(/does not list who holds a role/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Change role privileges/ })).toBeNull();
  });

  it('says there is no such role for an unknown address', async () => {
    serve();
    renderWithQuery(<RoleDetail slug="chief-wizard" />);
    expect(await screen.findByText('No such role')).toBeTruthy();
  });
});

describe('Access review (OP-32)', () => {
  it('says plainly that it is not available, and draws no one to review', async () => {
    serve();
    const { container } = renderWithQuery(<AccessReview />);
    expect(await screen.findByText('Access review is not available yet')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Keep|Remove|Submit/ })).toBeNull();
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.getByRole('link', { name: 'Find a person to review' }).getAttribute('href')).toBe('/team');
    await expectNoAxeViolations(container, SHELL_RULES);
  });

  it('lists the roles that can change access, from the catalogue, and no others', async () => {
    serve();
    renderWithQuery(<AccessReview />);
    const region = await screen.findByRole('region', { name: 'Roles that can change access' });
    // role.grant: Super admin. role.revoke: Super admin and Compliance officer. Only Super admin may impersonate.
    const names = within(region)
      .getAllByRole('link')
      .map((link) => link.textContent);
    expect(names).toEqual(['Super admin', 'Compliance officer']);
    expect(within(region).getByText('role.grant, role.revoke, user.impersonate')).toBeTruthy();
    expect(within(region).getByText('role.revoke')).toBeTruthy();
    expect(callsTo(api.call, '/admin/users')).toHaveLength(0);
  });
});
