// @vitest-environment jsdom
// F-069 (DX-31): trade complete. The result, what was agreed and done, and what it added to the person's record.
// F-038 closed the review seam: this is where the trade ends, so this is where the rating is offered, and the
// offer is the platform's answer to `GET /trades/:id/rating` rather than anything this screen works out.
import { cleanup, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TradeCompleted } from '../src/trade/complete/TradeCompleted';
import { expectNoAxeViolations } from './axe';
import {
  SHELL_RULES,
  answerWith,
  callsTo,
  counterparty,
  id,
  listItem,
  ratingRead,
  ratingReceived,
  renderWithApi,
  workspaceTrade,
  type CallFn,
} from './support/workspace';

const api = vi.hoisted(() => ({ call: vi.fn<CallFn>() }));

beforeEach(() => {
  api.call.mockReset();
});
afterEach(cleanup);

const list = (items: unknown[], nextCursor: string | null = null) => ({ items, nextCursor });
const closed = (n: number, status: string, categoryCode = 'electronics') =>
  listItem(n, {
    status,
    attention: null,
    awaiting: null,
    item: {
      title: 'Item',
      categoryCode,
      categoryName: categoryCode === 'electronics' ? 'Electronics' : 'Fashion',
    },
  });

const event = (n: number, kind: string, actor = 'KOMTRU', at = `2026-11-1${String(n)}T10:00:00.000Z`) => ({
  id: `S:${String(n)}`,
  occurredAt: at,
  kind,
  actor,
  toStatus: null,
  reason: null,
});
/** The record of a trade the buyer confirmed and the platform then paid out. */
const CONFIRMED = [event(1, 'FUNDS_PROTECTED'), event(2, 'DELIVERY_CONFIRMED', 'YOU'), event(3, 'SETTLED')];

const serve = (
  trade: unknown,
  closedTrades: unknown[] = [],
  activity: unknown[] = CONFIRMED,
  rating: unknown = ratingRead(),
) =>
  answerWith(api.call, {
    'GET /trades/:id': trade,
    'GET /trades': list(closedTrades),
    'GET /trades/:id/activity': list(activity),
    'GET /trades/:id/rating': rating,
  });

describe('Trade complete (DX-31)', () => {
  it('tells the buyer the payment was released, to whom and how much, with the record of what was done', async () => {
    serve(
      workspaceTrade('SETTLED', 'BUYER', { counterparty: counterparty({ displayName: 'TechEdge NG' }) }),
      [closed(2, 'SETTLED'), closed(3, 'SETTLED'), closed(4, 'SETTLED', 'fashion'), closed(5, 'CANCELLED')],
    );
    const { container } = renderWithApi(api.call, <TradeCompleted id={id(1)} />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Trade completed' })).toBeTruthy();
    expect(await screen.findByRole('heading', { name: 'Payment released' })).toBeTruthy();
    expect(
      screen.getByText(/₦452,000 released to TechEdge NG\. Both sides honoured the agreement in full\./),
    ).toBeTruthy();

    const summary = screen.getByLabelText('Summary');
    expect(within(summary).getByText('KMT-9042800-NG')).toBeTruthy();
    expect(within(summary).getByText('Apple iPhone 13 Pro')).toBeTruthy();

    const record = await screen.findByRole('list', { name: 'What was done' });
    expect(
      within(record)
        .getAllByRole('listitem')
        .map((step) => step.textContent),
    ).toEqual([
      'AgreementVersion 2',
      'Funds protected11 Nov · 11:00',
      'Delivery confirmedBy you · 12 Nov · 11:00',
      'Payment released13 Nov · 11:00',
    ]);

    expect(await screen.findByText('3')).toBeTruthy();
    expect(screen.getByText('Electronics')).toBeTruthy();
    expect(screen.getByText('2 trades')).toBeTruthy();
    await expectNoAxeViolations(container, SHELL_RULES);
  });

  it('tells the seller what was released to them, and what they did', async () => {
    serve(workspaceTrade('SETTLED', 'SELLER'), [], [event(2, 'DELIVERY_CONFIRMED', 'OTHER_PARTY')]);
    renderWithApi(api.call, <TradeCompleted id={id(1)} />);
    expect(await screen.findByText(/₦452,000 released to you\./)).toBeTruthy();
    expect(screen.getByText(/By the other party/)).toBeTruthy();
  });

  it('says the payment is still being carried out while the trade is only completed', async () => {
    serve(workspaceTrade('COMPLETED', 'SELLER'));
    renderWithApi(api.call, <TradeCompleted id={id(1)} />);
    expect(await screen.findByText('Settlement is processing')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Payment released' })).toBeNull();
    expect(screen.getByText('Not confirmed yet')).toBeTruthy();
  });

  it('claims no confirmation for a trade that released when the inspection window ran out', async () => {
    serve(
      workspaceTrade('SETTLED', 'BUYER'),
      [],
      [event(1, 'FUNDS_PROTECTED'), event(2, 'INSPECTION_ELAPSED'), event(3, 'SETTLED')],
    );
    renderWithApi(api.call, <TradeCompleted id={id(1)} />);
    expect(await screen.findByText('Inspection window ended')).toBeTruthy();
    expect(screen.queryByText(/confirmed by you/i)).toBeNull();
    expect(screen.queryByText('Delivery confirmed')).toBeNull();
  });

  it('says a dispute decided it, and names no amount, when the case resolved the trade', async () => {
    serve(
      workspaceTrade('SETTLED', 'BUYER'),
      [],
      [event(1, 'FUNDS_PROTECTED'), event(2, 'DISPUTE_RESOLVED'), event(3, 'SETTLED')],
    );
    renderWithApi(api.call, <TradeCompleted id={id(1)} />);
    expect(await screen.findByRole('heading', { name: 'Settled after a dispute' })).toBeTruthy();
    expect(screen.queryByText(/₦452,000 released/)).toBeNull();
    expect(screen.queryByText(/honoured the agreement/)).toBeNull();
    expect(screen.getByText('Dispute resolved')).toBeTruthy();
  });

  it('keeps the rest of the screen and says so when the record of what was done cannot be read', async () => {
    answerWith(api.call, {
      'GET /trades/:id': workspaceTrade('SETTLED', 'BUYER'),
      'GET /trades': list([]),
      'GET /trades/:id/activity': new Error('offline'),
      'GET /trades/:id/rating': ratingRead(),
    });
    renderWithApi(api.call, <TradeCompleted id={id(1)} />);
    expect(await screen.findByText('The record of what was done couldn’t load.')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Payment released' })).toBeNull();
    expect(await screen.findByRole('heading', { name: 'Leave a review' })).toBeTruthy();
  });

  it('offers the buyer the review where the trade ends, with the window the platform named', async () => {
    serve(workspaceTrade('SETTLED', 'BUYER'));
    renderWithApi(api.call, <TradeCompleted id={id(1)} />);
    const review = await screen.findByRole('region', { name: 'Leave a review' });
    expect(within(review).getByText(/Open until 13 Dec/)).toBeTruthy();
    expect(within(review).getByRole('link', { name: 'Leave a review' }).getAttribute('href')).toBe(
      `/trade/${id(1)}/review`,
    );
  });

  it('asks the seller to rate the buyer in their own words', async () => {
    serve(workspaceTrade('SETTLED', 'SELLER'), [], CONFIRMED, ratingRead({ yourRole: 'SELLER' }));
    renderWithApi(api.call, <TradeCompleted id={id(1)} />);
    const review = await screen.findByRole('region', { name: 'Rate this buyer' });
    expect(within(review).getByRole('link', { name: 'Rate this buyer' }).getAttribute('href')).toBe(
      `/trade/${id(1)}/review`,
    );
  });

  /* The whole point of F-038's done bar: the invitation goes away when the platform says it is over. */
  it('offers nothing once the person has rated, and nothing once the window has closed', async () => {
    for (const refusal of ['ALREADY_RATED', 'WINDOW_CLOSED'] as const) {
      serve(workspaceTrade('SETTLED', 'BUYER'), [], CONFIRMED, ratingRead({ canRate: false, refusal }));
      renderWithApi(api.call, <TradeCompleted id={id(1)} />);
      expect(await screen.findByRole('heading', { level: 1, name: 'Trade completed' })).toBeTruthy();
      expect(screen.queryByRole('region', { name: /review|rate/i })).toBeNull();
      cleanup();
    }
  });

  /* A person who was reviewed and has not answered still has something to do here (SR2). */
  it('offers the one response instead, when the rating itself is over but the review is unanswered', async () => {
    serve(
      workspaceTrade('SETTLED', 'BUYER'),
      [],
      CONFIRMED,
      ratingRead({ canRate: false, refusal: 'ALREADY_RATED', received: ratingReceived() }),
    );
    renderWithApi(api.call, <TradeCompleted id={id(1)} />);
    const review = await screen.findByRole('region', { name: 'Respond to the review' });
    expect(within(review).getByRole('link', { name: 'Respond to the review' }).getAttribute('href')).toBe(
      `/trade/${id(1)}/review/respond`,
    );
  });

  /* A failed read must not draw an invitation the platform would refuse when it is pressed. */
  it('offers nothing when the rating read fails', async () => {
    serve(workspaceTrade('SETTLED', 'BUYER'), [], CONFIRMED, new Error('offline'));
    renderWithApi(api.call, <TradeCompleted id={id(1)} />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Trade completed' })).toBeTruthy();
    expect(screen.queryByRole('region', { name: /review|rate/i })).toBeNull();
  });

  it('keeps the record quiet rather than wrong when the closed trades cannot be read', async () => {
    answerWith(api.call, {
      'GET /trades/:id': workspaceTrade('SETTLED', 'BUYER'),
      'GET /trades': new Error('offline'),
      'GET /trades/:id/activity': list(CONFIRMED),
      'GET /trades/:id/rating': ratingRead(),
    });
    renderWithApi(api.call, <TradeCompleted id={id(1)} />);
    expect(await screen.findByRole('heading', { name: 'Payment released' })).toBeTruthy();
    expect(await screen.findByText('Your record couldn’t load.')).toBeTruthy();
  });

  it('reads every page of the closed trades before counting them', async () => {
    answerWith(api.call, {
      'GET /trades/:id': workspaceTrade('SETTLED', 'BUYER'),
      'GET /trades': ({ query }: { query?: Record<string, unknown> }) =>
        query?.cursor === undefined ? list([closed(2, 'SETTLED')], 'c2') : list([closed(3, 'SETTLED')]),
      'GET /trades/:id/activity': list(CONFIRMED),
      'GET /trades/:id/rating': ratingRead(),
    });
    renderWithApi(api.call, <TradeCompleted id={id(1)} />);
    expect(await screen.findByText('2')).toBeTruthy();
    expect(callsTo(api.call, 'GET', '/trades').map((call) => call.query?.state)).toEqual([
      'CLOSED',
      'CLOSED',
    ]);
  });

  it('refuses a trade that is not complete, with the way back to it', async () => {
    serve(workspaceTrade('INSPECTION', 'BUYER'));
    renderWithApi(api.call, <TradeCompleted id={id(1)} />);
    expect(await screen.findByText('This trade isn’t complete yet.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Back to the trade' }).getAttribute('href')).toBe(
      `/trade/${id(1)}`,
    );
    expect(screen.queryByRole('heading', { name: 'Payment released' })).toBeNull();
    expect(callsTo(api.call, 'GET', '/trades')).toHaveLength(0);
  });

  it('says so, with a retry, when the trade cannot be read', async () => {
    answerWith(api.call, { 'GET /trades/:id': new Error('offline') });
    renderWithApi(api.call, <TradeCompleted id={id(1)} />);
    expect(await screen.findByText('Couldn’t open this trade')).toBeTruthy();
    expect(screen.getByRole('button', { name: /try again/i })).toBeTruthy();
  });
});
