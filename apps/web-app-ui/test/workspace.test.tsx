// @vitest-environment jsdom
import { ProblemError } from '@komtru/api-client';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TradeScreen } from '../src/trade/TradeScreen';
import { WORKSPACE_STATUSES, type WorkspaceTab } from '../src/trade/workspace-state';
import { expectNoAxeViolations } from './axe';
import {
  SHELL_RULES,
  activityRow,
  answerWith,
  callsTo,
  cancellationRead,
  cancellationRequest,
  deliveryDeadline,
  id,
  inspectionRead,
  page,
  paymentRead,
  refundRow,
  ratingRead,
  ratingReceived,
  refundsRead,
  renderWithApi,
  tradeView,
  workspaceTrade,
  type CallFn,
} from './support/workspace';

const api = vi.hoisted(() => ({ call: vi.fn<CallFn>() }));

beforeEach(() => {
  api.call.mockReset();
});
afterEach(cleanup);

const problem = (code: string, status: number) =>
  new ProblemError(
    { type: 'about:blank', title: 'Reworded', status, code },
    { status, requestId: undefined, replayed: false, retryAfterMs: undefined, rateLimit: undefined },
    false,
  );

const serve = (view: unknown, more: Record<string, unknown> = {}) =>
  answerWith(api.call, {
    'GET /trades/:id': view,
    'GET /trades/:id/delivery-deadline': deliveryDeadline(),
    'GET /trades/:id/inspection': inspectionRead(),
    'GET /trades/:id/activity': page([activityRow(1)]),
    'GET /trades': page([]),
    ...more,
  });

const show = (tab: WorkspaceTab = 'overview') =>
  renderWithApi(api.call, <TradeScreen id={id(1)} tab={tab} />);

describe('one workspace for both people', () => {
  it('draws the same trade for the buyer and the seller from yourRole, with the same chrome', async () => {
    const seen: Record<string, { heading: string; tabs: string[]; chip: boolean }> = {};
    for (const role of ['BUYER', 'SELLER'] as const) {
      serve(workspaceTrade('FUNDED', role));
      const { unmount } = show();
      await screen.findByRole('heading', { name: 'KMT-9042800-NG' });
      seen[role] = {
        heading: screen.getByRole('heading', { level: 1 }).textContent ?? '',
        tabs: within(screen.getByRole('navigation', { name: 'Trade views' }))
          .getAllByRole('link')
          .map((link) => link.textContent ?? ''),
        chip: screen.getByText('Funds protected') !== null,
      };
      unmount();
    }
    expect(seen.BUYER).toEqual(seen.SELLER);
    expect(seen.BUYER?.tabs).toEqual(['Overview', 'Terms', 'Activity', 'Actions']);
  });

  it('says the buyer is protected and the seller should prepare to dispatch, for the same status', async () => {
    serve(workspaceTrade('FUNDED', 'BUYER'));
    const buyer = show();
    expect(await screen.findByText('Your funds are protected')).toBeTruthy();
    expect(screen.queryByText('Prepare and dispatch')).toBeNull();
    buyer.unmount();

    serve(workspaceTrade('FUNDED', 'SELLER'));
    show();
    expect(await screen.findByText('Prepare and dispatch')).toBeTruthy();
    expect(screen.queryByText('Your funds are protected')).toBeNull();
  });

  it.each(WORKSPACE_STATUSES)('draws %s with one h1, the trade code, and the same tabs', async (status) => {
    serve(workspaceTrade(status, 'BUYER'));
    const { container } = show();
    await screen.findByRole('heading', { name: 'KMT-9042800-NG' });
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByRole('navigation', { name: 'Trade views' })).toBeTruthy();
    await waitFor(() => expect(container.querySelector('[aria-busy="true"]')).toBeNull());
    await expectNoAxeViolations(container, SHELL_RULES);
  });

  it('shows the amount, the counterparty and the five-step progress in the summary card', async () => {
    serve(workspaceTrade('FUNDED', 'BUYER'));
    show();
    await screen.findByText('Funds protected');
    expect(screen.getByText('₦452,000')).toBeTruthy();
    // The item and the counterparty share the summary card's one line, as the reference draws them.
    expect(screen.getByText('Apple iPhone 13 Pro · Amaka B.')).toBeTruthy();
    expect(screen.getByRole('progressbar', { name: 'Trade progress' }).getAttribute('aria-valuetext')).toBe(
      'Shipped',
    );
  });

  it('does not draw the workspace for a proposal that is still being answered', async () => {
    serve(tradeView({ status: 'AWAITING_ACCEPTANCE', awaiting: 'YOU', yourRole: 'SELLER' }));
    show();
    expect(await screen.findByText('Accept trade request')).toBeTruthy();
    expect(screen.queryByRole('navigation', { name: 'Trade views' })).toBeNull();
  });

  it('draws the proposal, not a workspace tab, when a tab is asked for before the agreement', async () => {
    serve(tradeView({ status: 'AWAITING_ACCEPTANCE', awaiting: 'YOU', yourRole: 'SELLER' }));
    show('activity');
    expect(await screen.findByText('Accept trade request')).toBeTruthy();
  });
});

describe('the tabs are views of the trade, not other screens', () => {
  it.each([
    ['terms', 'Agreed Terms'],
    ['activity', 'Trade Activity'],
    ['actions', 'Trade Actions'],
  ] as const)(
    'titles the %s tab "%s", with a way back to the trade and no second summary card',
    async (tab, title) => {
      serve(workspaceTrade('FUNDED', 'BUYER'));
      show(tab);
      expect(await screen.findByRole('heading', { level: 1, name: title })).toBeTruthy();
      expect(screen.getByRole('link', { name: 'Back to the trade' }).getAttribute('href')).toBe(
        `/trade/${id(1)}`,
      );
      expect(screen.queryByRole('progressbar')).toBeNull();
      // Still the same navigation, so each view is one tap from the others.
      expect(screen.getByRole('navigation', { name: 'Trade views' })).toBeTruthy();
    },
  );

  it('heads the overview with the trade code and goes back to the list', async () => {
    serve(workspaceTrade('FUNDED', 'BUYER'));
    show();
    await screen.findByRole('heading', { level: 1, name: 'KMT-9042800-NG' });
    for (const link of screen.getAllByRole('link', { name: 'Back to your trades' })) {
      expect(link.getAttribute('href')).toBe('/trades');
    }
    expect(screen.getByRole('progressbar')).toBeTruthy();
  });
});

describe('agreed, awaiting funding (CWT-01)', () => {
  it('keeps the agreement screen and leads the buyer to fund the trade (F-024)', async () => {
    serve(workspaceTrade('PENDING_PAYMENT', 'BUYER'));
    show();
    expect(await screen.findByRole('heading', { name: 'Terms agreed' })).toBeTruthy();
    expect(screen.getByText('Awaiting funding')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Continue to funding' }).getAttribute('href')).toBe(
      `/trade/${id(1)}/fund`,
    );
    expect(screen.queryByText(/Payment isn't available in the app yet/)).toBeNull();
  });

  it('offers the seller no way to pay, only what happens next', async () => {
    serve(workspaceTrade('PENDING_PAYMENT', 'SELLER'));
    show();
    expect(await screen.findByText(/The next step is for the buyer to fund the trade/)).toBeTruthy();
    expect(screen.queryByRole('link', { name: /pay|fund/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /pay|fund/i })).toBeNull();
  });

  it('lists funding as a live action for the buyer', async () => {
    serve(workspaceTrade('PENDING_PAYMENT', 'BUYER'));
    show('actions');
    const list = await screen.findByRole('list', { name: 'Actions on this trade' });
    const fund = within(list).getByRole('link', { name: /Fund trade · Buyer/ });
    expect(fund.getAttribute('href')).toBe(`/trade/${id(1)}/fund`);
    expect(within(list).queryByText(/Paying isn't in the app yet/)).toBeNull();
  });
});

describe('funds protected (CWT-02)', () => {
  it('shows the seller the delivery deadline in Lagos time and what they are paid, held', async () => {
    serve(workspaceTrade('FUNDED', 'SELLER'));
    show();
    expect(await screen.findByText('Ship by · 12 Nov · 10:00')).toBeTruthy();
    const money = screen.getByLabelText('Money');
    expect(within(money).getByText('Protected funds').nextElementSibling?.textContent).toBe(
      'Confirmed · ₦452,000',
    );
    expect(within(money).getByText('Your payout').nextElementSibling?.textContent).toContain(
      'held, not yet released',
    );
    // Shipping is built (F-026): the seller is led to it instead of told it is missing.
    expect(screen.queryByText("Marking the item shipped isn't in the app yet.")).toBeNull();
    expect(screen.getByRole('link', { name: 'Ship this order' }).getAttribute('href')).toBe(
      `/trade/${id(1)}/dispatch`,
    );
  });

  it('shows the buyer what they paid and when the seller must ship', async () => {
    serve(workspaceTrade('FUNDED', 'BUYER'));
    show();
    expect(await screen.findByText('The seller ships by · 12 Nov · 10:00')).toBeTruthy();
    expect(within(screen.getByLabelText('Money')).getByText('You paid').nextElementSibling?.textContent).toBe(
      '₦458,780',
    );
    expect(screen.queryByText("Marking the item shipped isn't in the app yet.")).toBeNull();
  });

  it('offers the buyer no ship, fund or pay control', async () => {
    serve(workspaceTrade('FUNDED', 'BUYER'));
    show();
    await screen.findByText('Funds protected');
    expect(screen.queryByRole('button', { name: /ship|dispatch|fund|pay/i })).toBeNull();
    expect(screen.queryByRole('link', { name: /ship|dispatch|fund|pay/i })).toBeNull();
  });

  it('offers the seller shipping only, and no fund or pay control', async () => {
    serve(workspaceTrade('FUNDED', 'SELLER'));
    show();
    await screen.findByText('Funds protected');
    expect(screen.getByRole('link', { name: 'Ship this order' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: /fund|pay/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /fund|pay/i })).toBeNull();
  });

  it('says the deadline could not be loaded and lets the person try again, without losing the rest', async () => {
    let attempt = 0;
    serve(workspaceTrade('FUNDED', 'SELLER'), {
      'GET /trades/:id/delivery-deadline': () => {
        attempt += 1;
        if (attempt === 1) throw problem('INTERNAL', 500);
        return deliveryDeadline();
      },
    });
    show();
    expect(await screen.findByText(/couldn't load the delivery deadline\./i)).toBeTruthy();
    expect(screen.getByText('Prepare and dispatch')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Ship by · 12 Nov · 10:00')).toBeTruthy();
  });

  it('names the thing it could not load, whichever deadline it was', async () => {
    serve(workspaceTrade('INSPECTION', 'BUYER'), {
      'GET /trades/:id/inspection': () => {
        throw problem('INTERNAL', 500);
      },
    });
    show();
    expect(await screen.findByText(/couldn't load the inspection deadline\./i)).toBeTruthy();
  });

  it('does not read the inspection or the activity for a trade that has only just been paid for', async () => {
    serve(workspaceTrade('FUNDED', 'BUYER'));
    show();
    await screen.findByText('Funds protected');
    expect(callsTo(api.call, 'GET', '/trades/:id/inspection')).toHaveLength(0);
    expect(callsTo(api.call, 'GET', '/trades/:id/activity')).toHaveLength(0);
  });
});

describe('in transit and delivery (CWT-03)', () => {
  it('shows the shipment the platform recorded: when it was handed over, and the waybill', async () => {
    serve(workspaceTrade('SHIPPED', 'BUYER'));
    show();
    expect(await screen.findByText('Your item is in transit')).toBeTruthy();
    const shipment = await screen.findByLabelText('Shipment');
    expect(within(shipment).getByText('KT-883192')).toBeTruthy();
    expect(within(shipment).getByText(/30 Sep · 13:18/)).toBeTruthy();
  });

  it('draws no courier tracking card, because the platform records none', async () => {
    serve(workspaceTrade('SHIPPED', 'BUYER'));
    show();
    await screen.findByLabelText('Shipment');
    expect(screen.queryByText(/last update|out for delivery|courier partner/i)).toBeNull();
  });

  it('words it for the seller as the item being on its way, with no waybill if none was recorded', async () => {
    serve(workspaceTrade('SHIPPED', 'SELLER'), {
      'GET /trades/:id/inspection': inspectionRead({ deliveryEvidence: { selfArranged: null } }),
    });
    show();
    expect(await screen.findByText('The item is on its way')).toBeTruthy();
    await waitFor(() => expect(screen.queryByLabelText('Shipment')).toBeNull());
  });

  it('asks the buyer whether it arrived, and says what happens if they do not answer', async () => {
    serve(workspaceTrade('UNCONFIRMED_DELIVERY', 'BUYER'));
    show();
    expect(await screen.findByText('Did it arrive?')).toBeTruthy();
    expect(screen.getByText(/within 24 hours/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Confirm delivery' })).toBeTruthy();
  });

  it('tells the seller the buyer has to confirm, with nothing to press', async () => {
    serve(workspaceTrade('UNCONFIRMED_DELIVERY', 'SELLER'));
    show();
    expect(await screen.findByText('Waiting for the buyer to confirm')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /confirm/i })).toBeNull();
  });
});

describe('inspection (CWT-04)', () => {
  it("shows when it started and ends, the category and the window, from the platform's read", async () => {
    serve(workspaceTrade('INSPECTION', 'BUYER'));
    show();
    expect(await screen.findByText('Inspection ends · 2 Oct · 13:24')).toBeTruthy();
    const rows = screen.getByLabelText('Inspection window');
    expect(within(rows).getByText('Category').nextElementSibling?.textContent).toBe('Electronics');
    expect(within(rows).getByText('Window').nextElementSibling?.textContent).toBe('48 hours');
    expect(within(rows).getByText('Started').nextElementSibling?.textContent).toBe('30 Sep · 13:24');
    expect(within(rows).getByText('Ends').nextElementSibling?.textContent).toBe('2 Oct · 13:24');
  });

  it('says the buyer can inspect, and the seller that the payment is released if nothing is reported', async () => {
    serve(workspaceTrade('INSPECTION', 'BUYER'));
    const buyer = show();
    expect(await screen.findByText('Inspect the item')).toBeTruthy();
    buyer.unmount();
    serve(workspaceTrade('INSPECTION', 'SELLER'), {
      'GET /trades/:id/inspection': inspectionRead({ yourRole: 'SELLER' }),
    });
    show();
    expect(await screen.findByText('The buyer is inspecting the item')).toBeTruthy();
    expect(screen.getByText(/released to you automatically/)).toBeTruthy();
  });

  it.each([
    ['BUYER', /You asked the seller for more time/],
    ['SELLER', /The buyer asked for more inspection time/],
  ] as const)(
    'tells the %s about a pending request for more time in their own words',
    async (role, words) => {
      serve(workspaceTrade('INSPECTION', role), {
        'GET /trades/:id/inspection': inspectionRead({ extensionRequest: { id: id(95), status: 'PENDING' } }),
      });
      show();
      expect(await screen.findByText(words)).toBeTruthy();
    },
  );

  it('warns that automatic release is paused while Komtru has a hold on it', async () => {
    serve(workspaceTrade('INSPECTION', 'BUYER'), {
      'GET /trades/:id/inspection': inspectionRead({
        window: { ...inspectionRead().window, autoReleasePaused: true },
      }),
    });
    show();
    expect(await screen.findByText('Automatic release is paused')).toBeTruthy();
  });

  it('leads the buyer to Inspect & confirm, with no seam left on reporting an issue', async () => {
    serve(workspaceTrade('INSPECTION', 'BUYER'));
    show();
    await screen.findByText('Inspect the item');
    expect(screen.getByRole('link', { name: 'Inspect & confirm' }).getAttribute('href')).toBe(
      `/trade/${id(1)}/inspect`,
    );
    // Nothing on the overview releases the payment: that is behind the acknowledgement on its own screen.
    expect(screen.queryByRole('button', { name: /release|confirm/i })).toBeNull();
    // F-032 built it, so the overview no longer says it is missing.
    expect(screen.queryByText(/Reporting an issue isn.t in the app yet/)).toBeNull();
  });

  it('leads the seller to the request only when the platform says there is one to answer', async () => {
    serve(workspaceTrade('INSPECTION', 'SELLER'), {
      'GET /trades/:id/inspection': inspectionRead({
        yourRole: 'SELLER',
        canRespondToRequest: true,
        extensionRequest: { id: id(95), status: 'PENDING' },
      }),
    });
    show();
    expect(await screen.findByRole('link', { name: 'Answer the request' })).toBeTruthy();
  });
});

describe('disputed, settlement and completion (CWT-05, CWT-06, Customer-5)', () => {
  it('says the funds stay protected while a case is open, without inventing a case', async () => {
    serve(workspaceTrade('DISPUTED', 'BUYER'));
    show();
    expect(await screen.findByText('Issue reported — funds remain protected')).toBeTruthy();
    expect(screen.getByText('Seller payout').nextElementSibling?.textContent).toContain(
      'held while the case is open',
    );
    expect(screen.queryByText(/DIS-\d+/)).toBeNull();
    expect(screen.queryByRole('button', { name: /evidence/i })).toBeNull();
  });

  it('says settlement is processing and not yet a payout', async () => {
    serve(workspaceTrade('COMPLETED', 'SELLER'));
    show();
    expect(await screen.findByText('Settlement is processing')).toBeTruthy();
    expect(screen.getByText(/not yet a completed payout/)).toBeTruthy();
    expect(screen.getByText('Status').nextElementSibling?.textContent).toBe('Processing · ₦452,000');
  });

  it('celebrates a settled trade to the buyer with who was paid, and to the seller with what they got', async () => {
    serve(workspaceTrade('SETTLED', 'BUYER'));
    const buyer = show();
    expect(await screen.findByRole('heading', { name: 'Trade complete' })).toBeTruthy();
    expect(screen.getByText(/₦452,000 released to Amaka B\./)).toBeTruthy();
    expect(screen.queryByRole('link', { name: /review/i })).toBeNull();
    buyer.unmount();

    serve(
      workspaceTrade('SETTLED', 'SELLER', {
        fees: { ...workspaceTrade('SETTLED').fees, sellerProceedsMinor: '44000000' },
      }),
    );
    show();
    expect(await screen.findByText(/₦440,000 released to you\./)).toBeTruthy();
  });

  it.each([
    ['RESOLVED_RELEASED', 'BUYER', 'Decided: released to the seller'],
    ['RESOLVED_REFUNDED', 'SELLER', 'Decided: refunded to the buyer'],
  ] as const)(
    'records the outcome %s without claiming the money has arrived',
    async (status, role, title) => {
      serve(workspaceTrade(status, role));
      show();
      expect(await screen.findByRole('heading', { name: title })).toBeTruthy();
      expect(screen.getByText(/not a confirmation that the money has arrived/)).toBeTruthy();
    },
  );
});

describe('F-030 on the actions tab', () => {
  it('offers the buyer "Ask to cancel" only when the platform says they may, and not while a request is waiting', async () => {
    serve(workspaceTrade('FUNDED', 'BUYER'), {
      'GET /trades/:id/cancellation': cancellationRead('FUNDED', 'BUYER', { actions: { canRequest: true } }),
    });
    show('actions');
    expect(await screen.findByText('Ask to cancel · Buyer')).toBeTruthy();
    cleanup();
    api.call.mockReset();
    serve(workspaceTrade('FUNDED', 'BUYER'), {
      'GET /trades/:id/cancellation': cancellationRead('FUNDED', 'BUYER', { request: cancellationRequest() }),
    });
    show('actions');
    await screen.findByLabelText('Actions on this trade');
    await waitFor(() => {
      expect(callsTo(api.call, 'GET', '/trades/:id/cancellation').length).toBeGreaterThan(0);
    });
    expect(screen.queryByText('Ask to cancel · Buyer')).toBeNull();
  });
});

describe('F-030 on the overview', () => {
  it('says a refund has been requested on a funded trade, instead of showing the funds as untouched', async () => {
    serve(workspaceTrade('FUNDED', 'BUYER'), {
      'GET /trades/:id/cancellation': cancellationRead('FUNDED', 'BUYER', {
        refundRequested: true,
        request: cancellationRequest({ status: 'APPROVED' }),
      }),
    });
    show();
    expect(await screen.findByText(/A refund has been requested for this trade/)).toBeTruthy();
  });

  it('draws a cancelled-and-refunded trade from its refund row, not from the status alone', async () => {
    serve(workspaceTrade('CANCELLED_REFUNDED', 'BUYER'), {
      'GET /trades/:id/refunds': refundsRead(refundRow('PROCESSING')),
      'GET /trades/:id/cancellation': cancellationRead('CANCELLED_REFUNDED', 'BUYER', {
        refundRequested: true,
        request: cancellationRequest({ status: 'APPROVED' }),
      }),
    });
    show();
    expect(await screen.findByRole('heading', { name: 'Refund on its way' })).toBeTruthy();
    expect(screen.queryByText(/You are refunded|Refund issued/)).toBeNull();
  });

  it('shows AR1 on a trade the inspection window released by itself', async () => {
    serve(workspaceTrade('COMPLETED', 'BUYER'), {
      'GET /trades/:id/activity': page([
        activityRow(2, { kind: 'INSPECTION_ELAPSED', toStatus: 'COMPLETED', actor: 'KOMTRU' }),
      ]),
    });
    show();
    expect(await screen.findByText('Payment released automatically')).toBeTruthy();
  });
});

describe('the terms tab (CWT-07)', () => {
  it('shows the recorded terms, when they were accepted, and what it comes to for the reader', async () => {
    serve(workspaceTrade('FUNDED', 'SELLER'));
    show('terms');
    expect(await screen.findByText('Terms recorded')).toBeTruthy();
    const terms = screen.getByLabelText('Terms of this trade');
    expect(within(terms).getByText('Accepted').nextElementSibling?.textContent).toBe('30 Sep · 09:41');
    expect(within(terms).getByText('Version').nextElementSibling?.textContent).toBe('2');
    expect(within(screen.getByLabelText('What this comes to')).getByText('You receive')).toBeTruthy();
    expect(screen.getByRole('list', { name: 'Versions of this agreement' })).toBeTruthy();
  });

  it('shows the buyer the protection fee and the total', async () => {
    serve(workspaceTrade('FUNDED', 'BUYER'));
    show('terms');
    const fees = await screen.findByLabelText('What this comes to');
    expect(within(fees).getByText('You pay').nextElementSibling?.textContent).toBe('₦458,780.00');
  });

  it('marks the Terms tab current', async () => {
    serve(workspaceTrade('FUNDED', 'BUYER'));
    show('terms');
    await screen.findByText('Terms recorded');
    const tabs = within(screen.getByRole('navigation', { name: 'Trade views' }));
    expect(tabs.getByRole('link', { name: 'Terms' }).getAttribute('aria-current')).toBe('page');
    expect(tabs.getByRole('link', { name: 'Overview' }).getAttribute('aria-current')).toBeNull();
  });
});

describe('the activity tab (CWT-08)', () => {
  it('lists what happened newest first, who did it from the reader’s side, and when', async () => {
    serve(workspaceTrade('INSPECTION', 'BUYER'), {
      'GET /trades/:id/activity': page([
        activityRow(3, { kind: 'SHIPPED', actor: 'OTHER_PARTY', occurredAt: '2026-09-30T12:18:00.000000Z' }),
        activityRow(2, {
          kind: 'FUNDS_PROTECTED',
          actor: 'KOMTRU',
          occurredAt: '2026-09-30T13:42:00.000000Z',
        }),
        activityRow(1, { kind: 'TERMS_AGREED', actor: 'YOU', occurredAt: '2026-09-30T08:40:00.000000Z' }),
      ]),
    });
    show('activity');
    const list = await screen.findByRole('list', { name: 'Trade activity' });
    const rows = within(list).getAllByRole('listitem');
    expect(rows.map((row) => row.querySelector('b')?.textContent)).toEqual([
      'Seller dispatched',
      'Payment confirmed',
      'Terms agreed',
    ]);
    expect(rows[0]?.textContent).toContain('30 Sep · 13:18 · The seller');
    expect(rows[1]?.textContent).toContain('Komtru');
    expect(rows[2]?.textContent).toContain('You');
  });

  it('shows a reason the other party gave, and the same row to the seller in the seller’s words', async () => {
    const declined = page([
      activityRow(1, {
        kind: 'PROPOSAL_DECLINED',
        actor: 'OTHER_PARTY',
        toStatus: 'DECLINED',
        reason: 'Too expensive',
      }),
    ]);
    serve(workspaceTrade('FUNDED', 'SELLER'), { 'GET /trades/:id/activity': declined });
    show('activity');
    const list = await screen.findByRole('list', { name: 'Trade activity' });
    expect(list.textContent).toContain('The buyer');
    expect(list.textContent).toContain('Reason: Too expensive');
  });

  it('pages with the cursor exactly as the platform sent it', async () => {
    serve(workspaceTrade('FUNDED', 'BUYER'), {
      'GET /trades/:id/activity': ({ query }: { query?: Record<string, unknown> }) =>
        query?.cursor === undefined
          ? { items: [activityRow(2)], nextCursor: 'a b+c/d==' }
          : { items: [activityRow(1, { kind: 'TERMS_AGREED', actor: 'YOU' })], nextCursor: null },
    });
    show('activity');
    fireEvent.click(await screen.findByRole('button', { name: 'Show earlier activity' }));
    await waitFor(() =>
      expect(
        within(screen.getByRole('list', { name: 'Trade activity' })).getAllByRole('listitem'),
      ).toHaveLength(2),
    );
    expect(callsTo(api.call, 'GET', '/trades/:id/activity').map((c) => c.query?.cursor)).toEqual([
      undefined,
      'a b+c/d==',
    ]);
    expect(screen.queryByRole('button', { name: 'Show earlier activity' })).toBeNull();
  });

  it('says it could not load the activity and tries again', async () => {
    let attempt = 0;
    serve(workspaceTrade('FUNDED', 'BUYER'), {
      'GET /trades/:id/activity': () => {
        attempt += 1;
        if (attempt === 1) throw problem('INTERNAL', 500);
        return page([activityRow(1)]);
      },
    });
    show('activity');
    expect(await screen.findByText("Couldn't load the activity")).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('list', { name: 'Trade activity' })).toBeTruthy();
  });

  it('explains that Komtru’s own steps appear simply as Komtru', async () => {
    serve(workspaceTrade('FUNDED', 'BUYER'));
    show('activity');
    expect(await screen.findByText(/appear simply as Komtru/)).toBeTruthy();
    expect(screen.getByText('Read only')).toBeTruthy();
  });
});

describe('the actions tab (CWT-09)', () => {
  it('lists what the buyer can and cannot do yet, and gives a control only to what works', async () => {
    serve(workspaceTrade('INSPECTION', 'BUYER'));
    const { container } = show('actions');
    const list = await screen.findByRole('list', { name: 'Actions on this trade' });
    const rows = within(list).getAllByRole('listitem');
    expect(rows.map((row) => row.querySelector('b')?.textContent)).toEqual([
      'View agreed terms · Safe',
      'Accept the item · Buyer',
      'Ask for more time · Buyer',
      'Report an issue · Buyer',
      'Track delivery · Safe',
      'Trade evidence · Safe',
      'Release funds · Guarded',
    ]);
    expect(within(rows[1]!).queryByText(/Not in the app yet/)).toBeNull();
    // F-032: "Report an issue" is a real control now, and points at the dispute flow.
    expect(within(rows[3]!).queryByText(/Not in the app yet/)).toBeNull();
    expect(within(rows[3]!).getByRole('link').getAttribute('href')).toBe(`/trade/${id(1)}/dispute`);
    expect(within(list).getAllByRole('link')).toHaveLength(6);
    expect(screen.queryByRole('button', { name: /accept|report|release|withdraw/i })).toBeNull();
    await expectNoAxeViolations(container, SHELL_RULES);
  });

  it('lists the seller’s own rows, not the buyer’s', async () => {
    serve(workspaceTrade('FUNDED', 'SELLER'));
    show('actions');
    const list = await screen.findByRole('list', { name: 'Actions on this trade' });
    const titles = within(list)
      .getAllByRole('listitem')
      .map((row) => row.querySelector('b')?.textContent);
    expect(titles).toContain('Ship the item · Seller');
    expect(titles).not.toContain('Fund trade · Buyer');
  });

  describe('withdrawing before payment (CT1)', () => {
    it.each(['BUYER', 'SELLER'] as const)(
      'leads the %s to the cancel screen, which checks for a payment before it offers anything',
      async (role) => {
        serve(workspaceTrade('PENDING_PAYMENT', role));
        show('actions');
        const link = await screen.findByRole('link', { name: 'Withdraw from this trade' });
        expect(link.getAttribute('href')).toBe(`/trade/${id(1)}/cancel`);
        expect(callsTo(api.call, 'POST', '/trades/:id/cancel')).toHaveLength(0);
      },
    );

    it('shows an agreed trade that was cancelled as CT2, and says nothing is to settle only when no payment is on record', async () => {
      serve(workspaceTrade('CANCELLED', 'BUYER', { acceptedAt: '2026-09-30T08:41:00.000Z' }), {
        'GET /trades/:code/payment/status': paymentRead('NONE'),
      });
      show();
      expect(await screen.findByRole('heading', { name: 'Trade cancelled' })).toBeTruthy();
      expect(await screen.findByText(/never confirmed a payment on this trade/)).toBeTruthy();
      expect(screen.queryByText(/ended without any payment/)).toBeNull();
    });

    it('does not say nothing is to settle when a payment has landed on the cancelled trade', async () => {
      serve(workspaceTrade('CANCELLED', 'BUYER', { acceptedAt: '2026-09-30T08:41:00.000Z' }), {
        'GET /trades/:code/payment/status': paymentRead('CONFIRMED'),
      });
      show();
      expect(await screen.findByText(/may have reached Komtru/)).toBeTruthy();
      expect(screen.queryByText(/nothing to settle/)).toBeNull();
    });

    it.each(['FUNDED', 'SHIPPED', 'INSPECTION', 'DISPUTED', 'COMPLETED'])(
      'offers no withdrawal once the trade is %s',
      async (status) => {
        serve(workspaceTrade(status, 'BUYER'));
        show('actions');
        await screen.findByRole('list', { name: 'Actions on this trade' });
        expect(screen.queryByRole('link', { name: /withdraw/i })).toBeNull();
      },
    );
  });

  /* F-038's second entry point. The workspace is where a person lands from their trade list, so if the
     rating is only offered on the result screen it is missed by everyone who comes back later. Both
     finished bodies are named here: COMPLETED draws `Settlement`, SETTLED draws `TradeComplete`, and
     deleting the offer from either one has to turn this red. */
  describe('the rating, offered from the finished trade (F-038)', () => {
    it.each([
      ['COMPLETED', 'BUYER', 'Leave a review'],
      ['SETTLED', 'BUYER', 'Leave a review'],
      ['COMPLETED', 'SELLER', 'Rate this buyer'],
      ['SETTLED', 'SELLER', 'Rate this buyer'],
    ])('offers it on a %s trade to the %s', async (status, role, label) => {
      serve(workspaceTrade(status, role as 'BUYER' | 'SELLER'), {
        'GET /trades/:id/rating': ratingRead({ yourRole: role }),
      });
      show();
      const link = await screen.findByRole('link', { name: label });
      expect(link.getAttribute('href')).toBe(`/trade/${id(1)}/review`);
    });

    it('offers the response instead when the other party has reviewed and nobody has answered', async () => {
      serve(workspaceTrade('SETTLED', 'SELLER'), {
        'GET /trades/:id/rating': ratingRead({
          yourRole: 'SELLER',
          canRate: false,
          refusal: 'ALREADY_RATED',
          received: ratingReceived(),
        }),
      });
      show();
      const link = await screen.findByRole('link', { name: 'Respond to the review' });
      expect(link.getAttribute('href')).toBe(`/trade/${id(1)}/review/respond`);
    });

    it.each(['ALREADY_RATED', 'WINDOW_CLOSED'])(
      'offers nothing once the platform says %s',
      async (refusal) => {
        serve(workspaceTrade('SETTLED', 'BUYER'), {
          'GET /trades/:id/rating': ratingRead({ canRate: false, refusal }),
        });
        show();
        // the body itself has loaded, so the absence below is an answered read and not an unfinished one
        expect(await screen.findByRole('heading', { name: 'Trade complete' })).toBeTruthy();
        expect(screen.queryByRole('link', { name: /review|rate this buyer/i })).toBeNull();
      },
    );
  });
});
