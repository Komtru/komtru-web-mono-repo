// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { evidenceRows } from '../src/park/format';
import { ParkReview } from '../src/park/ParkReview';
import { expectNoAxeViolations } from './axe';
import {
  callsTo,
  type CallFn,
  ME,
  SHELL_RULES,
  answerWith,
  id,
  renderWithQuery,
  staff,
} from './support/cases';
import { ADVISORY, DECIDER, VIEWER, detail, evidence } from './support/park';

const router = vi.hoisted(() => ({ replace: vi.fn(), refresh: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));
const api = vi.hoisted(() => ({ call: vi.fn<CallFn>() }));
vi.mock('@komtru/app-kit/react', () => ({ useApiClient: () => api }));

const APPLICATION = id(701);
const ITEM = '/admin/park/applications/:id';
const DOC = '/admin/park/applications/:id/documents/:docType/:slot';
const ASSIGN = '/admin/park/applications/:id/assign';
const CONFIRM = '/admin/park/applications/:id/confirm-authority';
const APPROVE = '/admin/park/applications/:id/approve';
const CHANGES = '/admin/park/applications/:id/request-changes';

const trail = {
  items: [
    {
      id: 1,
      occurredAt: '2026-11-10T09:00:00.000Z',
      type: 'REGISTERED',
      actorUserId: null,
      reason: null,
      metadata: {},
    },
  ],
  nextCursor: null,
};

const serve = (permissions: string[], item = detail(1), extra: Record<string, unknown> = {}) =>
  answerWith(api.call, {
    'GET /admin/me': staff(permissions),
    [`GET ${ITEM}`]: item,
    'GET /admin/park/applications/count': { awaitingReview: 1 },
    'GET /cases/:id/trail': trail,
    ...extra,
  });

const owned = { ownerUserId: ME, caseState: 'INVESTIGATING', status: 'IN_REVIEW' };
const fill = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

beforeEach(() => {
  api.call.mockReset();
});
afterEach(cleanup);

describe('the hub application review (OP-08)', () => {
  it('shows the application, the evidence matrix, the applicant and the trail in the case layout', async () => {
    serve(DECIDER, detail(1, owned));
    const { container } = renderWithQuery(<ParkReview applicationId={APPLICATION} />);
    expect(await screen.findByText('C-003101')).toBeTruthy();
    const application = await screen.findByRole('region', { name: 'Application' });
    expect(within(application).getByText('14 Jibowu Street')).toBeTruthy();
    expect(within(application).getByText('Yaba, Lagos')).toBeTruthy();
    const matrix = screen.getByRole('region', { name: 'Evidence matrix' });
    const items = within(matrix).getAllByRole('listitem');
    expect(items).toHaveLength(4);
    expect(items[1]?.textContent).toMatch(/Park authority.*2 files submitted · not yet confirmed.*Check/);
    expect(
      within(screen.getByRole('region', { name: 'Applicant' })).getByText('Level 2 · Identity verified'),
    ).toBeTruthy();
    expect(await screen.findByRole('region', { name: 'Trust Trail' })).toBeTruthy();
    expect(screen.getByRole('link', { name: /Back to Park network applications/ }).getAttribute('href')).toBe(
      '/custody/applications',
    );
    await expectNoAxeViolations(container, SHELL_RULES);
  });

  it('signs nothing until View is pressed, and draws the document inline', async () => {
    serve(DECIDER, detail(1, owned), {
      [`GET ${DOC}`]: {
        docType: 'AUTHORIZATION_EVIDENCE',
        slot: 1,
        label: 'Proof of park authorization 1',
        url: 'https://files.test/auth.pdf',
        expiresAt: null,
        contentType: 'application/pdf',
      },
    });
    renderWithQuery(<ParkReview applicationId={APPLICATION} />);
    const documents = await screen.findByRole('region', { name: 'Documents' });
    expect(callsTo(api.call, DOC)).toHaveLength(0);
    expect(within(documents).getByText('Closed to reviewers')).toBeTruthy();
    fireEvent.click(within(documents).getByRole('button', { name: 'View Proof of park authorization 1' }));
    expect((await within(documents).findByTitle('Proof of park authorization 1')).getAttribute('src')).toBe(
      'https://files.test/auth.pdf',
    );
    expect(callsTo(api.call, DOC)[0]?.[1].params).toEqual({
      id: APPLICATION,
      docType: 'AUTHORIZATION_EVIDENCE',
      slot: 1,
    });
    expect(within(documents).queryByRole('link')).toBeNull();
  });

  it('reads each evidence state without ever deciding', () => {
    const rows = (over: Record<string, unknown>) => evidenceRows(evidence(over));
    expect(
      rows({
        authority: { evidenceSubmitted: true, evidenceCount: 1, confirmed: true, confirmedAt: null },
      }).map((r) => r.state),
    ).toEqual(['pass', 'pass', 'pass', 'pass']);
    expect(rows({})[1]).toMatchObject({ state: 'check' });
    expect(
      rows({
        authority: { evidenceSubmitted: false, evidenceCount: 0, confirmed: false, confirmedAt: null },
      })[1],
    ).toMatchObject({ state: 'gap' });
    expect(
      rows({ hubDetails: { complete: true, duplicateOf: 'H-YAB-001', cityActive: true } })[3],
    ).toMatchObject({ state: 'gap' });
    expect(rows({ hubDetails: { complete: true, duplicateOf: null, cityActive: false } })[2]).toMatchObject({
      state: 'gap',
    });
  });

  it('offers to take an unowned application and sends the take', async () => {
    serve(DECIDER, detail(1), {
      [`POST ${ASSIGN}`]: { applicationId: APPLICATION, status: 'IN_REVIEW', ownerUserId: ME },
    });
    renderWithQuery(<ParkReview applicationId={APPLICATION} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Take this application' }));
    await waitFor(() => expect(callsTo(api.call, ASSIGN)).toHaveLength(1));
    expect(screen.queryByRole('button', { name: 'Record decision' })).toBeNull();
  });

  it('confirms the authorization as its own recorded act, with what was checked', async () => {
    serve(DECIDER, detail(1, owned), {
      [`POST ${CONFIRM}`]: { applicationId: APPLICATION, confirmedAt: '2026-11-11T10:00:00.000Z' },
    });
    renderWithQuery(<ParkReview applicationId={APPLICATION} />);
    const button = await screen.findByRole('button', { name: 'Confirm proof of authorization' });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    fill('What you checked', 'Letter on park letterhead, signed by the chairman');
    fireEvent.click(button);
    await waitFor(() => expect(callsTo(api.call, CONFIRM)).toHaveLength(1));
    expect(callsTo(api.call, CONFIRM)[0]?.[1].body).toEqual({
      reason: 'Letter on park letterhead, signed by the chairman',
    });
  });

  it('will not approve while a check is open, naming it, and sends nothing', async () => {
    serve(DECIDER, detail(1, owned));
    renderWithQuery(<ParkReview applicationId={APPLICATION} />);
    await screen.findByText(ADVISORY.suggestion);
    fireEvent.click(screen.getByRole('radio', { name: /Approve/ }));
    fill('Reason', 'Looks right');
    fill('Policy cited', 'Design §7.8');
    expect(screen.getByText(/the proof of authorization is not confirmed/)).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Record decision' }).disabled).toBe(true);
    expect(callsTo(api.call, APPROVE)).toHaveLength(0);
  });

  it('approves once nothing is open, with the reason and the policy, and says what it does', async () => {
    serve(
      DECIDER,
      detail(1, {
        ...owned,
        unresolved: [],
        evidence: evidence({
          authority: {
            evidenceSubmitted: true,
            evidenceCount: 2,
            confirmed: true,
            confirmedAt: '2026-11-11T10:00:00.000Z',
          },
        }),
      }),
      { [`POST ${APPROVE}`]: { applicationId: APPLICATION, status: 'APPROVED', hubCode: 'H-YAB-001' } },
    );
    renderWithQuery(<ParkReview applicationId={APPLICATION} />);
    await screen.findByText(ADVISORY.suggestion);
    expect(screen.getByLabelText<HTMLTextAreaElement>('Reason').value).toBe('');
    const record = screen.getByRole('button', { name: 'Record decision' });
    expect((record as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('radio', { name: /Approve/ }));
    expect(screen.getByText(/Creates the hub and activates it/)).toBeTruthy();
    fill('Reason', 'Authority confirmed against the chairman’s letter');
    fill('Policy cited', '   ');
    expect((record as HTMLButtonElement).disabled).toBe(true);
    fill('Policy cited', 'Design §7.8, authorization must come from the park');
    fireEvent.click(record);
    await waitFor(() => expect(callsTo(api.call, APPROVE)).toHaveLength(1));
    expect(callsTo(api.call, APPROVE)[0]?.[1].body).toEqual({
      reason: 'Authority confirmed against the chairman’s letter',
      policyCitation: 'Design §7.8, authorization must come from the park',
    });
  });

  it('requests changes only after at least one document or field is named', async () => {
    serve(DECIDER, detail(1, owned), {
      [`POST ${CHANGES}`]: { applicationId: APPLICATION, status: 'CHANGES_REQUESTED' },
    });
    renderWithQuery(<ParkReview applicationId={APPLICATION} />);
    await screen.findByText(ADVISORY.suggestion);
    fireEvent.click(screen.getByRole('radio', { name: /Request changes/ }));
    fill('Reason', 'The letter is not signed');
    fill('Policy cited', 'Design §7.8');
    const record = screen.getByRole('button', { name: 'Record decision' });
    expect((record as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Proof of park authorization' }));
    expect((record as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(record);
    await waitFor(() => expect(callsTo(api.call, CHANGES)).toHaveLength(1));
    expect(callsTo(api.call, CHANGES)[0]?.[1].body).toEqual({
      reason: 'The letter is not signed',
      policyCitation: 'Design §7.8',
      requested: [{ kind: 'DOCUMENT', key: 'AUTHORIZATION_EVIDENCE' }],
    });
  });

  it('lets a read-only role see the advisory but not decide', async () => {
    serve(VIEWER, detail(1));
    renderWithQuery(<ParkReview applicationId={APPLICATION} />);
    expect(await screen.findByText(ADVISORY.suggestion)).toBeTruthy();
    expect(screen.getByText(/can read Park applications but not decide them/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Record decision' })).toBeNull();
  });

  it('shows the recorded decision once decided, with no form', async () => {
    serve(
      DECIDER,
      detail(1, {
        ...owned,
        status: 'REJECTED',
        caseState: 'DECIDED',
        history: [
          {
            fromStatus: 'IN_REVIEW',
            toStatus: 'REJECTED',
            actorType: 'STAFF',
            actorUserId: ME,
            reason: 'Not the park’s chairman',
            policyCitation: 'Design §7.8',
            requested: [],
            createdAt: '2026-11-11T10:00:00.000Z',
          },
        ],
      }),
    );
    renderWithQuery(<ParkReview applicationId={APPLICATION} />);
    expect(await screen.findByRole('region', { name: 'Decision recorded' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Record decision' })).toBeNull();
  });
});
