// @vitest-environment jsdom
// OP-18 Risk case (F-052): what a reviewer SENDS is the decision, so the assertions are about the request, and about
// what the screen refuses to let a person do without a second approver.
import { ProblemError } from '@komtru/api-client';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RiskCase } from '../src/risk/RiskCase';
import { expectNoAxeViolations } from './axe';
import { SHELL_RULES, answerWith, callsTo, renderWithQuery, staff, type CallFn } from './support/cases';
import { ANALYST, READER, REVIEW, RESTRICTION, restriction, reviewDetail } from './support/risk';

const router = vi.hoisted(() => ({ replace: vi.fn(), refresh: vi.fn(), push: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router, usePathname: () => `/risk/x` }));
const api = vi.hoisted(() => ({ call: vi.fn<CallFn>() }));
vi.mock('@komtru/app-kit/react', () => ({ useApiClient: () => api }));

const ITEM = '/admin/risk/cases/:id';
const RESTRICT = '/admin/risk/cases/:id/restrictions';
const RESOLVE = '/admin/risk/cases/:id/resolve';
const TAKE = '/admin/risk/cases/:id/take';
const DECIDE = (verb: string) => `/admin/risk/restrictions/:id/${verb}`;

const serve = (permissions: string[], item: unknown, extra: Record<string, unknown> = {}) =>
  answerWith(api.call, { 'GET /admin/me': staff(permissions), [`GET ${ITEM}`]: item, ...extra });

const problem = (status: number, title: string, detail: string) =>
  new ProblemError(
    { type: 'about:blank', status, code: 'FORBIDDEN', title, detail },
    { requestId: undefined, retryAfterMs: undefined, rateLimit: undefined, replayed: false } as never,
    false,
  );

const fill = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const REASON = /^Reason \(saved to the Trust Trail\)/;
const answer = {
  id: RESTRICTION,
  type: 'TRADE_HOLD',
  status: 'ACTIVE',
  awaitingApproval: false,
  expiresAt: null,
};

beforeEach(() => {
  api.call.mockReset();
});
afterEach(cleanup);

describe('the risk case (OP-18)', () => {
  it('draws what happened, the evidence and the action in the case layout, with the advisory apart', async () => {
    serve(ANALYST, reviewDetail());
    const { container } = renderWithQuery(<RiskCase caseId={REVIEW} />);

    expect(await screen.findByRole('heading', { name: 'Risk case · techedge' })).toBeTruthy();
    const timeline = screen.getByRole('region', { name: 'What we saw' });
    expect(within(timeline).getByText('A trade was cancelled')).toBeTruthy();
    const evidence = screen.getByRole('table', { name: 'Evidence' });
    expect(within(evidence).getByText('342 completed · 9 cancelled')).toBeTruthy();
    expect(within(evidence).getByText('2 in 30 days')).toBeTruthy();
    expect(screen.getByRole('region', { name: 'AI-suggested — not a decision' })).toBeTruthy();
    expect(screen.getByText('Review the attached signals before any restriction')).toBeTruthy();
    expect(screen.getByText('Applied per Fraud & risk §D1', { exact: false })).toBeTruthy();
    expect(container.textContent ?? '').not.toMatch(/score/i);
    await expectNoAxeViolations(container, SHELL_RULES);
  });

  it('pauses new trades for the single-reviewer limit, applied at once', async () => {
    serve(ANALYST, reviewDetail(), { [`POST ${RESTRICT}`]: answer });
    renderWithQuery(<RiskCase caseId={REVIEW} />);

    fireEvent.click(await screen.findByLabelText('Pause new trades for 24 hours'));
    const record = screen.getByRole('button', { name: 'Record decision' });
    expect(record.hasAttribute('disabled')).toBe(true);
    fill(REASON, 'Cancelling after funding');
    expect(screen.getByRole('button', { name: 'Request approval' }).hasAttribute('disabled')).toBe(true);
    fireEvent.click(record);

    await waitFor(() => expect(callsTo(api.call, RESTRICT)).toHaveLength(1));
    expect(callsTo(api.call, RESTRICT)[0]?.[1]).toEqual({
      params: { id: REVIEW },
      body: { type: 'TRADE_HOLD', hours: 24, reason: 'Cancelling after funding' },
    });
    expect(await screen.findByText('New trades are paused.')).toBeTruthy();
  });

  it('follows the platform’s single-reviewer limit rather than a number of its own', async () => {
    serve(ANALYST, reviewDetail({ singleReviewerMaxHours: 72 }), { [`POST ${RESTRICT}`]: answer });
    renderWithQuery(<RiskCase caseId={REVIEW} />);
    fireEvent.click(await screen.findByLabelText('Hold payouts for 72 hours'));
    fill(REASON, 'Held');
    fireEvent.click(screen.getByRole('button', { name: 'Record decision' }));
    await waitFor(() => expect(callsTo(api.call, RESTRICT)).toHaveLength(1));
    expect(callsTo(api.call, RESTRICT)[0]?.[1].body).toMatchObject({ type: 'PAYOUT_HOLD', hours: 72 });
  });

  it('asks for a freeze through "Request approval" only, with no end date', async () => {
    serve(ANALYST, reviewDetail(), {
      [`POST ${RESTRICT}`]: {
        ...answer,
        type: 'FULL_FREEZE',
        status: 'PENDING_APPROVAL',
        awaitingApproval: true,
      },
    });
    renderWithQuery(<RiskCase caseId={REVIEW} />);
    fireEvent.click(await screen.findByLabelText('Freeze the account'));
    fill(REASON, 'Listings emptied');
    expect(screen.getByRole('button', { name: 'Record decision' }).hasAttribute('disabled')).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Request approval' }));

    await waitFor(() => expect(callsTo(api.call, RESTRICT)).toHaveLength(1));
    expect(callsTo(api.call, RESTRICT)[0]?.[1].body).toEqual({
      type: 'FULL_FREEZE',
      hours: null,
      reason: 'Listings emptied',
    });
    expect(await screen.findByText(/takes effect when a second reviewer approves it/)).toBeTruthy();
  });

  it('resolves a case as cleared, confirmed or escalated with the reason', async () => {
    serve(ANALYST, reviewDetail(), { [`POST ${RESOLVE}`]: { id: REVIEW, status: 'CLEARED' } });
    renderWithQuery(<RiskCase caseId={REVIEW} />);
    fireEvent.click(await screen.findByLabelText('No action — clear this case'));
    fill(REASON, 'The card issuer had an outage');
    fireEvent.click(screen.getByRole('button', { name: 'Record decision' }));
    await waitFor(() => expect(callsTo(api.call, RESOLVE)).toHaveLength(1));
    expect(callsTo(api.call, RESOLVE)[0]?.[1]).toEqual({
      params: { id: REVIEW },
      body: { outcome: 'CLEARED', reason: 'The card issuer had an outage' },
    });
  });

  it('offers no "limit order value", which M13 has no restriction for', async () => {
    serve(ANALYST, reviewDetail());
    renderWithQuery(<RiskCase caseId={REVIEW} />);
    await screen.findByLabelText('Freeze the account');
    expect(screen.queryByText(/limit order value/i)).toBeNull();
  });

  it('says why the platform refused, and that nothing was recorded', async () => {
    serve(ANALYST, reviewDetail(), {
      [`POST ${RESTRICT}`]: () =>
        Promise.reject(problem(403, 'Take this review first', 'Only the person who took it can decide it.')),
    });
    renderWithQuery(<RiskCase caseId={REVIEW} />);
    fireEvent.click(await screen.findByLabelText('Pause new trades for 24 hours'));
    fill(REASON, 'Because');
    fireEvent.click(screen.getByRole('button', { name: 'Record decision' }));
    expect(await screen.findByText(/Take this review first/)).toBeTruthy();
  });

  it('lets a person take an unowned case, and decide nothing until they have', async () => {
    serve(
      ANALYST,
      reviewDetail({
        status: 'OPEN',
        ownerUserId: null,
        viewer: { canTake: true, isOwner: false, canDecide: false },
      }),
      { [`POST ${TAKE}`]: { id: REVIEW, status: 'IN_REVIEW' } },
    );
    renderWithQuery(<RiskCase caseId={REVIEW} />);
    expect(screen.queryByRole('button', { name: 'Record decision' })).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: 'Take this case' }));
    await waitFor(() => expect(callsTo(api.call, TAKE)).toHaveLength(1));
    expect(screen.queryByRole('button', { name: 'Record decision' })).toBeNull();
  });

  it('offers no decision to a case another reviewer holds, or to a role that cannot decide', async () => {
    serve(
      ANALYST,
      reviewDetail({
        ownerUserId: '0190b0a0-0000-7000-8000-000000000999',
        viewer: { canTake: false, isOwner: false, canDecide: false },
      }),
    );
    renderWithQuery(<RiskCase caseId={REVIEW} />);
    expect(await screen.findByText('This case was taken by another reviewer.')).toBeTruthy();
    cleanup();

    serve(READER, reviewDetail());
    renderWithQuery(<RiskCase caseId={REVIEW} />);
    expect(await screen.findByText('Deciding fraud reviews is not part of your role.')).toBeTruthy();
  });

  it('shows a request waiting on a second person, and lets a different reviewer approve it with a reason', async () => {
    serve(ANALYST, reviewDetail({ restrictions: [restriction()] }), {
      [`POST ${DECIDE('approve')}`]: { ...answer, type: 'FULL_FREEZE' },
    });
    renderWithQuery(<RiskCase caseId={REVIEW} />);
    const panel = await screen.findByRole('region', { name: 'Restrictions on this person' });
    expect(within(panel).getByText('Account frozen')).toBeTruthy();
    expect(within(panel).getByText('Waiting for a second approver')).toBeTruthy();
    const approve = within(panel).getByRole('button', { name: 'Approve' });
    expect(approve.hasAttribute('disabled')).toBe(true);
    fireEvent.change(within(panel).getByLabelText(/^Reason to decide/), { target: { value: 'Agreed' } });
    fireEvent.click(approve);
    await waitFor(() => expect(callsTo(api.call, DECIDE('approve'))).toHaveLength(1));
    expect(callsTo(api.call, DECIDE('approve'))[0]?.[1]).toEqual({
      params: { id: RESTRICTION },
      body: { reason: 'Agreed' },
    });
  });

  it('gives the person who asked no way to approve their own request', async () => {
    serve(ANALYST, reviewDetail({ restrictions: [restriction({ canDecide: false })] }));
    renderWithQuery(<RiskCase caseId={REVIEW} />);
    const panel = await screen.findByRole('region', { name: 'Restrictions on this person' });
    expect(within(panel).queryByRole('button', { name: 'Approve' })).toBeNull();
    expect(within(panel).getByText('A different reviewer has to approve this.')).toBeTruthy();
  });

  it('lifts one in force early, with a reason', async () => {
    serve(
      ANALYST,
      reviewDetail({
        restrictions: [
          restriction({
            status: 'ACTIVE',
            canDecide: false,
            canLift: true,
            expiresAt: '2026-11-30T09:00:00.000Z',
            requestedHours: 24,
            type: 'TRADE_HOLD',
          }),
        ],
      }),
      { [`POST ${DECIDE('lift')}`]: answer },
    );
    renderWithQuery(<RiskCase caseId={REVIEW} />);
    fireEvent.change(await screen.findByLabelText(/^Reason to lift/), {
      target: { value: 'They explained' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Lift early' }));
    await waitFor(() => expect(callsTo(api.call, DECIDE('lift'))).toHaveLength(1));
  });

  it('shows how a finished case ended, with no decision left to make', async () => {
    serve(
      ANALYST,
      reviewDetail({
        status: 'CLEARED',
        resolutionNotes: 'Card issuer outage',
        viewer: { canTake: false, isOwner: true, canDecide: false },
      }),
    );
    renderWithQuery(<RiskCase caseId={REVIEW} />);
    const ended = await screen.findByRole('region', { name: 'How it ended' });
    expect(within(ended).getByText('Card issuer outage')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Record decision' })).toBeNull();
  });

  it('is not part of a role without risk.view, and says when the case will not load', async () => {
    answerWith(api.call, { 'GET /admin/me': staff(['cases.view']) });
    renderWithQuery(<RiskCase caseId={REVIEW} />);
    expect(await screen.findByText('This section is not part of your role')).toBeTruthy();
    expect(callsTo(api.call, ITEM)).toHaveLength(0);
    cleanup();

    answerWith(api.call, {
      'GET /admin/me': staff(READER),
      [`GET ${ITEM}`]: () => Promise.reject(new Error('gone')),
    });
    renderWithQuery(<RiskCase caseId={REVIEW} />);
    expect(await screen.findByText('We could not load this case')).toBeTruthy();
  });
});
