// @vitest-environment jsdom
import { ProblemError } from '@komtru/api-client';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Person } from '../src/team/Person';
import { expectNoAxeViolations } from './axe';
import { SHELL_RULES, answerWith, callsTo, id, renderWithQuery, staff, type CallFn } from './support/cases';
import { ADA_ID, ALL_TEAM, READ_ONLY_TEAM, detail } from './support/team';

const router = vi.hoisted(() => ({ replace: vi.fn(), refresh: vi.fn(), push: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));
const api = vi.hoisted(() => ({ call: vi.fn<CallFn>() }));
vi.mock('@komtru/app-kit/react', () => ({ useApiClient: () => api }));

const USER = '/admin/users/:id';
const PII = '/admin/users/:id/pii';
const ROLES = '/admin/users/:id/roles';
const ROLE = '/admin/users/:id/roles/:roleCode';
const IMPERSONATION = '/admin/impersonation';

beforeEach(() => {
  api.call.mockReset();
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, value: true });
});
afterEach(cleanup);

const serve = (extra: Record<string, unknown> = {}, permissions = ALL_TEAM) =>
  answerWith(api.call, {
    'GET /admin/me': staff(permissions),
    [`GET ${USER}`]: detail(),
    [`GET ${IMPERSONATION}`]: { session: null },
    ...extra,
  });

const fill = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

const problem = (status: number) =>
  new ProblemError(
    { type: 'about:blank', status, code: 'FORBIDDEN', title: 'No' },
    { requestId: undefined, retryAfterMs: undefined, rateLimit: undefined, replayed: false } as never,
    false,
  );

describe('a person (T-150)', () => {
  it('shows what the platform knows without any personal data', async () => {
    serve();
    const { container } = renderWithQuery(<Person userId={ADA_ID} />);
    await screen.findByText('KMT-U-AAAA01');
    expect(screen.getByText('Identity verified')).toBeTruthy();
    expect(screen.getByText('On')).toBeTruthy();
    expect(screen.getByText('merchant (active)')).toBeTruthy();
    expect(callsTo(api.call, USER)[0]?.[1].query?.['reason']).toBeTruthy();
    expect(callsTo(api.call, PII)).toHaveLength(0);
    await expectNoAxeViolations(container, SHELL_RULES);
  });

  it('says there is no such person on a 404, not that the platform failed', async () => {
    serve({ [`GET ${USER}`]: () => Promise.reject(problem(404)) });
    api.call.mockImplementation((endpoint) =>
      endpoint.path === USER
        ? Promise.reject(problem(404))
        : Promise.resolve(endpoint.path === '/admin/me' ? staff(ALL_TEAM) : { session: null }),
    );
    renderWithQuery(<Person userId={ADA_ID} />);
    expect(await screen.findByText('No such person')).toBeTruthy();
  });

  describe('personal details', () => {
    it('stay hidden until a reason is given, then are fetched once with that reason', async () => {
      serve({ [`GET ${PII}`]: { email: 'ada@example.ng', firstName: 'Ada' } });
      renderWithQuery(<Person userId={ADA_ID} />);
      await screen.findByText('KMT-U-AAAA01');
      expect(screen.queryByText('ada@example.ng')).toBeNull();
      const reveal = screen.getByRole<HTMLButtonElement>('button', { name: 'Reveal personal details' });
      expect(reveal.disabled).toBe(true);
      fill('Why do you need to see them?', 'short');
      expect(reveal.disabled).toBe(true);
      fill('Why do you need to see them?', 'Ticket 4411: she asked us to correct her email');
      expect(reveal.disabled).toBe(false);
      fireEvent.click(reveal);
      expect(await screen.findByText('ada@example.ng')).toBeTruthy();
      expect(screen.getByText('Ada')).toBeTruthy();
      // A field the platform did not send is said to be absent, not blank.
      expect(screen.getAllByText('Not on file').length).toBe(3);
      const calls = callsTo(api.call, PII);
      expect(calls).toHaveLength(1);
      expect(calls[0]?.[1].query).toEqual({ reason: 'Ticket 4411: she asked us to correct her email' });
    });

    it('can be hidden again, after which they are not on the page', async () => {
      serve({ [`GET ${PII}`]: { email: 'ada@example.ng' } });
      renderWithQuery(<Person userId={ADA_ID} />);
      await screen.findByText('KMT-U-AAAA01');
      fill('Why do you need to see them?', 'Ticket 4411: she asked us to correct her email');
      click('Reveal personal details');
      await screen.findByText('ada@example.ng');
      click('Hide them again');
      expect(screen.queryByText('ada@example.ng')).toBeNull();
      expect(screen.getByRole('button', { name: 'Reveal personal details' })).toBeTruthy();
    });

    it('says plainly when the platform refuses the reveal', async () => {
      serve({ [`GET ${PII}`]: () => Promise.reject(problem(403)) });
      api.call.mockImplementation((endpoint) => {
        if (endpoint.path === PII) return Promise.reject(problem(403));
        if (endpoint.path === '/admin/me') return Promise.resolve(staff(ALL_TEAM));
        if (endpoint.path === USER) return Promise.resolve(detail());
        return Promise.resolve({ session: null });
      });
      renderWithQuery(<Person userId={ADA_ID} />);
      await screen.findByText('KMT-U-AAAA01');
      fill('Why do you need to see them?', 'Ticket 4411: she asked us to correct her email');
      click('Reveal personal details');
      expect(await screen.findByText(/You cannot reveal their details/)).toBeTruthy();
    });
  });

  describe('giving a role', () => {
    it('sends the role, the reason and the end date, and says it is live when it is granted', async () => {
      serve({ [`POST ${ROLES}`]: { status: 'GRANTED', assignmentId: id(1) } });
      renderWithQuery(<Person userId={ADA_ID} />);
      await screen.findByText('KMT-U-AAAA01');
      const give = screen.getByRole<HTMLButtonElement>('button', { name: 'Give the role' });
      expect(give.disabled).toBe(true);
      fill('Role', 'ANALYST');
      fill('Ends on (optional)', '2027-03-31');
      fill('Reason for giving the role', 'Joined the analytics team on Monday');
      expect(screen.getByText(/takes effect as soon as you grant it/)).toBeTruthy();
      fireEvent.click(give);
      expect(await screen.findByText(/Analyst was granted/)).toBeTruthy();
      expect(callsTo(api.call, ROLES)[0]?.[1]).toEqual({
        params: { id: ADA_ID },
        body: {
          roleCode: 'ANALYST',
          reason: 'Joined the analytics team on Monday',
          expiresAt: '2027-03-31T23:59:59.000Z',
        },
      });
    });

    it('warns that a dual-approval role needs a second person, and says nothing is granted when it waits', async () => {
      serve({
        [`POST ${ROLES}`]: {
          status: 'PENDING_APPROVAL',
          approvalId: id(2),
          expiresAt: '2026-12-09T09:00:00.000Z',
        },
      });
      renderWithQuery(<Person userId={ADA_ID} />);
      await screen.findByText('KMT-U-AAAA01');
      fill('Role', 'FINANCE_ADMIN');
      expect(screen.getByText(/needs a second approver: nothing is granted/)).toBeTruthy();
      fill('Reason for giving the role', 'Covering the settlement run this week');
      click('Ask for approval');
      expect(await screen.findByText(/nothing has been granted yet/)).toBeTruthy();
      expect(screen.getByRole('link', { name: 'Approvals' }).getAttribute('href')).toBe('/team/approvals');
      expect(screen.queryByText(/was granted/)).toBeNull();
      // No end date was chosen, so none was sent.
      expect(callsTo(api.call, ROLES)[0]?.[1].body).toEqual({
        roleCode: 'FINANCE_ADMIN',
        reason: 'Covering the settlement run this week',
      });
    });

    it('draws the decision in the console’s pattern: advisory, then the human, then the policy', async () => {
      serve();
      renderWithQuery(<Person userId={ADA_ID} />);
      await screen.findByText('KMT-U-AAAA01');
      fill('Role', 'ANALYST');
      // Give, take away and view-as are each a staff decision, so each carries the divider.
      expect(screen.getAllByText('a human decides, always')).toHaveLength(3);
      expect(screen.getByRole('group', { name: 'Take a staff role away' })).toBeTruthy();
      expect(screen.getAllByText(/Staff access/).length).toBeGreaterThan(0);
    });

    it('explains a refusal, and does not claim success', async () => {
      api.call.mockImplementation((endpoint) => {
        if (endpoint.path === ROLES) return Promise.reject(problem(409));
        if (endpoint.path === '/admin/me') return Promise.resolve(staff(ALL_TEAM));
        if (endpoint.path === USER) return Promise.resolve(detail());
        return Promise.resolve({ session: null });
      });
      renderWithQuery(<Person userId={ADA_ID} />);
      await screen.findByText('KMT-U-AAAA01');
      fill('Role', 'ANALYST');
      fill('Reason for giving the role', 'Joined the analytics team on Monday');
      click('Give the role');
      expect(await screen.findByText(/conflicts with something already in place/)).toBeTruthy();
      expect(screen.queryByText(/was granted/)).toBeNull();
    });
  });

  describe('taking a role away', () => {
    it('sends the role and reason and says how many sessions ended', async () => {
      serve({ [`DELETE ${ROLE}`]: { revokedAt: '2026-12-08T10:00:00.000Z', staffSessionsRevoked: 2 } });
      renderWithQuery(<Person userId={ADA_ID} />);
      await screen.findByText('KMT-U-AAAA01');
      const take = screen.getByRole<HTMLButtonElement>('button', { name: 'Take the role away' });
      expect(take.disabled).toBe(true);
      fill('Role to remove', 'SUPPORT_AGENT');
      fill('Reason for taking it away', 'Left the support team on Friday');
      expect(take.disabled).toBe(false);
      fireEvent.click(take);
      expect(await screen.findByText(/2 console sessions were ended/)).toBeTruthy();
      expect(callsTo(api.call, ROLE)[0]?.[1]).toEqual({
        params: { id: ADA_ID, roleCode: 'SUPPORT_AGENT' },
        body: { reason: 'Left the support team on Friday' },
      });
    });
  });

  describe('viewing as the person', () => {
    const session = (over: Record<string, unknown> = {}) => ({
      id: id(5),
      staffUserId: id(900),
      subjectUserId: ADA_ID,
      reason: 'Reproducing the checkout error she reported',
      startedAt: '2026-12-08T09:00:00.000Z',
      expiresAt: '2026-12-08T09:30:00.000Z',
      endedAt: null,
      endedReason: null,
      ...over,
    });

    it('needs a reason of ten characters before it starts, and sends it with the person’s id', async () => {
      serve({ [`POST ${IMPERSONATION}`]: session() });
      renderWithQuery(<Person userId={ADA_ID} />);
      await screen.findByText('KMT-U-AAAA01');
      const start = screen.getByRole<HTMLButtonElement>('button', { name: 'Start viewing as them' });
      fill('Why do you need to see their account?', 'too short');
      expect(start.disabled).toBe(true);
      fill('Why do you need to see their account?', 'Reproducing the checkout error she reported');
      expect(start.disabled).toBe(false);
      fireEvent.click(start);
      await waitFor(() =>
        expect(callsTo(api.call, IMPERSONATION).filter(([e]) => e.method === 'post')).toHaveLength(1),
      );
      expect(callsTo(api.call, IMPERSONATION).find(([e]) => e.method === 'post')?.[1].body).toEqual({
        subjectUserId: ADA_ID,
        reason: 'Reproducing the checkout error she reported',
      });
    });

    it('shows a live session for this person, with a way to stop it', async () => {
      serve({
        [`GET ${IMPERSONATION}`]: { session: session() },
        [`DELETE ${IMPERSONATION}`]: session({ endedAt: '2026-12-08T09:10:00.000Z' }),
      });
      renderWithQuery(<Person userId={ADA_ID} />);
      expect(
        await screen.findByText(/You are viewing as this person until 09:30 UTC on 8 Dec 2026/),
      ).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Start viewing as them' })).toBeNull();
      click('Stop viewing as them');
      await waitFor(() =>
        expect(callsTo(api.call, IMPERSONATION).some(([e]) => e.method === 'delete')).toBe(true),
      );
    });

    it('will not start a second while another is live, and says why', async () => {
      serve({ [`GET ${IMPERSONATION}`]: { session: session({ subjectUserId: id(799) }) } });
      renderWithQuery(<Person userId={ADA_ID} />);
      expect(await screen.findByText(/already viewing as someone else/)).toBeTruthy();
      fill('Why do you need to see their account?', 'Reproducing the checkout error she reported');
      expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Start viewing as them' }).disabled).toBe(
        true,
      );
    });
  });

  it('draws only the panels the viewer’s permissions open, and says the rest is read-only', async () => {
    serve({}, READ_ONLY_TEAM);
    renderWithQuery(<Person userId={ADA_ID} />);
    await screen.findByText('KMT-U-AAAA01');
    expect(screen.queryByRole('button', { name: 'Reveal personal details' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Give the role' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Take the role away' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Start viewing as them' })).toBeNull();
    expect(screen.getByText('Your role can read this page but not act on it.')).toBeTruthy();
    // Nor does it ask whether anyone is being impersonated: it may not.
    expect(callsTo(api.call, IMPERSONATION)).toHaveLength(0);
  });
});
