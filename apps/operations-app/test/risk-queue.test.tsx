// @vitest-environment jsdom
// OP-17 Risk signals (F-052): the fraud review queue and the one action beside it, opening a review by hand.
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RiskQueue } from '../src/risk/RiskQueue';
import { expectNoAxeViolations } from './axe';
import { SHELL_RULES, answerWith, callsTo, renderWithQuery, staff, type CallFn } from './support/cases';
import { ANALYST, READER, REVIEW, counts, reviewItem } from './support/risk';

const router = vi.hoisted(() => ({ replace: vi.fn(), refresh: vi.fn(), push: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router, usePathname: () => '/risk' }));
const api = vi.hoisted(() => ({ call: vi.fn<CallFn>() }));
vi.mock('@komtru/app-kit/react', () => ({ useApiClient: () => api }));

const QUEUE = '/admin/risk/cases';
const queue = (items = [reviewItem()]) => ({ items, page: 1, limit: 50, total: items.length, counts });

beforeEach(() => {
  api.call.mockReset();
  router.push.mockReset();
});
afterEach(cleanup);

describe('the risk signals queue (OP-17)', () => {
  it('lists each pattern with who, what it touches, its clock and its state, and the tab counts', async () => {
    answerWith(api.call, { 'GET /admin/me': staff(READER), [`GET ${QUEUE}`]: queue() });
    const { container } = renderWithQuery(<RiskQueue />);

    const table = await screen.findByRole('table', {
      name: 'Unusual patterns, ranked by how much they put at risk',
    });
    expect(within(table).getByText('Many cancellations')).toBeTruthy();
    expect(within(table).getByText('techedge')).toBeTruthy();
    expect(within(table).getByText('9 signals in 30 days')).toBeTruthy();
    // The status chip, and the link's own label.
    expect(within(table).getAllByText('Open')).toHaveLength(2);
    expect(within(table).getByRole('link', { name: 'Open RSK-002210' }).getAttribute('href')).toBe(
      `/risk/${REVIEW}`,
    );
    for (const label of ['Open (7)', 'Identity (3)', 'Payments (2)', 'Behaviour (2)', 'Resolved']) {
      expect(screen.getByRole('button', { name: label })).toBeTruthy();
    }
    await expectNoAxeViolations(container, SHELL_RULES);
  });

  it('shows no risk score anywhere', async () => {
    answerWith(api.call, { 'GET /admin/me': staff(READER), [`GET ${QUEUE}`]: queue() });
    const { container } = renderWithQuery(<RiskQueue />);
    await screen.findByRole('table');
    expect(container.textContent ?? '').not.toMatch(/score/i);
  });

  it('asks for the tab that was chosen', async () => {
    answerWith(api.call, { 'GET /admin/me': staff(READER), [`GET ${QUEUE}`]: queue() });
    renderWithQuery(<RiskQueue />);
    fireEvent.click(await screen.findByRole('button', { name: 'Payments (2)' }));
    await waitFor(() =>
      expect(callsTo(api.call, QUEUE).some(([, input]) => input.query?.view === 'payments')).toBe(true),
    );
  });

  it('says so when nothing is waiting, and when the list will not load', async () => {
    answerWith(api.call, { 'GET /admin/me': staff(READER), [`GET ${QUEUE}`]: queue([]) });
    renderWithQuery(<RiskQueue />);
    expect(await screen.findByText('No patterns waiting')).toBeTruthy();
    cleanup();

    answerWith(api.call, {
      'GET /admin/me': staff(READER),
      [`GET ${QUEUE}`]: () => Promise.reject(new Error('down')),
    });
    renderWithQuery(<RiskQueue />);
    expect(await screen.findByText('We could not load the risk signals')).toBeTruthy();
  });

  it('is not part of a role without risk.view, and asks the platform for nothing', async () => {
    answerWith(api.call, { 'GET /admin/me': staff(['cases.view']) });
    renderWithQuery(<RiskQueue />);
    expect(await screen.findByText('This section is not part of your role')).toBeTruthy();
    expect(callsTo(api.call, QUEUE)).toHaveLength(0);
  });

  it('offers opening a review to a person who may decide one, and sends the reference and the reason', async () => {
    answerWith(api.call, {
      'GET /admin/me': staff(ANALYST),
      [`GET ${QUEUE}`]: queue(),
      [`POST ${QUEUE}`]: { id: REVIEW, code: 'RSK-002210' },
    });
    renderWithQuery(<RiskQueue />);
    fireEvent.click(await screen.findByRole('button', { name: 'Open a review' }));
    const submit = screen.getByRole('button', { name: 'Open review' });
    expect(submit.hasAttribute('disabled')).toBe(true);
    fireEvent.change(screen.getByLabelText('Their reference'), { target: { value: ' KMT-U-7F3K9Q ' } });
    fireEvent.change(screen.getByLabelText(/^Why/), { target: { value: 'Reported twice this week' } });
    fireEvent.click(submit);

    await waitFor(() =>
      expect(callsTo(api.call, QUEUE).filter(([e]) => e.method === 'post')).toHaveLength(1),
    );
    expect(callsTo(api.call, QUEUE).find(([e]) => e.method === 'post')?.[1].body).toEqual({
      subject: 'KMT-U-7F3K9Q',
      category: 'BEHAVIOUR',
      reason: 'Reported twice this week',
    });
    await waitFor(() => expect(router.push).toHaveBeenCalledWith(`/risk/${REVIEW}`));
  });

  it('does not offer it to a reader', async () => {
    answerWith(api.call, { 'GET /admin/me': staff(READER), [`GET ${QUEUE}`]: queue() });
    renderWithQuery(<RiskQueue />);
    await screen.findByRole('table');
    expect(screen.queryByRole('button', { name: 'Open a review' })).toBeNull();
  });
});
