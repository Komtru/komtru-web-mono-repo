// @vitest-environment jsdom
// OP-20 and OP-22 (F-035): the decision a reviewer records is the money the platform moves, so the
// assertions here are about what is SENT — the outcome and two kobo amounts that add up to the escrow.
import { ProblemError } from '@komtru/api-client';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DisputeCase } from '../src/disputes/DisputeCase';
import { splitFor } from '../src/disputes/format';
import { expectNoAxeViolations } from './axe';
import { SHELL_RULES, answerWith, callsTo, renderWithQuery, staff, type CallFn } from './support/cases';
import {
  DISPUTE,
  ESCROW,
  LEAD,
  ME,
  OTHER_REVIEWER,
  REVIEWER,
  appealed,
  decided,
  staffDispute,
} from './support/disputes';

const router = vi.hoisted(() => ({ replace: vi.fn(), refresh: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router, usePathname: () => '/disputes' }));
const api = vi.hoisted(() => ({ call: vi.fn<CallFn>() }));
vi.mock('@komtru/app-kit/react', () => ({ useApiClient: () => api }));

const ITEM = '/admin/disputes/:id';
const DECIDE = '/admin/disputes/:id/decide';
const APPEAL_DECIDE = '/admin/disputes/:id/appeal-decide';
const ASSIGN = '/admin/disputes/:id/assign';

const serve = (permissions: string[], item: unknown, extra: Record<string, unknown> = {}) =>
  answerWith(api.call, { 'GET /admin/me': staff(permissions), [`GET ${ITEM}`]: item, ...extra });

const problem = (status: number, title: string, detail: string) =>
  new ProblemError(
    { type: 'about:blank', status, code: 'CONFLICT', title, detail },
    { requestId: undefined, retryAfterMs: undefined, rateLimit: undefined, replayed: false } as never,
    false,
  );

const fill = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

beforeEach(() => {
  api.call.mockReset();
});
afterEach(cleanup);

describe('the dispute case (OP-20)', () => {
  it('draws both sides, where it stands and the decision in the case layout', async () => {
    serve(REVIEWER, staffDispute());
    const { container } = renderWithQuery(<DisputeCase disputeId={DISPUTE} />);

    const buyer = await screen.findByRole('region', { name: 'Buyer’s evidence' });
    expect(within(buyer).getByText('Delivered unit is Midnight; listing said Sierra Blue.')).toBeTruthy();
    const seller = screen.getByRole('region', { name: 'Seller’s response' });
    expect(within(seller).getByText('Same batch; happy to reship the right colour.')).toBeTruthy();
    expect(within(seller).getByText('1 file attached')).toBeTruthy();
    expect(screen.getByText('Direct settlement tried, no agreement')).toBeTruthy();
    expect(screen.getByRole('heading', { name: /Dispute · DIS-088213/ })).toBeTruthy();
    expect(screen.getByText('Applied per Disputes §D4', { exact: false })).toBeTruthy();
    await expectNoAxeViolations(container, SHELL_RULES);
  });

  it('records a full refund as the whole escrow to the buyer and nothing to the seller', async () => {
    serve(REVIEWER, staffDispute(), { [`POST ${DECIDE}`]: { dispute: staffDispute(), decision: {} } });
    renderWithQuery(<DisputeCase disputeId={DISPUTE} />);

    fireEvent.click(await screen.findByLabelText('Full refund to the buyer'));
    const record = screen.getByRole('button', { name: 'Record decision' });
    expect(record.hasAttribute('disabled')).toBe(true);
    fill('Reason (saved to the case record)', 'The photos show a different colour.');
    fireEvent.click(record);

    await waitFor(() => expect(callsTo(api.call, DECIDE)).toHaveLength(1));
    expect(callsTo(api.call, DECIDE)[0]?.[1]).toEqual({
      params: { id: DISPUTE },
      body: {
        outcome: 'REFUND_BUYER_FULL',
        amountToBuyerMinor: ESCROW,
        amountToSellerMinor: '0',
        rationale: 'The photos show a different colour.',
      },
    });
  });

  it('records a partial as the typed naira to the buyer and exactly the rest to the seller', async () => {
    serve(REVIEWER, staffDispute(), { [`POST ${DECIDE}`]: { dispute: staffDispute(), decision: {} } });
    renderWithQuery(<DisputeCase disputeId={DISPUTE} />);

    fireEvent.click(await screen.findByLabelText('Partial settlement'));
    fill('Back to the buyer (₦)', '50,000.50');
    expect(screen.getByText('The seller’s share is ₦144,999, before the trade’s commission.')).toBeTruthy();
    fill('Reason (saved to the case record)', 'Half the accessories were missing.');
    fireEvent.click(screen.getByRole('button', { name: 'Record decision' }));

    await waitFor(() => expect(callsTo(api.call, DECIDE)).toHaveLength(1));
    const body = callsTo(api.call, DECIDE)[0]?.[1].body as Record<string, string>;
    expect(body).toMatchObject({
      outcome: 'REFUND_BUYER_PARTIAL',
      amountToBuyerMinor: '5000050',
      amountToSellerMinor: '14499950',
    });
    expect(BigInt(body.amountToBuyerMinor!) + BigInt(body.amountToSellerMinor!)).toBe(BigInt(ESCROW));
  });

  it('will not send a partial that gives the buyer everything or nothing', async () => {
    serve(REVIEWER, staffDispute());
    renderWithQuery(<DisputeCase disputeId={DISPUTE} />);
    fireEvent.click(await screen.findByLabelText('Partial settlement'));
    fill('Reason (saved to the case record)', 'Reason');
    fill('Back to the buyer (₦)', '195,000');
    expect(screen.getByRole('button', { name: 'Record decision' }).hasAttribute('disabled')).toBe(true);
    fill('Back to the buyer (₦)', '0');
    expect(screen.getByRole('button', { name: 'Record decision' }).hasAttribute('disabled')).toBe(true);
    expect(callsTo(api.call, DECIDE)).toHaveLength(0);
  });

  it('says why the platform refused the money, and that nothing was recorded', async () => {
    serve(REVIEWER, staffDispute(), {
      [`POST ${DECIDE}`]: () =>
        Promise.reject(
          problem(
            409,
            'The trade is on hold, so the money cannot move yet',
            'Nothing was recorded. Decide again once the hold on the trade is lifted.',
          ),
        ),
    });
    renderWithQuery(<DisputeCase disputeId={DISPUTE} />);
    fireEvent.click(await screen.findByLabelText('Rule in the seller’s favour'));
    fill('Reason (saved to the case record)', 'The listing matched.');
    fireEvent.click(screen.getByRole('button', { name: 'Record decision' }));
    expect(await screen.findByText(/The trade is on hold, so the money cannot move yet/)).toBeTruthy();
    expect(screen.getByText(/Nothing was recorded/)).toBeTruthy();
  });

  it('offers no decision on a case assigned to another reviewer, or to a role that cannot decide', async () => {
    serve(REVIEWER, staffDispute({ assignedReviewerId: OTHER_REVIEWER }));
    renderWithQuery(<DisputeCase disputeId={DISPUTE} />);
    expect(await screen.findByText('This case is assigned to another reviewer.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Record decision' })).toBeNull();
    cleanup();

    serve(['dispute.view'], staffDispute());
    renderWithQuery(<DisputeCase disputeId={DISPUTE} />);
    expect(await screen.findByText('Deciding disputes is not part of your role.')).toBeTruthy();
  });

  it('shows what the money did once decided: the outcome, the amounts and the refund', async () => {
    serve(REVIEWER, decided());
    renderWithQuery(<DisputeCase disputeId={DISPUTE} />);
    const money = await screen.findByRole('region', { name: 'What the money did' });
    expect(within(money).getByText('Refund on its way')).toBeTruthy();
    expect(within(money).getByText('Full refund to the buyer')).toBeTruthy();
    expect(within(money).getByText('₦197,925 (with the Buyer Protection Fee)')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Record decision' })).toBeNull();
  });
});

describe('the appeal review (OP-22)', () => {
  it('lets a lead take an appeal, naming themself', async () => {
    serve(LEAD, appealed(), { [`POST ${ASSIGN}`]: appealed({ status: 'APPEAL_UNDER_REVIEW' }) });
    renderWithQuery(<DisputeCase disputeId={DISPUTE} />);
    expect(await screen.findByText('“The IMEI on the box matches the phone I sent.”')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Take the appeal' }));
    await waitFor(() => expect(callsTo(api.call, ASSIGN)).toHaveLength(1));
    expect(callsTo(api.call, ASSIGN)[0]?.[1]).toEqual({ params: { id: DISPUTE }, body: { reviewerId: ME } });
  });

  it('upholds, and does not offer an overturn the platform cannot carry out', async () => {
    const item = appealed({ status: 'APPEAL_UNDER_REVIEW', assignedAppealLeadId: ME });
    serve(LEAD, item, { [`POST ${APPEAL_DECIDE}`]: { dispute: item, decision: {} } });
    const { container } = renderWithQuery(<DisputeCase disputeId={DISPUTE} />);

    const overturn = await screen.findByLabelText(/Overturn it/);
    expect(overturn.hasAttribute('disabled')).toBe(true);
    expect(screen.getByRole('region', { name: 'The original decision' })).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Uphold the original decision'));
    fill('Reason (saved to the case record)', 'The photos support the original decision.');
    fireEvent.click(screen.getByRole('button', { name: 'Record decision' }));

    await waitFor(() => expect(callsTo(api.call, APPEAL_DECIDE)).toHaveLength(1));
    expect(callsTo(api.call, APPEAL_DECIDE)[0]?.[1].body).toEqual({
      appealOutcome: 'UPHOLD',
      rationale: 'The photos support the original decision.',
    });
    await expectNoAxeViolations(container, SHELL_RULES);
  });
});

describe('splitFor', () => {
  it('adds up to the escrow on every legal choice', () => {
    for (const split of [
      splitFor('REFUND_BUYER_FULL', ESCROW, ''),
      splitFor('RELEASE_SELLER_FULL', ESCROW, ''),
      splitFor('REFUND_BUYER_PARTIAL', ESCROW, '1'),
    ]) {
      expect(split.ok).toBe(true);
      if (split.ok) expect(split.toBuyerMinor + split.toSellerMinor).toBe(BigInt(ESCROW));
    }
    expect(splitFor('REFUND_BUYER_PARTIAL', ESCROW, '1.234').ok).toBe(false);
  });
});
