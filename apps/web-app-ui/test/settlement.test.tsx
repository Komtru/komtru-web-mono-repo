// @vitest-environment jsdom
// F-034, Track C: the offer a party answers (RX-13 seller, RX-14 buyer) and the agreement (RX-15).
// Every figure is the platform's; the tests assert the screen prints them and never derives one.
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Settlement } from '../src/trade/dispute/Settlement';
import { WithDispute } from '../src/trade/dispute/DisputeScreen';
import { CaseStatus } from '../src/trade/dispute/CaseStatus';
import { SellerNotice } from '../src/trade/dispute/SellerNotice';
import { expectNoAxeViolations } from './axe';
import { answerWith, callsTo, id, renderWithApi, workspaceTrade } from './support/workspace';
import type { CallFn } from './support/trade';

const api = vi.hoisted(() => ({ call: vi.fn<CallFn>() }));

const TRADE = id(1);
const CASE = id(50);
const BUYER = id(11);
const SELLER = id(12);
const OFFER = id(60);
const COUNTER = id(61);

const proposal = (over: Record<string, unknown> = {}) => ({
  id: OFFER,
  disputeId: CASE,
  proposedByUserId: BUYER,
  outcome: 'REFUND_BUYER_PARTIAL',
  amountToBuyerMinor: '4000000',
  amountToSellerMinor: '15500000',
  note: 'The screen has a scratch that isn’t in the listing photos.',
  status: 'PROPOSED',
  respondedByUserId: null,
  respondedAt: null,
  createdAt: '2026-11-19T10:00:00.000Z',
  ...over,
});

const detail = (over: Record<string, unknown> = {}) => ({
  id: CASE,
  disputeNumber: 88_213,
  code: 'DIS-088213',
  tradeId: TRADE,
  orderId: null,
  status: 'MEDIATION',
  category: 'ITEM_NOT_AS_DESCRIBED',
  creationPath: 'DIRECT_FILING',
  openedReason: 'Not as described.',
  openedByUserId: BUYER,
  buyerUserId: BUYER,
  sellerUserId: SELLER,
  totalEscrowMinor: '19500000',
  window: {
    kind: 'MEDIATION',
    deadlineAt: '2026-11-21T09:00:00.000Z',
    remaining: { hours: 31, minutes: 0, expired: false },
  },
  mediationDeadlineAt: '2026-11-21T09:00:00.000Z',
  evidenceDeadlineAt: '2026-11-24T09:00:00.000Z',
  evidenceReopenedAt: null,
  decidedAt: null,
  appealDeadlineAt: null,
  appealFiledAt: null,
  closedAt: null,
  createdAt: '2026-11-19T09:00:00.000Z',
  yourRole: 'SELLER',
  decisions: [],
  proposals: [proposal()],
  ...over,
});

const mediated = (over: Record<string, unknown> = {}) => ({
  id: '9',
  disputeId: CASE,
  decisionType: 'MEDIATED',
  decidedByUserId: null,
  outcome: 'REFUND_BUYER_PARTIAL',
  amountToBuyerMinor: '4000000',
  amountToSellerMinor: '15500000',
  appealOutcome: null,
  rationale: 'Agreed by both parties in mediation.',
  agreedNote: null,
  decidedAt: '2026-11-19T12:00:00.000Z',
  ...over,
});

const serve = (over: Record<string, unknown> = {}, role: 'BUYER' | 'SELLER' = 'SELLER') =>
  answerWith(api.call, {
    'GET /trades/:id': workspaceTrade('DISPUTED', role),
    'GET /trades/:id/dispute': detail({ yourRole: role }),
    'GET /disputes/:id': detail({ yourRole: role }),
    ...over,
  });

let assign: ReturnType<typeof vi.fn>;
beforeEach(() => {
  api.call.mockReset();
  assign = vi.fn();
  Object.defineProperty(window, 'location', { value: { assign }, writable: true });
});
afterEach(cleanup);

describe('the seller answers the buyer’s offer (RX-13)', () => {
  it('shows the platform’s amounts and the buyer’s words, with accept and decline', async () => {
    serve();
    const { container } = renderWithApi(api.call, <Settlement id={TRADE} disputeId={CASE} />);
    await screen.findByText('Settlement offer for you');
    expect(screen.getByText('₦40,000')).toBeTruthy();
    expect(screen.getByText('₦155,000')).toBeTruthy();
    expect(screen.getByText(/scratch that isn’t in the listing photos/)).toBeTruthy();
    expect(screen.getByText(/Auto-escalates to TrustOps in 31h/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Accept offer' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Decline — let TrustOps decide' })).toBeTruthy();
    // A counter-offer needs an amount the platform cannot complete for us: not drawn.
    expect(screen.queryByText(/Counter-offer/)).toBeNull();
    await expectNoAxeViolations(container, ['heading-order']);
  });

  it('accepts, answering the proposal by id, then goes to the agreement', async () => {
    serve({
      'POST /disputes/:id/mediation/proposals/:proposalId/respond': {
        proposal: proposal({ status: 'ACCEPTED' }),
        dispute: null,
      },
    });
    renderWithApi(api.call, <Settlement id={TRADE} disputeId={CASE} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Accept offer' }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith(`/trade/${TRADE}/settlement`));
    const sent = callsTo(api.call, 'POST', '/disputes/:id/mediation/proposals/:proposalId/respond')[0];
    expect(sent?.body).toEqual({ accept: true });
    expect(sent?.params).toEqual({ id: CASE, proposalId: OFFER });
  });

  it('declines and goes back to the case', async () => {
    serve({
      'POST /disputes/:id/mediation/proposals/:proposalId/respond': {
        proposal: proposal({ status: 'DECLINED' }),
        dispute: null,
      },
    });
    renderWithApi(api.call, <Settlement id={TRADE} disputeId={CASE} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Decline — let TrustOps decide' }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith(`/trade/${TRADE}/dispute/status`));
    expect(
      callsTo(api.call, 'POST', '/disputes/:id/mediation/proposals/:proposalId/respond')[0]?.body,
    ).toEqual({ accept: false });
  });

  it('says so when the offer was already answered', async () => {
    serve({
      'POST /disputes/:id/mediation/proposals/:proposalId/respond': new Error('boom'),
    });
    renderWithApi(api.call, <Settlement id={TRADE} disputeId={CASE} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Accept offer' }));
    expect((await screen.findByRole('alert')).textContent).toContain('couldn’t');
  });

  it('reads a return offer as a return', async () => {
    serve({
      'GET /disputes/:id': detail({
        proposals: [
          proposal({
            outcome: 'REFUND_BUYER_FULL',
            amountToBuyerMinor: '19500000',
            amountToSellerMinor: '0',
            note: 'Full refund; the item goes back, return shipping self-arranged. Thanks.',
          }),
        ],
      }),
    });
    renderWithApi(api.call, <Settlement id={TRADE} disputeId={CASE} />);
    await screen.findByText('Settlement offer for you');
    expect(screen.getByText(/the item goes back, return shipping self-arranged/)).toBeTruthy();
    expect(screen.getByText('Item')).toBeTruthy();
  });
});

describe('the buyer answers the seller’s counter-offer (RX-14)', () => {
  const counter = proposal({
    id: COUNTER,
    proposedByUserId: SELLER,
    amountToBuyerMinor: '2500000',
    amountToSellerMinor: '17000000',
    note: 'Happy to meet in the middle on the scratch.',
    createdAt: '2026-11-19T11:00:00.000Z',
  });
  const own = proposal({ status: 'SUPERSEDED' });

  it('sets their counter beside the buyer’s own offer, using the platform’s figures', async () => {
    serve({ 'GET /disputes/:id': detail({ yourRole: 'BUYER', proposals: [own, counter] }) }, 'BUYER');
    const { container } = renderWithApi(api.call, <Settlement id={TRADE} disputeId={CASE} />);
    await screen.findByText('The seller’s counter-offer');
    expect(screen.getByText('₦40,000 — your offer')).toBeTruthy();
    expect(screen.getByText('₦25,000 — their counter')).toBeTruthy();
    expect(screen.getByText('₦155,000')).toBeTruthy();
    expect(screen.getByText('₦170,000')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Accept ₦25,000' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'View the evidence' })).toBeTruthy();
    await expectNoAxeViolations(container, ['heading-order']);
  });

  it('accepts the counter by its own id', async () => {
    serve(
      {
        'GET /disputes/:id': detail({ yourRole: 'BUYER', proposals: [own, counter] }),
        'POST /disputes/:id/mediation/proposals/:proposalId/respond': { proposal: counter, dispute: null },
      },
      'BUYER',
    );
    renderWithApi(api.call, <Settlement id={TRADE} disputeId={CASE} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Accept ₦25,000' }));
    await waitFor(() => expect(assign).toHaveBeenCalled());
    expect(
      callsTo(api.call, 'POST', '/disputes/:id/mediation/proposals/:proposalId/respond')[0]?.params,
    ).toEqual({
      id: CASE,
      proposalId: COUNTER,
    });
  });
});

describe('an offer of your own, and no offer', () => {
  it('waits, with no accept button, when the only open offer is yours', async () => {
    serve({ 'GET /disputes/:id': detail({ yourRole: 'BUYER' }) }, 'BUYER');
    renderWithApi(api.call, <Settlement id={TRADE} disputeId={CASE} />);
    await screen.findByText(/Your offer is with/);
    expect(screen.queryByRole('button', { name: /Accept/ })).toBeNull();
  });

  it('says there is nothing to answer when no offer is open', async () => {
    serve({ 'GET /disputes/:id': detail({ proposals: [] }) });
    renderWithApi(api.call, <Settlement id={TRADE} disputeId={CASE} />);
    await screen.findByText(/No settlement offer is open on this case/);
  });

  it('offers nothing once mediation has closed', async () => {
    serve({ 'GET /disputes/:id': detail({ status: 'OPEN_EVIDENCE_COLLECTION' }) });
    renderWithApi(api.call, <Settlement id={TRADE} disputeId={CASE} />);
    await screen.findByText(/No settlement offer is open on this case/);
    expect(screen.queryByRole('button', { name: 'Accept offer' })).toBeNull();
  });
});

describe('settlement agreed (RX-15)', () => {
  const agreed = (over: Record<string, unknown> = {}) =>
    detail({
      status: 'DECIDED',
      decidedAt: '2026-11-19T12:00:00.000Z',
      decisions: [mediated(over)],
      proposals: [proposal({ status: 'ACCEPTED' })],
    });

  it('states the agreed split from the decision, to the buyer', async () => {
    serve(
      { 'GET /disputes/:id': agreed({}), 'GET /trades/:id': workspaceTrade('RESOLVED_REFUNDED', 'BUYER') },
      'BUYER',
    );
    const { container } = renderWithApi(api.call, <Settlement id={TRADE} disputeId={CASE} />);
    await screen.findByText('Settlement agreed');
    expect(screen.getByText('Agreed for the buyer')).toBeTruthy();
    expect(screen.getByText('₦40,000')).toBeTruthy();
    expect(screen.getByText('Agreed for the seller')).toBeTruthy();
    expect(screen.getByText('₦155,000')).toBeTruthy();
    expect(screen.getByText('Resolved by agreement')).toBeTruthy();
    await expectNoAxeViolations(container, ['heading-order']);
  });

  it('does not show a reviewer’s decision as an agreement', async () => {
    serve({
      'GET /disputes/:id': agreed({ decisionType: 'ORIGINAL' }),
    });
    renderWithApi(api.call, <Settlement id={TRADE} disputeId={CASE} />);
    await screen.findByText(/No settlement offer is open on this case/);
    expect(screen.queryByText('Settlement agreed')).toBeNull();
  });
});

describe('states the screen owes', () => {
  it('shows a loading skeleton, then an error with retry when the case cannot be read', async () => {
    serve({ 'GET /disputes/:id': new Error('boom') });
    renderWithApi(api.call, <Settlement id={TRADE} disputeId={CASE} />);
    await screen.findByRole('button', { name: /try again/i });
  });

  it('refuses when the trade has no case', async () => {
    serve({ 'GET /trades/:id/dispute': null });
    renderWithApi(api.call, <WithDispute id={TRADE} screen="settlement" />);
    await screen.findByText(/There is no issue open on this trade/);
  });
});

describe('the ways in', () => {
  it('the seller’s notice links to the offer when the buyer has one open', async () => {
    serve();
    renderWithApi(api.call, <SellerNotice id={TRADE} disputeId={CASE} />);
    const link = await screen.findByRole('link', { name: 'Review the offer' });
    expect(link.getAttribute('href')).toBe(`/trade/${TRADE}/settlement`);
  });

  it('the buyer’s case links to the seller’s counter when one is open', async () => {
    const counter = proposal({
      id: COUNTER,
      proposedByUserId: SELLER,
      createdAt: '2026-11-19T11:00:00.000Z',
    });
    serve({ 'GET /disputes/:id': detail({ yourRole: 'BUYER', proposals: [counter] }) }, 'BUYER');
    renderWithApi(api.call, <CaseStatus id={TRADE} disputeId={CASE} />);
    const link = await screen.findByRole('link', { name: 'Review the offer' });
    expect(link.getAttribute('href')).toBe(`/trade/${TRADE}/settlement`);
  });

  it('draws no link when no one has offered', async () => {
    serve({ 'GET /disputes/:id': detail({ proposals: [] }) });
    renderWithApi(api.call, <SellerNotice id={TRADE} disputeId={CASE} />);
    await screen.findByText('Respond with evidence');
    expect(screen.queryByRole('link', { name: 'Review the offer' })).toBeNull();
  });
});
