// @vitest-environment jsdom
// F-031 (WD-01): a proposal or invitation that was withdrawn before any agreement. The result says who withdrew,
// the reason when one was written, and that no funds are recorded as received, from the trade and its own history.
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TradeScreen } from '../src/trade/TradeScreen';
import { expectNoAxeViolations } from './axe';
import {
  SHELL_RULES,
  activityRow,
  answerWith,
  callsTo,
  id,
  page,
  renderWithApi,
  tradeView,
  type CallFn,
} from './support/workspace';

const api = vi.hoisted(() => ({ call: vi.fn<CallFn>() }));
beforeEach(() => {
  api.call.mockReset();
});
afterEach(cleanup);

const cancelled = (over: Record<string, unknown> = {}) =>
  tradeView({ status: 'CANCELLED', yourRole: 'BUYER', initiatorRole: 'BUYER', awaiting: null, ...over });
const withdrawal = (actor: 'YOU' | 'OTHER_PARTY', reason: string | null = null) =>
  activityRow(7, { kind: 'TRADE_CANCELLED', actor, toStatus: 'CANCELLED', reason });

describe('WD-01: withdrawal recorded', () => {
  it('says it was recorded, who withdrew and why, and that no funds are recorded as received', async () => {
    answerWith(api.call, {
      'GET /trades/:id': cancelled(),
      'GET /trades/:id/activity': page([withdrawal('YOU', 'Terms no longer work for me')]),
    });
    const { container } = renderWithApi(api.call, <TradeScreen id={id(1)} />);
    expect(await screen.findByRole('heading', { name: 'Your withdrawal is recorded' })).toBeTruthy();
    const rows = await screen.findByLabelText('Withdrawal');
    expect(within(rows).getByText('KMT-9042800-NG')).toBeTruthy();
    expect(await within(rows).findByText('Buyer · You')).toBeTruthy();
    expect(within(rows).getByText('Terms no longer work for me')).toBeTruthy();
    expect(within(rows).getByText('Withdrawal recorded')).toBeTruthy();
    expect(within(rows).getByText('Not funded')).toBeTruthy();
    expect(screen.getByText('No funds are recorded as received')).toBeTruthy();
    expect(screen.getAllByRole('link', { name: 'Back to your trades' })).toHaveLength(2);
    await expectNoAxeViolations(container, SHELL_RULES);
  });

  it('tells the other side it was withdrawn, and leaves the reason out when none was written', async () => {
    answerWith(api.call, {
      'GET /trades/:id': cancelled({ yourRole: 'SELLER' }),
      'GET /trades/:id/activity': page([withdrawal('OTHER_PARTY')]),
    });
    renderWithApi(api.call, <TradeScreen id={id(1)} />);
    expect(await screen.findByRole('heading', { name: 'This request was withdrawn' })).toBeTruthy();
    const rows = await screen.findByLabelText('Withdrawal');
    expect(within(rows).queryByText('Reason')).toBeNull();
    expect(await within(rows).findByText(/^Buyer · /)).toBeTruthy();
  });

  it('still shows the result when the history cannot be read', async () => {
    answerWith(api.call, { 'GET /trades/:id': cancelled(), 'GET /trades/:id/activity': new Error('down') });
    renderWithApi(api.call, <TradeScreen id={id(1)} />);
    expect(await screen.findByLabelText('Withdrawal')).toBeTruthy();
    expect(screen.queryByText('Reason')).toBeNull();
  });

  it('is only for a proposal withdrawn before agreement: an agreed trade keeps its own cancelled screen', async () => {
    answerWith(api.call, {
      'GET /trades/:id': cancelled({ acceptedAt: '2026-09-30T08:41:00.000Z' }),
      'GET /payments/status': {},
    });
    renderWithApi(api.call, <TradeScreen id={id(1)} />);
    await screen.findByText('Trade cancelled');
    expect(screen.queryByLabelText('Withdrawal')).toBeNull();
  });

  it('lets the person who withdraws an open request give a reason, which goes with the cancel', async () => {
    answerWith(api.call, {
      'GET /trades/:id': tradeView({
        status: 'AWAITING_ACCEPTANCE',
        yourRole: 'BUYER',
        awaiting: 'COUNTERPARTY',
      }),
      'POST /trades/:id/cancel': cancelled(),
    });
    renderWithApi(api.call, <TradeScreen id={id(1)} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel this request' }));
    fireEvent.change(await screen.findByLabelText(/Reason/), { target: { value: 'Changed my mind' } });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel request' }));
    await waitFor(() => {
      expect(callsTo(api.call, 'POST', '/trades/:id/cancel')[0]?.body).toEqual({ reason: 'Changed my mind' });
    });
  });
});
