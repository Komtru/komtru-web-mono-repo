// @vitest-environment jsdom
// F-016 (I1): a seller's public Trust Passport, read by a stranger with no session.
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PublicPassport } from '../src/passport/PublicPassport';
import { expectNoAxeViolations } from './axe';
import { newcomer, passport, rating } from './support/passport';
import { answerWith, callsTo, page, renderWithApi, type CallFn } from './support/trade';
import { problem } from './support/account';

const api = vi.hoisted(() => ({ call: vi.fn<CallFn>() }));

beforeEach(() => {
  api.call.mockReset();
});
afterEach(cleanup);

const serve = (given: Record<string, unknown> = {}) =>
  answerWith(api.call, {
    'GET /passports/:slug': passport(),
    'GET /passports/:slug/ratings': page([rating(1)]),
    ...given,
  });

describe('the public Trust Passport (I1)', () => {
  it('opens with the record: trades completed, fulfilment, how long active, unresolved disputes', async () => {
    serve();
    const { container } = renderWithApi(api.call, <PublicPassport slug="techedge-ng" />);
    expect(await screen.findByRole('heading', { name: 'TechEdge NG' })).toBeDefined();
    const record = screen.getByRole('region', { name: 'TechEdge NG’s record' });
    expect(within(record).getByText('342')).toBeDefined();
    expect(within(record).getByText('98.7%')).toBeDefined();
    expect(within(record).getByText('Unresolved disputes')).toBeDefined();
    expect(within(record).getByText('Verified Merchant')).toBeDefined();
    expect(callsTo(api.call, 'GET', '/passports/:slug')[0]?.params).toEqual({ slug: 'techedge-ng' });
    await expectNoAxeViolations(container, ['heading-order']);
  });

  it('lists only the checks that were run, and explains them in a sheet', async () => {
    serve({ 'GET /passports/:slug': passport({ badges: ['IDENTITY_VERIFIED'] }) });
    renderWithApi(api.call, <PublicPassport slug="techedge-ng" />);
    await screen.findByText('Verified Identity');
    expect(screen.queryByText('Verified Business')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'What do these badges mean?' }));
    const sheet = await screen.findByRole('dialog', { name: 'What the badges mean' });
    expect(within(sheet).getByText(/government ID and a live selfie/)).toBeDefined();
  });

  it('quotes a recent buyer and links to the reviews', async () => {
    serve();
    renderWithApi(api.call, <PublicPassport slug="techedge-ng" />);
    expect(await screen.findByText(/Item matched the listing exactly/)).toBeDefined();
    expect(screen.getByText('Bola O.')).toBeDefined();
    expect(screen.getByRole('link', { name: 'All reviews (120)' }).getAttribute('href')).toBe(
      '/passport/techedge-ng/listings?tab=reviews',
    );
  });

  /* A dash, not "0%": nobody has earned a rate yet, and zero would read as a failing record. */
  it('does not turn "no history yet" into zero', async () => {
    serve({ 'GET /passports/:slug': newcomer(), 'GET /passports/:slug/ratings': page([]) });
    renderWithApi(api.call, <PublicPassport slug="ada" />);
    const record = await screen.findByRole('region', { name: 'Ada Obi’s record' });
    expect(within(record).getByText('–')).toBeDefined();
    expect(within(record).getByText('New')).toBeDefined();
    expect(screen.getByText('No reviews yet. Every completed Trade can add one.')).toBeDefined();
  });

  it('offers a way to start a Trade with them, and the way to report them', async () => {
    serve();
    renderWithApi(api.call, <PublicPassport slug="techedge-ng" />);
    const start = await screen.findByRole('link', { name: 'Start a Trade with TechEdge NG' });
    expect(start.getAttribute('href')).toBe('/trade/new?with=techedge-ng');
    expect(screen.getByRole('link', { name: 'Report or block' }).getAttribute('href')).toBe(
      '/passport/techedge-ng/report',
    );
  });

  it('says there is no passport on a 404, without offering a retry that cannot help', async () => {
    serve({ 'GET /passports/:slug': problem('NOT_FOUND', 404) });
    renderWithApi(api.call, <PublicPassport slug="nobody" />);
    expect(await screen.findByText('There’s no Trust Passport here')).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });

  it('offers a retry when the read failed rather than the passport being absent', async () => {
    serve({ 'GET /passports/:slug': new Error('down') });
    renderWithApi(api.call, <PublicPassport slug="techedge-ng" />);
    expect(await screen.findByText('Couldn’t load this Trust Passport')).toBeDefined();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeDefined();
  });

  it('shows a loading state first', () => {
    serve();
    renderWithApi(api.call, <PublicPassport slug="techedge-ng" />);
    expect(screen.getByRole('status', { name: 'Loading the Trust Passport' })).toBeDefined();
  });
});
