// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LogisticsCompanies } from '../src/logistics/Companies';
import { LogisticsCompanyDetail } from '../src/logistics/Company';
import { OnboardLogisticsCompany } from '../src/logistics/Onboard';
import { expectNoAxeViolations } from './axe';
import { SHELL_RULES, answerWith, callsTo, renderWithQuery, staff, type CallFn } from './support/cases';
import { paged } from './support/kyc';
import { KWIK, MANAGE, NO_LOGISTICS, PARK, PARK_ID, SWIFT, SWIFT_ID, member } from './support/logistics';

const router = vi.hoisted(() => ({ replace: vi.fn(), refresh: vi.fn(), push: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));
const api = vi.hoisted(() => ({ call: vi.fn<CallFn>() }));
vi.mock('@komtru/app-kit/react', () => ({ useApiClient: () => api }));

const COMPANIES = '/admin/logistics/companies';
const COMPANY = '/admin/logistics/companies/:id';
const MEMBERS = '/admin/logistics/companies/:id/members';

const fill = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

/** The list endpoint answers both the table and the three counts; the counts ask with `limit: 1`. */
const listing = (rows: ReturnType<typeof paged>) => rows;

beforeEach(() => {
  api.call.mockReset();
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, value: true });
});
afterEach(cleanup);

describe('Courier companies (OP-67)', () => {
  const serve = (handler: unknown, permissions = MANAGE) =>
    answerWith(api.call, { 'GET /admin/me': staff(permissions), [`GET ${COMPANIES}`]: handler });

  const byStatus = (status: string | undefined) =>
    [SWIFT, KWIK, PARK].filter((row) => status === undefined || row.status === status);

  const everything = ({ query }: { query?: Record<string, unknown> } = {}) =>
    listing(paged(byStatus(query?.['status'] as string | undefined)));

  it('lists each company with its status, who runs it and when it was added', async () => {
    serve(everything);
    const { container } = renderWithQuery(<LogisticsCompanies />);
    const table = await screen.findByRole('table', { name: 'Courier companies' });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(3);

    const first = within(rows[0] as HTMLElement);
    expect(first.getByText('Swift Couriers')).toBeTruthy();
    expect(first.getByText('Enabled')).toBeTruthy();
    expect(first.getByText('Partner portal')).toBeTruthy();
    expect(first.getByRole('link', { name: 'Review Swift Couriers' }).getAttribute('href')).toBe(
      `/logistics/${SWIFT_ID}`,
    );

    expect(within(rows[1] as HTMLElement).getByText('Disabled')).toBeTruthy();

    // Park is drawn as what it is, not hidden: its agents work in the Park app, not the portal.
    const park = within(rows[2] as HTMLElement);
    expect(park.getByText('Park')).toBeTruthy();
    expect(park.getByText('Park app')).toBeTruthy();
    await expectNoAxeViolations(container, SHELL_RULES);
  });

  it('counts the companies, the enabled and the disabled from the platform’s own totals', async () => {
    serve(everything);
    renderWithQuery(<LogisticsCompanies />);
    const glance = await screen.findByRole('region', { name: 'Courier companies at a glance' });
    const value = (label: string) =>
      within(glance).getByText(label).parentElement?.querySelector('div + div')?.textContent;
    await waitFor(() => expect(value('Companies')).toBe('3'));
    expect(value('Enabled')).toBe('2');
    expect(value('Disabled')).toBe('1');
  });

  it('filters by status through the platform, and says so when nothing matches', async () => {
    serve(everything);
    renderWithQuery(<LogisticsCompanies />);
    await screen.findByRole('table', { name: 'Courier companies' });
    fill('Status', 'DISABLED');
    await waitFor(() => {
      const listCalls = callsTo(api.call, COMPANIES).filter(([, input]) => input.query?.['limit'] !== 1);
      expect(listCalls.at(-1)?.[1].query).toMatchObject({ status: 'DISABLED' });
    });

    cleanup();
    serve(() => listing(paged([])));
    renderWithQuery(<LogisticsCompanies />);
    expect(await screen.findByText('No company here')).toBeTruthy();
  });

  it('offers a try-again when the list fails, and says nothing it cannot load', async () => {
    answerWith(api.call, { 'GET /admin/me': staff(MANAGE) });
    renderWithQuery(<LogisticsCompanies />);
    expect(await screen.findByText('We could not load the companies')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  });

  it('says the connection is gone before it blames the platform', async () => {
    Object.defineProperty(window.navigator, 'onLine', { configurable: true, value: false });
    serve(everything);
    renderWithQuery(<LogisticsCompanies />);
    expect(await screen.findByText("You're offline")).toBeTruthy();
  });

  it('shows nothing at all to a role without logistics.manage', async () => {
    serve(everything, NO_LOGISTICS);
    renderWithQuery(<LogisticsCompanies />);
    expect(await screen.findByText('This section is not part of your role')).toBeTruthy();
    expect(callsTo(api.call, COMPANIES)).toHaveLength(0);
  });
});

describe('Onboard a company (OP-69)', () => {
  const serve = (extra: Record<string, unknown> = {}) =>
    answerWith(api.call, { 'GET /admin/me': staff(MANAGE), ...extra });

  it('sends the name and an email point of contact, and says the account was matched', async () => {
    serve({
      [`POST ${COMPANIES}`]: {
        company: SWIFT,
        outcome: 'LINKED',
        member: member(1, { role: 'ADMIN', contactMasked: 'a•••@swiftcouriers.ng' }),
      },
    });
    renderWithQuery(<OnboardLogisticsCompany />);
    await screen.findByLabelText('Company name');
    fill('Company name', 'Swift Couriers');
    fill('Email address', 'ada@swiftcouriers.ng');
    fireEvent.click(screen.getByRole('button', { name: 'Onboard the company' }));
    await waitFor(() => expect(callsTo(api.call, COMPANIES)).toHaveLength(1));
    expect(callsTo(api.call, COMPANIES)[0]?.[1].body).toEqual({
      name: 'Swift Couriers',
      initialPoc: { email: 'ada@swiftcouriers.ng' },
    });
    expect(await screen.findByText(/already has a Komtru account/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Open Swift Couriers' }).getAttribute('href')).toBe(
      `/logistics/${SWIFT_ID}`,
    );
  });

  it('sends a phone point of contact and says an invitation is waiting', async () => {
    serve({
      [`POST ${COMPANIES}`]: {
        company: SWIFT,
        outcome: 'PENDING',
        invitation: {
          id: SWIFT_ID,
          role: 'ADMIN',
          channel: 'PHONE',
          contactMasked: '+23480•••2211',
          status: 'PENDING',
          invitedAt: '2026-11-17T08:30:00.000Z',
          expiresAt: '2026-11-24T08:30:00.000Z',
        },
      },
    });
    renderWithQuery(<OnboardLogisticsCompany />);
    await screen.findByLabelText('Company name');
    fill('Company name', 'Swift Couriers');
    fill('Reach them by', 'PHONE');
    fill('Phone number', '+2348012342211');
    fireEvent.click(screen.getByRole('button', { name: 'Onboard the company' }));
    await waitFor(() => expect(callsTo(api.call, COMPANIES)).toHaveLength(1));
    expect(callsTo(api.call, COMPANIES)[0]?.[1].body).toEqual({
      name: 'Swift Couriers',
      initialPoc: { phone: '+2348012342211' },
    });
    expect(await screen.findByText(/\+23480•••2211/)).toBeTruthy();
  });

  it('will not send an empty form, and says the company goes live at once', async () => {
    serve();
    const { container } = renderWithQuery(<OnboardLogisticsCompany />);
    const submit = await screen.findByRole<HTMLButtonElement>('button', {
      name: 'Onboard the company',
    });
    expect(submit.disabled).toBe(true);
    fill('Company name', 'S');
    expect(submit.disabled).toBe(true);
    expect(screen.getByText(/no test-shipment stage/)).toBeTruthy();
    expect(callsTo(api.call, COMPANIES)).toHaveLength(0);
    await expectNoAxeViolations(container, SHELL_RULES);
  });
});

describe('One company (OP-68)', () => {
  const serve = (rows = [SWIFT, KWIK, PARK], extra: Record<string, unknown> = {}) =>
    answerWith(api.call, {
      'GET /admin/me': staff(MANAGE),
      [`GET ${COMPANIES}`]: listing(paged(rows)),
      [`GET ${MEMBERS}`]: ({ params }: { params?: Record<string, string> }) =>
        paged(params?.['id'] === SWIFT_ID ? [member(1, { role: 'ADMIN' }), member(2)] : []),
      ...extra,
    });

  it('shows the company and its roster, and no way to move a package', async () => {
    serve();
    const { container } = renderWithQuery(<LogisticsCompanyDetail companyId={SWIFT_ID} />);
    expect(await screen.findByRole('region', { name: 'Company' })).toBeTruthy();
    const roster = await screen.findByRole('table', { name: 'Roster' });
    expect(within(roster).getAllByRole('row').slice(1)).toHaveLength(2);
    expect(within(roster).getByText('Admin')).toBeTruthy();
    for (const name of ['Accept', 'Reject', 'Advance', 'Mark delivered']) {
      expect(screen.queryByRole('button', { name })).toBeNull();
    }
    expect(screen.getByRole('link', { name: 'See this company’s packages' }).getAttribute('href')).toBe(
      `/logistics/packages?companyId=${SWIFT_ID}`,
    );
    await expectNoAxeViolations(container, SHELL_RULES);
  });

  it('renames the company through the platform', async () => {
    serve([SWIFT, KWIK, PARK], {
      [`PATCH ${COMPANY}`]: { ...SWIFT, name: 'Swift Couriers Ltd' },
    });
    renderWithQuery(<LogisticsCompanyDetail companyId={SWIFT_ID} />);
    const save = await screen.findByRole<HTMLButtonElement>('button', { name: 'Save the name' });
    expect(save.disabled).toBe(true);
    fill('Company name', 'Swift Couriers Ltd');
    fireEvent.click(save);
    await waitFor(() => expect(callsTo(api.call, COMPANY)).toHaveLength(1));
    expect(callsTo(api.call, COMPANY)[0]?.[1].body).toEqual({ name: 'Swift Couriers Ltd' });
  });

  it('disables a company, and says plainly that this is not a deletion', async () => {
    serve([SWIFT, KWIK, PARK], { [`PATCH ${COMPANY}`]: { ...SWIFT, status: 'DISABLED' } });
    renderWithQuery(<LogisticsCompanyDetail companyId={SWIFT_ID} />);
    const disable = await screen.findByRole('button', { name: 'Disable this company' });
    expect(screen.getByText(/couriers can still sign in/)).toBeTruthy();
    expect(screen.getByText(/keeps the packages it already has/)).toBeTruthy();
    fireEvent.click(disable);
    await waitFor(() => expect(callsTo(api.call, COMPANY)).toHaveLength(1));
    expect(callsTo(api.call, COMPANY)[0]?.[1].body).toEqual({ status: 'DISABLED' });
  });

  it('offers enabling a disabled company instead', async () => {
    serve();
    renderWithQuery(<LogisticsCompanyDetail companyId={KWIK.id} />);
    expect(await screen.findByRole('button', { name: 'Enable this company' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Disable this company' })).toBeNull();
  });

  it('says what Park is rather than drawing it an empty partner roster', async () => {
    serve();
    renderWithQuery(<LogisticsCompanyDetail companyId={PARK_ID} />);
    expect(await screen.findByText(/agents work in the Park app/)).toBeTruthy();
    expect(screen.getByText(/not the partner portal/)).toBeTruthy();
  });

  it('offers no way to rename or disable Park, and says why (owner decision, 2026-12-05)', async () => {
    // The backend refuses this company with a 409, so a control here would exist only to be
    // refused. Park is pinned first on every seller's ship step.
    serve();
    renderWithQuery(<LogisticsCompanyDetail companyId={PARK_ID} />);
    expect(await screen.findByText(/cannot be renamed or disabled from the console/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Disable this company' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Enable this company' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Save the name' })).toBeNull();
    expect(screen.queryByLabelText('Company name')).toBeNull();
  });

  it('says so when there is no such company', async () => {
    serve([SWIFT]);
    renderWithQuery(<LogisticsCompanyDetail companyId={PARK_ID} />);
    expect(await screen.findByText('There is no such company')).toBeTruthy();
  });
});
