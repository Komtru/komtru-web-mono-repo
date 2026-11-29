// @vitest-environment jsdom
// F-033 (T-199): the return track, as the platform actually runs it.
//
// Q10 (design C13) records a return as the agreed note on a full refund, with return shipping self-arranged, and
// F-035 settles the refund in the agreement's own transaction. So these screens must never say the refund waits on
// the parcel, never offer a tracked method Komtru cannot carry out, and say "released" only of a PROCESSED refund.
import { decisionSchema } from '@komtru/api-client';
import { cleanup, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CaseStatus } from '../src/trade/dispute/CaseStatus';
import { RETURN_AGREED_NOTE, isReturnAgreement, returnDecision } from '../src/trade/dispute/words';
import { RefundReleased } from '../src/trade/return/RefundReleased';
import { ReturnNotTracked } from '../src/trade/return/ReturnNotTracked';
import { ReturnScreen } from '../src/trade/return/ReturnScreen';
import { expectNoAxeViolations } from './axe';
import { answerWith, id, refundRow, refundsRead, renderWithApi, workspaceTrade } from './support/workspace';
import type { CallFn } from './support/trade';

const api = vi.hoisted(() => ({ call: vi.fn<CallFn>() }));

const TRADE = id(1);
const CASE = id(50);
const BUYER = id(11);
const SELLER = id(12);

const decision = (over: Record<string, unknown> = {}) => ({
  id: '7',
  disputeId: CASE,
  decisionType: 'MEDIATED',
  decidedByUserId: null,
  outcome: 'REFUND_BUYER_FULL',
  amountToBuyerMinor: '45200000',
  amountToSellerMinor: '0',
  appealOutcome: null,
  rationale: 'Agreed in mediation between the parties (proposal p-1).',
  agreedNote: RETURN_AGREED_NOTE,
  decidedAt: '2026-11-25T12:00:00.000Z',
  ...over,
});

/** Typed by the contract the screens read, for the pure helpers. */
const parsed = (over: Record<string, unknown> = {}) => decisionSchema.parse(decision(over));

const caseRow = (over: Record<string, unknown> = {}) => ({
  id: CASE,
  disputeNumber: 88_213,
  code: 'DIS-088213',
  tradeId: TRADE,
  orderId: null,
  status: 'DECIDED',
  category: 'ITEM_NOT_AS_DESCRIBED',
  creationPath: 'DIRECT_FILING',
  openedReason: 'The listing said Sierra Blue but I received a Midnight black unit.',
  openedByUserId: BUYER,
  buyerUserId: BUYER,
  sellerUserId: SELLER,
  totalEscrowMinor: '45200000',
  window: {
    kind: 'APPEAL',
    deadlineAt: '2026-12-02T12:00:00.000Z',
    remaining: { hours: 160, minutes: 0, expired: false },
  },
  mediationDeadlineAt: '2026-11-21T09:00:00.000Z',
  evidenceDeadlineAt: '2026-11-24T09:00:00.000Z',
  evidenceReopenedAt: null,
  decidedAt: '2026-11-25T12:00:00.000Z',
  appealDeadlineAt: '2026-12-02T12:00:00.000Z',
  appealFiledAt: null,
  closedAt: null,
  createdAt: '2026-11-19T09:00:00.000Z',
  ...over,
});

const detail = (role: 'BUYER' | 'SELLER', over: Record<string, unknown> = {}) => ({
  ...caseRow(over),
  yourRole: role,
  decisions: [decision()],
  proposals: [],
  ...over,
});

const disputeRefund = (
  status: Parameters<typeof refundRow>[0] = 'PROCESSED',
  over: Record<string, unknown> = {},
) => refundRow(status, { reason: 'DISPUTE_DECISION', ...over });

const serve = (role: 'BUYER' | 'SELLER', over: Record<string, unknown> = {}) =>
  answerWith(api.call, {
    'GET /trades/:id': workspaceTrade('RESOLVED_REFUNDED', role),
    'GET /trades/:id/dispute': caseRow(),
    'GET /disputes/:id': detail(role),
    'GET /trades/:id/refunds': refundsRead(disputeRefund()),
    ...over,
  });

beforeEach(() => {
  api.call.mockReset();
});
afterEach(cleanup);

describe('which decision is a return', () => {
  it('is the in-force decision carrying the note Y1 sends, never a plain refund', () => {
    expect(isReturnAgreement(parsed())).toBe(true);
    expect(isReturnAgreement(parsed({ agreedNote: null }))).toBe(false);
    expect(isReturnAgreement(parsed({ agreedNote: `${RETURN_AGREED_NOTE} Collected Monday.` }))).toBe(true);
    expect(isReturnAgreement(parsed({ agreedNote: 'We settled it ourselves.' }))).toBe(false);
    // A return is a full refund with the item going back; the note on any other outcome is not one.
    expect(isReturnAgreement(parsed({ outcome: 'REFUND_BUYER_PARTIAL' }))).toBe(false);
  });

  it('reads the original or mediated decision, not an appeal row that upheld it', () => {
    const upheld = parsed({ id: '8', decisionType: 'APPEAL', agreedNote: null, appealOutcome: 'UPHOLD' });
    expect(returnDecision({ decisions: [parsed(), upheld] })?.id).toBe('7');
    expect(returnDecision({ decisions: [parsed({ agreedNote: null })] })).toBeUndefined();
  });
});

describe('RX-01 return agreed (buyer, on the case)', () => {
  it('says the refund was issued at agreement and the return is arranged between the parties', async () => {
    serve('BUYER');
    const { container } = renderWithApi(api.call, <CaseStatus id={TRADE} disputeId={CASE} />);

    expect(await screen.findByText('Return agreed — refund issued')).toBeTruthy();
    expect(screen.getByText(/Your ₦458,780\.00 refund began when you agreed/)).toBeTruthy();
    // The reference's "stays protected until the seller confirms" is not what the platform does.
    expect(screen.queryByText(/stays protected/)).toBeNull();
    expect(screen.queryByText(/once .* confirms/)).toBeNull();

    const steps = within(screen.getByLabelText('What happens next'));
    expect(steps.getByText('Agreement recorded')).toBeTruthy();
    expect(steps.getByText('Refund released')).toBeTruthy();
    expect(steps.getByText('Send the item back')).toBeTruthy();
    expect(steps.getByText(/Arranged between you and Amaka B\./)).toBeTruthy();

    expect(screen.getByRole('link', { name: 'How to send it back' }).getAttribute('href')).toBe(
      `/trade/${TRADE}/return`,
    );
    expect(screen.getByRole('link', { name: 'File an appeal' })).toBeTruthy();
    await expectNoAxeViolations(container);
  });

  it.each(['REQUESTED', 'PROCESSING'] as const)(
    'does not say released while the refund is %s',
    async (status) => {
      serve('BUYER', { 'GET /trades/:id/refunds': refundsRead(disputeRefund(status)) });
      renderWithApi(api.call, <CaseStatus id={TRADE} disputeId={CASE} />);
      expect(await screen.findByText('Return agreed — refund on its way')).toBeTruthy();
      expect(screen.queryByText('Refund released')).toBeNull();
      // Nothing says issued until the ledger row does.
      expect(screen.queryByText(/issued/)).toBeNull();
    },
  );

  it.each(['FAILED', 'NEEDS_REVIEW'] as const)('says a %s refund is held, never issued', async (status) => {
    serve('BUYER', { 'GET /trades/:id/refunds': refundsRead(disputeRefund(status)) });
    renderWithApi(api.call, <CaseStatus id={TRADE} disputeId={CASE} />);
    expect(await screen.findByText('Return agreed — refund held')).toBeTruthy();
    expect(screen.queryByText(/issued|released/)).toBeNull();
  });

  it('shows no amount until the refund row gives one', async () => {
    serve('BUYER', { 'GET /trades/:id/refunds': refundsRead() });
    renderWithApi(api.call, <CaseStatus id={TRADE} disputeId={CASE} />);
    expect(await screen.findByText(/Your refund began when you agreed/)).toBeTruthy();
    // The decision's share (₦452,000) leaves out the fee the refund returns, so it is never given as the refund. The
    // trade row still shows it, as the escrowed item the case was about.
    expect(screen.queryByText(/Your ₦452,000/)).toBeNull();
  });

  it('recognises the return when the party added words of their own to the note', async () => {
    serve('BUYER', {
      'GET /disputes/:id': detail('BUYER', {
        decisions: [
          decision({ agreedNote: `${RETURN_AGREED_NOTE} I will drop it at the seller’s shop on Monday.` }),
        ],
      }),
    });
    renderWithApi(api.call, <CaseStatus id={TRADE} disputeId={CASE} />);
    expect(await screen.findByText('Return agreed — refund issued')).toBeTruthy();
  });

  it('keeps the plain H1 for a full refund that is not a return', async () => {
    serve('BUYER', { 'GET /disputes/:id': detail('BUYER', { decisions: [decision({ agreedNote: null })] }) });
    renderWithApi(api.call, <CaseStatus id={TRADE} disputeId={CASE} />);
    expect(await screen.findByText('Refund issued in full')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'How to send it back' })).toBeNull();
  });

  it('H2 points the seller at the incoming return', async () => {
    serve('SELLER');
    renderWithApi(api.call, <CaseStatus id={TRADE} disputeId={CASE} />);
    const link = await screen.findByRole('link', { name: 'See the return' });
    expect(link.getAttribute('href')).toBe(`/trade/${TRADE}/return`);
  });
});

describe('RX-02 send it back (buyer)', () => {
  it('offers no method Komtru cannot carry out, and says the shipping is self-arranged', async () => {
    serve('BUYER');
    const { container } = renderWithApi(api.call, <ReturnScreen id={TRADE} />);

    expect(await screen.findByText('Return shipping is arranged between you')).toBeTruthy();
    expect(screen.getByLabelText(/Drop at a Park Hub/)).toHaveProperty('disabled', true);
    expect(screen.getByLabelText(/Courier pickup/)).toHaveProperty('disabled', true);
    expect(screen.queryByRole('button', { name: /Continue/ })).toBeNull();
    expect(screen.getByRole('link', { name: 'See your refund' }).getAttribute('href')).toBe(
      `/trade/${TRADE}/return/refund`,
    );
    await expectNoAxeViolations(container);
  });

  it('tells a trade with no return so', async () => {
    serve('BUYER', { 'GET /disputes/:id': detail('BUYER', { decisions: [decision({ agreedNote: null })] }) });
    renderWithApi(api.call, <ReturnScreen id={TRADE} />);
    expect(await screen.findByText('There is no return on this trade.')).toBeTruthy();
  });

  it('tells a trade with no case so', async () => {
    serve('BUYER', { 'GET /trades/:id/dispute': null });
    renderWithApi(api.call, <ReturnScreen id={TRADE} />);
    expect(await screen.findByText('There is no return on this trade.')).toBeTruthy();
  });
});

describe('RX-05 return incoming (seller)', () => {
  it('says the item is coming back by arrangement, and does not claim a held payout', async () => {
    serve('SELLER');
    const { container } = renderWithApi(api.call, <ReturnScreen id={TRADE} />);

    expect(await screen.findByText('The item is coming back')).toBeTruthy();
    expect(screen.getByText(/The refund began when you agreed/)).toBeTruthy();
    expect(screen.getByText('Not as described')).toBeTruthy();
    expect(screen.queryByText(/payout stays held/i)).toBeNull();
    expect(screen.queryByRole('link', { name: 'Check the return' })).toBeNull();
    await expectNoAxeViolations(container);
  });
});

describe('RX-07 refund released (buyer)', () => {
  it('says released only of a PROCESSED dispute refund, with the ledger’s own lines', async () => {
    serve('BUYER', {
      // Newest first: a later, unrelated row must not be mistaken for the dispute's refund.
      'GET /trades/:id/refunds': refundsRead(
        refundRow('PROCESSING', { id: id(502), reference: 'refund-502' }),
        disputeRefund(),
      ),
    });
    const { container } = renderWithApi(api.call, <RefundReleased id={TRADE} />);

    expect(await screen.findByRole('heading', { name: 'Refund released' })).toBeTruthy();
    const rows = within(screen.getByLabelText('The refund'));
    expect(rows.getByText('₦458,780.00')).toBeTruthy();
    expect(rows.getByText('₦452,000.00')).toBeTruthy();
    expect(rows.getByText(/Returned with your refund/)).toBeTruthy();
    expect(rows.getByText('refund-501')).toBeTruthy();
    expect(screen.queryByText(/seller confirmed/i)).toBeNull();
    await expectNoAxeViolations(container);
  });

  it('says a refund still moving is on its way', async () => {
    serve('BUYER', { 'GET /trades/:id/refunds': refundsRead(disputeRefund('PROCESSING')) });
    renderWithApi(api.call, <RefundReleased id={TRADE} />);
    expect(await screen.findByRole('heading', { name: 'Refund on its way' })).toBeTruthy();
  });

  it('says a held refund is held, with the reference to quote', async () => {
    serve('BUYER', {
      'GET /trades/:id/refunds': refundsRead(
        disputeRefund('NEEDS_REVIEW', { failureReason: 'The bank returned the transfer.' }),
      ),
    });
    renderWithApi(api.call, <RefundReleased id={TRADE} />);
    expect(await screen.findByRole('heading', { name: 'Your refund hasn’t completed' })).toBeTruthy();
    expect(
      screen.getByText(/The bank returned the transfer\. Contact support with the reference refund-501/),
    ).toBeTruthy();
  });

  it('says nothing about money before the refund row exists', async () => {
    serve('BUYER', { 'GET /trades/:id/refunds': refundsRead() });
    renderWithApi(api.call, <RefundReleased id={TRADE} />);
    expect(await screen.findByText(/We can’t see the refund yet/)).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Refund released' })).toBeNull();
  });

  it('keeps the buyer’s refund screen from the seller', async () => {
    serve('SELLER');
    renderWithApi(api.call, <RefundReleased id={TRADE} />);
    expect(await screen.findByText(/This is the buyer’s refund/)).toBeTruthy();
  });
});

describe('the tracked-return steps Komtru does not run yet', () => {
  it.each([
    ['hand-over', 'Hand It Over'],
    ['status', 'Return in Transit'],
    ['check', 'Check the Return'],
    ['review', 'Return Under Review'],
    ['closed', 'Return Window Closed'],
    ['receipt', 'Return Receipt'],
    ['courier', 'Pickup Booked'],
  ])('%s says it is not available, and leads back to the return', async (step, title) => {
    const { container } = renderWithApi(api.call, <ReturnNotTracked id={TRADE} step={step} />);
    expect(screen.getByRole('heading', { name: title })).toBeTruthy();
    expect(screen.getByText(/Komtru doesn’t track returns yet/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Back to the return' }).getAttribute('href')).toBe(
      `/trade/${TRADE}/return`,
    );
    await expectNoAxeViolations(container);
  });

  it('treats an unknown step as a dead link', () => {
    renderWithApi(api.call, <ReturnNotTracked id={TRADE} step="anything" />);
    expect(screen.getByText(/There is no such step/)).toBeTruthy();
  });
});
