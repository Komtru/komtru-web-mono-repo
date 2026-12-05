// @vitest-environment jsdom
// F-068: DX-14 (and TX-09), "Terms agreed", at tablet and desktop width.
//
// The agreement is the workspace at PENDING_PAYMENT, which F-032 gave its wide frame — but the frame's rail
// is the money and the evidence, and at this stage there is no money held and no evidence to show, so the
// reference's own right column (the next step and the Trade Code) had nowhere to go and sat at the foot of
// the main column instead. These pin that column, and that nothing is drawn twice.
import { cleanup, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TradeScreen } from '../src/trade/TradeScreen';
import { expectNoAxeViolations } from './axe';
import {
  SHELL_RULES,
  answerWith,
  callsTo,
  deliveryDeadline,
  id,
  inspectionRead,
  page,
  renderWithApi,
  workspaceTrade,
  type CallFn,
} from './support/workspace';
import { atWidth, panelOf, unwidth, type Width } from './support/viewport';

const api = vi.hoisted(() => ({ call: vi.fn<CallFn>() }));

beforeEach(() => {
  api.call.mockReset();
});
afterEach(() => {
  cleanup();
  unwidth();
  vi.useRealTimers();
});

/** Everywhere the trade code is drawn except the screen's own title, which is always the code. */
const codesBesideTheTitle = () =>
  screen.getAllByText('KMT-9042800-NG').filter((node) => node.tagName !== 'H1');

const show = (width: Width, role: 'BUYER' | 'SELLER' = 'BUYER') => {
  atWidth(width);
  answerWith(api.call, {
    'GET /trades/:id': workspaceTrade('PENDING_PAYMENT', role),
    'GET /trades/:id/delivery-deadline': deliveryDeadline(),
    'GET /trades/:id/inspection': inspectionRead(),
    'GET /trades/:id/activity': page([]),
    'GET /trades': page([]),
  });
  return renderWithApi(api.call, <TradeScreen id={id(1)} />);
};

describe('DX-14: terms agreed, on a desktop', () => {
  it('puts the buyer’s next step and the Trade Code in the rail, beside the agreement', async () => {
    show('desktop');
    const next = panelOf(await screen.findByRole('heading', { name: 'Your next step' }));
    expect(within(next).getByRole('link', { name: 'Fund this trade' }).getAttribute('href')).toBe(
      `/trade/${id(1)}/fund`,
    );
    const code = panelOf(screen.getByRole('heading', { name: 'Trade Code' }));
    expect(within(code).getByText('KMT-9042800-NG')).toBeTruthy();
  });

  // The reference puts the countdown in this very panel, above the funding button (owner,
  // 2026-12-05 gave it a deadline to count). It belongs in one place, not in the rail and the body.
  it('counts the funding window down in the rail, and only there', async () => {
    vi.setSystemTime(new Date('2026-10-01T03:00:00.000Z'));
    show('desktop');
    const next = panelOf(await screen.findByRole('heading', { name: 'Your next step' }));
    expect(within(next).getByText('Funding window · 5h 41m remaining')).toBeTruthy();
    expect(screen.getAllByText(/Funding window/)).toHaveLength(1);
  });

  it('draws the Trade Code and the funding action once, not once in the rail and once below it', async () => {
    show('desktop');
    await screen.findByRole('heading', { name: 'Your next step' });
    // The workspace's own h1 is the trade code; "once" means once BESIDE that, not never.
    expect(codesBesideTheTitle()).toHaveLength(1);
    expect(screen.getAllByRole('link', { name: /Fund this trade|Continue to funding/ })).toHaveLength(1);
    expect(screen.getAllByRole('heading', { name: 'Your next step' })).toHaveLength(1);
  });

  it('asks the seller for nothing: they are waiting, and the rail says so without a button', async () => {
    show('desktop', 'SELLER');
    const next = panelOf(await screen.findByRole('heading', { name: 'Your next step' }));
    expect(within(next).queryByRole('link', { name: 'Fund this trade' })).toBeNull();
    expect(within(next).getByText(/the buyer to fund the trade/i)).toBeTruthy();
  });

  it('does not offer the evidence panel before there is any evidence to offer', async () => {
    show('desktop');
    await screen.findByRole('heading', { name: 'Your next step' });
    expect(screen.queryByRole('heading', { name: 'Seller’s proof' })).toBeNull();
    expect(callsTo(api.call, 'GET', '/trades/:id/inspection')).toHaveLength(0);
  });

  it('has no accessibility violations', async () => {
    const { container } = show('desktop');
    await screen.findByRole('heading', { name: 'Your next step' });
    await expectNoAxeViolations(container, SHELL_RULES);
  });
});

describe('TX-09: terms agreed, on a tablet and a phone', () => {
  it('a tablet keeps the next step, the code and the countdown in the body, which has room', async () => {
    vi.setSystemTime(new Date('2026-10-01T03:00:00.000Z'));
    show('tablet');
    expect(await screen.findByRole('link', { name: 'Continue to funding' })).toBeTruthy();
    expect(screen.getAllByText('Funding window · 5h 41m remaining')).toHaveLength(1);
    expect(codesBesideTheTitle()).toHaveLength(1);
    expect(screen.queryByRole('link', { name: 'Fund this trade' })).toBeNull();
  });

  it('a phone is the screen it was', async () => {
    show('mobile');
    expect(await screen.findByRole('link', { name: 'Continue to funding' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Fund this trade' })).toBeNull();
  });
});
