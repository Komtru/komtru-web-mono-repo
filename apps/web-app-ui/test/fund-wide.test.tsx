// @vitest-environment jsdom
// F-068: DX-16 (Verifying payment) and DX-17 (Funds protected) at desktop width. The flow is the phone's
// (see fund-trade.test.tsx); these pin what the wider drawing adds — the reference's panels and the two
// timelines — and that the states a waiting buyer must read are still exactly where they were.
import { cleanup, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FundTrade } from '../src/trade/funding/FundTrade';
import { expectNoAxeViolations } from './axe';
import { SHELL_RULES, answerWith, id, renderWithApi, workspaceTrade, type CallFn } from './support/workspace';
import { panelOf } from './support/viewport';

const api = vi.hoisted(() => ({ call: vi.fn<CallFn>() }));

const REFERENCE = `fund-${id(7)}`;
const payment = (displayState: string) => ({
  tradeId: id(1),
  tradeCode: 'KMT-9042800-NG',
  displayState,
  attempt: {
    id: id(7),
    reference: REFERENCE,
    status: displayState === 'CONFIRMED' ? 'SUCCEEDED' : 'PENDING',
    displayState,
    currency: 'NGN',
    amountMinor: '45878000',
    itemAmountMinor: '45200000',
    buyerProtectionFeeMinor: '678000',
    initiatedAt: '2026-11-10T09:00:00.000Z',
    confirmedAt: displayState === 'CONFIRMED' ? '2026-11-10T09:14:00.000Z' : null,
  },
});

const show = (displayState: string, status = 'PENDING_PAYMENT') => {
  answerWith(api.call, {
    'GET /trades/:id': workspaceTrade(status),
    'GET /trades/:code/payment/status': payment(displayState),
  });
  return renderWithApi(api.call, <FundTrade id={id(1)} />);
};

beforeEach(() => {
  api.call.mockReset();
});
afterEach(cleanup);

describe('DX-16: verifying payment, at width', () => {
  it('puts the wait in a Payment status panel and the trade’s facts in one beside it', async () => {
    show('VERIFYING');
    const wait = panelOf(await screen.findByRole('heading', { name: 'Payment status' }));
    // The loader and its honest estimate stay inside the panel, not loose on the page.
    expect(within(wait).getByText('Verifying your payment')).toBeTruthy();
    const facts = panelOf(screen.getByRole('heading', { name: 'Trade' }));
    expect(within(facts).getByText(REFERENCE)).toBeTruthy();
    expect(within(facts).getByText(/not the same as protected funds/)).toBeTruthy();
  });

  it('draws the three steps of a bank confirmation, with the one being waited on marked', async () => {
    show('VERIFYING');
    const steps = within(await screen.findByLabelText('What happens to this payment')).getAllByRole(
      'listitem',
    );
    expect(steps.map((step) => step.textContent)).toEqual([
      expect.stringContaining('Payment request sent'),
      expect.stringContaining('Awaiting bank confirmation'),
      expect.stringContaining('Trade updates to Protected'),
    ]);
    expect(steps[0]?.textContent).toContain(REFERENCE);
  });

  it('states one waiting time, and the same one in both places', async () => {
    show('VERIFYING');
    const wait = panelOf(await screen.findByRole('heading', { name: 'Payment status' }));
    // The loader and the step it describes sit 70px apart in the same panel. Two different answers to
    // "how long?" is one of them being wrong, and the reader cannot tell which.
    expect(wait.textContent).toContain('usually under 30 seconds');
    expect(wait.textContent).not.toMatch(/under 5 minutes/);
    const steps = within(screen.getByLabelText('What happens to this payment')).getAllByRole('listitem');
    expect(steps[1]?.textContent).toContain('Usually under 30 seconds');
  });

  it('tells the buyer not to pay again, which is the instruction that matters here', async () => {
    show('VERIFYING');
    const wait = panelOf(await screen.findByRole('heading', { name: 'Payment status' }));
    expect(within(wait).getByText(/please don’t pay again/i)).toBeTruthy();
  });

  it('keeps "Check status" and the way back, and offers no second way to pay', async () => {
    show('VERIFYING');
    expect(await screen.findByRole('button', { name: 'Check status' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Return to trade' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /pay|transfer/i })).toBeNull();
  });

  it('has no accessibility violations', async () => {
    const { container } = show('VERIFYING');
    await screen.findByRole('heading', { name: 'Payment status' });
    await expectNoAxeViolations(container, SHELL_RULES);
  });
});

describe('DX-17: funds protected, at width', () => {
  it('holds the money in a Payment panel and what happens next beside it', async () => {
    show('CONFIRMED', 'FUNDED');
    expect(await screen.findByRole('heading', { level: 2, name: 'Funds protected' })).toBeTruthy();
    const money = panelOf(screen.getByRole('heading', { name: 'Payment' }));
    expect(within(money).getByLabelText('Protected payment')).toBeTruthy();
    const next = panelOf(screen.getByRole('heading', { name: 'What happens next' }));
    const steps = within(next).getAllByRole('listitem');
    expect(steps.map((step) => step.textContent)).toEqual([
      expect.stringContaining('Payment protected'),
      expect.stringContaining('Seller prepares the order'),
      expect.stringContaining('Delivery and inspection'),
      expect.stringContaining('You confirm'),
    ]);
    expect(within(next).getByRole('link', { name: 'View trade' })).toBeTruthy();
  });

  it('says what the inspection window actually is, from the trade’s own terms', async () => {
    show('CONFIRMED', 'FUNDED');
    const next = panelOf(await screen.findByRole('heading', { name: 'What happens next' }));
    expect(within(next).getByText(/48 hours to inspect after delivery/)).toBeTruthy();
  });

  it('does not say dispatch is allowed while the trade has not caught up with the provider', async () => {
    // The provider has confirmed but the trade is still PENDING_PAYMENT — the window TRADE_FOLLOW_MS
    // exists for. The seller has not been notified and cannot dispatch, so the panel may not say they can.
    show('CONFIRMED');
    const next = panelOf(await screen.findByRole('heading', { name: 'What happens next' }));
    const prepare = within(next).getAllByRole('listitem')[1];
    expect(prepare?.textContent).toContain('Seller prepares the order');
    expect(prepare?.textContent).not.toContain('Dispatch is now allowed');
    // The same hedge the hero two columns over already makes.
    expect(prepare?.textContent).toContain('as soon as the trade updates');
  });

  it('says dispatch is allowed once the trade itself is funded', async () => {
    show('CONFIRMED', 'FUNDED');
    const next = panelOf(await screen.findByRole('heading', { name: 'What happens next' }));
    expect(within(next).getAllByRole('listitem')[1]?.textContent).toContain('Dispatch is now allowed');
  });

  it('does not promise a dispatch on a trade whose money has already moved on', async () => {
    show('CONFIRMED', 'SETTLED');
    expect(await screen.findByRole('heading', { level: 2, name: 'Payment released' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'What happens next' })).toBeNull();
  });

  it('has no accessibility violations', async () => {
    const { container } = show('CONFIRMED', 'FUNDED');
    await screen.findByRole('heading', { name: 'What happens next' });
    await expectNoAxeViolations(container, SHELL_RULES);
  });
});
