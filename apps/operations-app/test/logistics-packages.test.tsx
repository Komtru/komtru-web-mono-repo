// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LogisticsPackageDetail } from '../src/logistics/Package';
import { LogisticsPackages } from '../src/logistics/Packages';
import { expectNoAxeViolations } from './axe';
import { SHELL_RULES, answerWith, callsTo, renderWithQuery, staff, type CallFn } from './support/cases';
import { paged } from './support/kyc';
import {
  KWIK,
  KWIK_ID,
  MANAGE,
  NO_LOGISTICS,
  PARK,
  REJECTED,
  SHIPPED,
  SWIFT,
  SWIFT_ID,
  detail,
  pkg,
} from './support/logistics';

const router = vi.hoisted(() => ({ replace: vi.fn(), refresh: vi.fn(), push: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));
const api = vi.hoisted(() => ({ call: vi.fn<CallFn>() }));
vi.mock('@komtru/app-kit/react', () => ({ useApiClient: () => api }));

const PACKAGES = '/admin/logistics/packages';
const PACKAGE = '/admin/logistics/packages/:id';
const COMPANIES = '/admin/logistics/companies';

const fill = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

beforeEach(() => {
  api.call.mockReset();
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, value: true });
});
afterEach(cleanup);

describe('Packages (OP-51)', () => {
  const rows = [pkg(1), SHIPPED, REJECTED];
  const serve = (items = rows, permissions = MANAGE) =>
    answerWith(api.call, {
      'GET /admin/me': staff(permissions),
      [`GET ${COMPANIES}`]: paged([SWIFT, KWIK, PARK]),
      [`GET ${PACKAGES}`]: paged(items),
    });

  it('lists every company’s packages with its trade, its stage and its tracking number', async () => {
    serve();
    const { container } = renderWithQuery(<LogisticsPackages />);
    const table = await screen.findByRole('table', { name: 'Packages' });
    const body = within(table).getAllByRole('row').slice(1);
    expect(body).toHaveLength(3);

    const first = within(body[0] as HTMLElement);
    expect(first.getByText('KMT-88201-NG')).toBeTruthy();
    expect(first.getByText('Swift Couriers')).toBeTruthy();
    expect(first.getByText('Requested')).toBeTruthy();

    expect(within(body[1] as HTMLElement).getByText('SWD-4471028')).toBeTruthy();
    expect(within(body[2] as HTMLElement).getByText('Refused')).toBeTruthy();
    expect(
      within(body[2] as HTMLElement)
        .getByRole('link', { name: /Open KMT-88208-NG/ })
        .getAttribute('href'),
    ).toBe(`/logistics/packages/${REJECTED.id}`);
    await expectNoAxeViolations(container, SHELL_RULES);
  });

  it('narrows by status, by company and by the date it was requested, through the platform', async () => {
    serve();
    renderWithQuery(<LogisticsPackages />);
    await screen.findByRole('table', { name: 'Packages' });

    fill('Stage', 'SHIPPED');
    await waitFor(() =>
      expect(callsTo(api.call, PACKAGES).at(-1)?.[1].query).toMatchObject({ status: 'SHIPPED' }),
    );
    fill('Company', KWIK_ID);
    await waitFor(() =>
      expect(callsTo(api.call, PACKAGES).at(-1)?.[1].query).toMatchObject({ companyId: KWIK_ID }),
    );
    fill('Requested from', '2026-11-17');
    fill('Requested to', '2026-11-18');
    await waitFor(() =>
      expect(callsTo(api.call, PACKAGES).at(-1)?.[1].query).toMatchObject({
        requestedFrom: '2026-11-17T00:00:00.000Z',
        requestedTo: '2026-11-18T23:59:59.999Z',
      }),
    );
  });

  it('opens on the company the link named', async () => {
    serve();
    renderWithQuery(<LogisticsPackages companyId={KWIK_ID} />);
    await waitFor(() =>
      expect(callsTo(api.call, PACKAGES)[0]?.[1].query).toMatchObject({ companyId: KWIK_ID }),
    );
    // The option only exists once the companies have loaded; until then a select cannot hold its value.
    await screen.findByRole('option', { name: 'Kwik Delivery NG' });
    expect(screen.getByLabelText<HTMLSelectElement>('Company').value).toBe(KWIK_ID);
  });

  it('says when nothing matches, and when the list could not be loaded', async () => {
    serve([]);
    renderWithQuery(<LogisticsPackages />);
    expect(await screen.findByText('No package here')).toBeTruthy();

    cleanup();
    answerWith(api.call, { 'GET /admin/me': staff(MANAGE), [`GET ${COMPANIES}`]: paged([]) });
    renderWithQuery(<LogisticsPackages />);
    expect(await screen.findByText('We could not load the packages')).toBeTruthy();
  });

  it('says the connection is gone', async () => {
    Object.defineProperty(window.navigator, 'onLine', { configurable: true, value: false });
    serve();
    renderWithQuery(<LogisticsPackages />);
    expect(await screen.findByText("You're offline")).toBeTruthy();
  });

  it('shows nothing at all to a role without logistics.manage', async () => {
    serve(rows, NO_LOGISTICS);
    renderWithQuery(<LogisticsPackages />);
    expect(await screen.findByText('This section is not part of your role')).toBeTruthy();
    expect(callsTo(api.call, PACKAGES)).toHaveLength(0);
  });
});

describe('One package', () => {
  const serve = (item: unknown) =>
    answerWith(api.call, { 'GET /admin/me': staff(MANAGE), [`GET ${PACKAGE}`]: item });

  it('shows the trade, the company, the tracking number and every stage it walked', async () => {
    serve(detail(SHIPPED));
    const { container } = renderWithQuery(<LogisticsPackageDetail packageId={SHIPPED.id} />);
    const facts = await screen.findByRole('region', { name: 'Package' });
    expect(within(facts).getByRole('link', { name: SHIPPED.tradeCode }).getAttribute('href')).toBe(
      `/trades/${SHIPPED.tradeCode}`,
    );
    expect(within(facts).getByText('Swift Couriers')).toBeTruthy();
    expect(within(facts).getByText('SWD-4471028')).toBeTruthy();

    const history = screen.getByRole('region', { name: 'Status history' });
    expect(
      within(history)
        .getAllByRole('listitem')
        .map((node) => node.querySelector('b')?.textContent),
    ).toEqual(['Requested', 'Accepted', 'Picked up', 'Packaged', 'Shipped']);
    await expectNoAxeViolations(container, SHELL_RULES);
  });

  it('draws the line the package is on, and says delivery is still to come', async () => {
    serve(detail(SHIPPED));
    renderWithQuery(<LogisticsPackageDetail packageId={SHIPPED.id} />);
    const line = await screen.findByRole('region', { name: 'Where it is' });
    const steps = within(line).getAllByRole('listitem');
    expect(steps).toHaveLength(6);
    expect(steps.at(-1)?.textContent).toMatch(/Delivered/);
    expect(within(line).getByText('Shipped').closest('li')?.getAttribute('aria-current')).toBe('step');
  });

  it('draws a refusal as leaving the line, with the reason the seller was given', async () => {
    serve(detail(REJECTED));
    renderWithQuery(<LogisticsPackageDetail packageId={REJECTED.id} />);
    expect(await screen.findByText(/we do not run to Epe/)).toBeTruthy();
    expect(screen.getByText(/left the line/)).toBeTruthy();
  });

  it('offers a TrustOps reader no way to move the package', async () => {
    serve(detail(pkg(1)));
    renderWithQuery(<LogisticsPackageDetail packageId={pkg(1).id} />);
    expect(await screen.findByRole('region', { name: 'Package' })).toBeTruthy();
    for (const name of ['Accept', 'Refuse', 'Advance', 'Mark delivered', 'Reject']) {
      expect(screen.queryByRole('button', { name })).toBeNull();
    }
    expect(screen.getByText(/is the courier company’s own job/)).toBeTruthy();
  });

  it('says so when there is no such package, and when the read failed', async () => {
    answerWith(api.call, { 'GET /admin/me': staff(MANAGE) });
    renderWithQuery(<LogisticsPackageDetail packageId={SWIFT_ID} />);
    expect(await screen.findByText('We could not load this package')).toBeTruthy();
  });
});
