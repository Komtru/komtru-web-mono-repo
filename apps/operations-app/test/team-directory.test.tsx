// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Directory } from '../src/team/Directory';
import { expectNoAxeViolations } from './axe';
import { SHELL_RULES, answerWith, callsTo, renderWithQuery, staff, type CallFn } from './support/cases';
import { paged } from './support/kyc';
import { ADA, ADA_ID, ALL_TEAM, BOLA, NO_TEAM, approval, invitation } from './support/team';

const router = vi.hoisted(() => ({ replace: vi.fn(), refresh: vi.fn(), push: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));
const api = vi.hoisted(() => ({ call: vi.fn<CallFn>() }));
vi.mock('@komtru/app-kit/react', () => ({ useApiClient: () => api }));

const USERS = '/admin/users';
const INVITATIONS = '/admin/staff-invitations';
const APPROVALS = '/admin/approvals';

beforeEach(() => {
  api.call.mockReset();
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, value: true });
});
afterEach(cleanup);

const serve = (extra: Record<string, unknown> = {}, permissions = ALL_TEAM) =>
  answerWith(api.call, {
    'GET /admin/me': staff(permissions),
    [`GET ${USERS}`]: ({ query }: { query?: Record<string, unknown> }) =>
      paged([ADA, BOLA].filter((p) => query?.['q'] === undefined || p.username === query['q'])),
    [`GET ${INVITATIONS}`]: paged([invitation(1), invitation(2)]),
    [`GET ${APPROVALS}`]: paged([approval(1)]),
    ...extra,
  });

describe('Team (OP-26)', () => {
  it('lists the directory with status, verification and a way into each person', async () => {
    serve();
    const { container } = renderWithQuery(<Directory />);
    const table = await screen.findByRole('table', { name: 'People' });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(2);
    const ada = within(rows[0] as HTMLElement);
    expect(ada.getByText('ada')).toBeTruthy();
    expect(ada.getByText('KMT-U-AAAA01')).toBeTruthy();
    expect(ada.getByText('Active')).toBeTruthy();
    expect(ada.getByText('Identity verified')).toBeTruthy();
    expect(ada.getByRole('link', { name: 'Open ada' }).getAttribute('href')).toBe(`/team/people/${ADA_ID}`);
    const bola = within(rows[1] as HTMLElement);
    expect(bola.getByText('No username yet')).toBeTruthy();
    expect(bola.getByText('Suspended')).toBeTruthy();
    await expectNoAxeViolations(container, SHELL_RULES);
  });

  it('asks the platform for a reason with every read, so each one is in the log', async () => {
    serve();
    renderWithQuery(<Directory />);
    await screen.findByRole('table', { name: 'People' });
    const reasons = callsTo(api.call, USERS).map(([, input]) => input.query?.['reason']);
    expect(reasons.length).toBeGreaterThan(0);
    for (const reason of reasons) expect(String(reason).length).toBeGreaterThan(9);
  });

  it('searches by what the person typed, after a pause, through the platform', async () => {
    serve();
    renderWithQuery(<Directory />);
    await screen.findByRole('table', { name: 'People' });
    fireEvent.change(screen.getByLabelText('Find a person'), { target: { value: 'ada' } });
    await waitFor(() => {
      expect(callsTo(api.call, USERS).at(-1)?.[1].query).toMatchObject({ q: 'ada' });
    });
    await waitFor(() =>
      expect(within(screen.getByRole('table', { name: 'People' })).getAllByRole('row')).toHaveLength(2),
    );
  });

  it('says what search matches when nothing is found', async () => {
    serve({ [`GET ${USERS}`]: paged([]) });
    renderWithQuery(<Directory />);
    fireEvent.change(await screen.findByLabelText('Find a person'), { target: { value: 'nobody' } });
    expect(await screen.findByText(/not a name, not an email/)).toBeTruthy();
  });

  it('counts the waiting invitations and approvals from the platform’s totals', async () => {
    serve({
      [`GET ${INVITATIONS}`]: paged([invitation(1)], 3),
      [`GET ${APPROVALS}`]: paged([approval(1)], 2),
    });
    renderWithQuery(<Directory />);
    const glance = await screen.findByRole('region', { name: 'Team at a glance' });
    const value = (label: string) =>
      within(glance).getByText(label).parentElement?.querySelector('div + div')?.textContent;
    await waitFor(() => expect(value('Invitations waiting')).toBe('3'));
    expect(value('Approvals waiting')).toBe('2');
    // The count of invitations asks only for the pending ones.
    expect(callsTo(api.call, INVITATIONS).every(([, input]) => input.query?.['status'] === 'PENDING')).toBe(
      true,
    );
  });

  it('does not ask for invitations a viewer cannot read, and does not invent a roster', async () => {
    serve({}, ['role.view', 'user.search']);
    renderWithQuery(<Directory />);
    await screen.findByRole('table', { name: 'People' });
    expect(callsTo(api.call, INVITATIONS)).toHaveLength(0);
    expect(screen.getByText(/does not list who holds which role/)).toBeTruthy();
    expect(screen.queryByText('Tier 2')).toBeNull();
  });

  it('offers a try-again when the directory fails', async () => {
    answerWith(api.call, {
      'GET /admin/me': staff(ALL_TEAM),
      [`GET ${APPROVALS}`]: paged([]),
      [`GET ${INVITATIONS}`]: paged([]),
    });
    renderWithQuery(<Directory />);
    expect(await screen.findByText('We could not load the directory')).toBeTruthy();
  });

  it('shows nothing to a role that has no key to the section', async () => {
    serve({}, NO_TEAM);
    renderWithQuery(<Directory />);
    expect(await screen.findByText('This section is not part of your role')).toBeTruthy();
    expect(callsTo(api.call, USERS)).toHaveLength(0);
  });
});

describe('the audit trail', () => {
  it('is not filled by polling: no Team & access read refetches on a timer', async () => {
    const { readFileSync } = await import('node:fs');
    const { resolve } = await import('node:path');
    const source = readFileSync(resolve(process.cwd(), 'src/team/hooks.ts'), 'utf8');
    // Every admin read writes an admin_action_log row, so a timer here would write one per minute per open tab.
    expect(source).not.toMatch(/refetchInterval/);
    expect(source).not.toMatch(/REFRESH_MS/);
  });
});
