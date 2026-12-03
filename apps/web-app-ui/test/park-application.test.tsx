// @vitest-environment jsdom
// T-130 (PH1 to PH6, PA7, PA8): the Park hub application, from the first step to the status after it is sent.
import type * as ApiClient from '@komtru/api-client';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ParkAgentRow } from '../src/park/AccountRow';
import { ParkAuthorization } from '../src/park/Authorization';
import { ParkChanges } from '../src/park/Changes';
import { ParkIdentity } from '../src/park/Identity';
import { ParkRegister } from '../src/park/Register';
import { ParkReview } from '../src/park/Review';
import { ParkStatus } from '../src/park/Status';
import { ParkSubmitted } from '../src/park/Submitted';
import { ParkTerms } from '../src/park/Terms';
import { expectNoAxeViolations } from './axe';
import { SHELL_RULES, answerWith, callsTo, id, page, renderWithApi, type CallFn } from './support/trade';
import {
  FILE,
  IKEJA_ID,
  LAGOS_ID,
  PARK_APP_ID,
  completeApplication,
  completeForm,
  identityDoc,
  inReview,
  parkApplication,
} from './support/park';

const api = vi.hoisted(() => ({ call: vi.fn<CallFn>(), upload: vi.fn() }));
const nav = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock('@komtru/api-client', async (original) => ({
  ...(await original<typeof ApiClient>()),
  uploadFile: api.upload,
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: nav.push, replace: nav.push }) }));

const PARK_URL = 'https://park.komtru.com';
const geo = {
  'GET /geo/states': page([{ id: LAGOS_ID, code: 'LA', name: 'Lagos' }]),
  'GET /geo/states/:stateId/cities': page([{ id: IKEJA_ID, stateId: LAGOS_ID, name: 'Ikeja', active: true }]),
};
const ME = 'GET /park/applications/me';
const SAVE = 'PUT /park/applications/me';

const attach = (region: string) => {
  const input = screen
    .getByRole('region', { name: region })
    .querySelector('input[type="file"]') as HTMLInputElement;
  fireEvent.change(input, { target: { files: [new File(['x'], 'doc.pdf', { type: 'application/pdf' })] } });
};

beforeEach(() => {
  api.call.mockReset();
  api.upload.mockReset();
  nav.push.mockReset();
});
afterEach(cleanup);

describe('Register a Park Hub (PH1)', () => {
  it('draws the reference fields and the step count, with no bank or fee field', async () => {
    answerWith(api.call, { ...geo, [ME]: null });
    const { container } = renderWithApi(api.call, <ParkRegister parkUrl={PARK_URL} />);
    expect(await screen.findByLabelText('Motor park')).toBeDefined();
    for (const label of ['Terminal / branch name', 'Full address', 'State', 'City', 'Your phone number']) {
      expect(screen.getByLabelText(label)).toBeDefined();
    }
    expect(screen.getByText('1 / 5')).toBeDefined();
    expect(screen.queryByLabelText(/bank|account number/i)).toBeNull();
    await expectNoAxeViolations(container, SHELL_RULES);
  });

  it('keeps Continue disabled until every field is complete, then saves the step and moves on', async () => {
    answerWith(api.call, { ...geo, [ME]: null, [SAVE]: parkApplication({ form: completeForm }) });
    renderWithApi(api.call, <ParkRegister parkUrl={PARK_URL} />);
    const cont = await screen.findByRole<HTMLButtonElement>('button', { name: 'Continue to verification' });
    expect(cont.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Motor park'), { target: { value: 'God is Good Motors' } });
    fireEvent.change(screen.getByLabelText('Terminal / branch name'), {
      target: { value: ' Jibowu Park Hub ' },
    });
    fireEvent.change(screen.getByLabelText('Full address'), { target: { value: 'Jibowu Bus Terminal' } });
    fireEvent.change(screen.getByLabelText('Your phone number'), { target: { value: 'nope' } });
    fireEvent.change(await screen.findByLabelText('State'), { target: { value: LAGOS_ID } });
    await screen.findByRole('option', { name: 'Ikeja' });
    fireEvent.change(screen.getByLabelText('City'), { target: { value: IKEJA_ID } });
    expect(cont.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Your phone number'), { target: { value: '+2348012345678' } });
    expect(cont.disabled).toBe(false);
    fireEvent.click(cont);
    await waitFor(() => expect(nav.push).toHaveBeenCalledWith('/hub/register/identity'));
    expect(callsTo(api.call, 'PUT', '/park/applications/me')[0]?.body).toEqual({
      operatorName: 'God is Good Motors',
      branchName: 'Jibowu Park Hub',
      addressLine: 'Jibowu Bus Terminal',
      stateId: LAGOS_ID,
      cityId: IKEJA_ID,
      contactPhone: '+2348012345678',
    });
  });

  it('shows what a person already entered when they come back', async () => {
    answerWith(api.call, { ...geo, [ME]: parkApplication({ form: completeForm }) });
    renderWithApi(api.call, <ParkRegister parkUrl={PARK_URL} />);
    expect((await screen.findByLabelText<HTMLInputElement>('Terminal / branch name')).value).toBe(
      'Jibowu Park Hub',
    );
  });

  it('sends an applicant already with TrustOps to the status, and an approved agent to the Park Agent app', async () => {
    answerWith(api.call, { ...geo, [ME]: inReview });
    const first = renderWithApi(api.call, <ParkRegister parkUrl={PARK_URL} />);
    expect((await screen.findByRole('link', { name: 'See your application' })).getAttribute('href')).toBe(
      '/hub/application',
    );
    first.unmount();
    answerWith(api.call, { ...geo, [ME]: completeApplication({ status: 'APPROVED' }) });
    renderWithApi(api.call, <ParkRegister parkUrl={PARK_URL} />);
    expect((await screen.findByRole('link', { name: 'Open the Park Agent app' })).getAttribute('href')).toBe(
      PARK_URL,
    );
  });

  it('asks for a city that is not listed through the city request, never as free text', async () => {
    answerWith(api.call, {
      ...geo,
      [ME]: null,
      'POST /geo/city-requests': {
        id: id(900),
        stateId: LAGOS_ID,
        cityName: 'Epe',
        status: 'PENDING',
        resolvedCityId: null,
        decisionReason: null,
        createdAt: '2026-12-03T10:00:00.000Z',
        decidedAt: null,
      },
    });
    renderWithApi(api.call, <ParkRegister parkUrl={PARK_URL} />);
    await screen.findByLabelText('Motor park');
    expect(screen.queryByRole('button', { name: 'My city isn’t listed' })).toBeNull();
    fireEvent.change(screen.getByLabelText('State'), { target: { value: LAGOS_ID } });
    fireEvent.click(await screen.findByRole('button', { name: 'My city isn’t listed' }));
    fireEvent.change(screen.getByLabelText('City name'), { target: { value: 'Epe' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ask us to add it' }));
    expect(await screen.findByText(/We’ve passed Epe to the team/)).toBeDefined();
    expect(callsTo(api.call, 'POST', '/geo/city-requests')[0]?.body).toEqual({
      stateId: LAGOS_ID,
      cityName: 'Epe',
    });
    // The city is still chosen from the list: Continue stays locked.
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Continue to verification' }).disabled).toBe(
      true,
    );
  });

  it('shows the form for a changes-requested application, saves the fix and returns to PA8', async () => {
    const asked = completeApplication({
      status: 'CHANGES_REQUESTED',
      canEdit: true,
      changesRequested: [{ kind: 'FIELD', key: 'addressLine' }],
    });
    answerWith(api.call, { ...geo, [ME]: asked, [SAVE]: asked });
    renderWithApi(api.call, <ParkRegister parkUrl={PARK_URL} />);
    const address = await screen.findByLabelText<HTMLInputElement>('Full address');
    expect(address.value).toBe('Jibowu Bus Terminal');
    fireEvent.change(address, { target: { value: '12 Jibowu Road' } });
    await screen.findByRole('option', { name: 'Ikeja' });
    fireEvent.click(await screen.findByRole('button', { name: 'Continue to verification' }));
    await waitFor(() => expect(nav.push).toHaveBeenCalledWith('/hub/application/changes'));
    expect(callsTo(api.call, 'PUT', '/park/applications/me')[0]?.body).toMatchObject({
      addressLine: '12 Jibowu Road',
    });
  });

  it('draws no form when the platform says the application cannot be edited', async () => {
    answerWith(api.call, { ...geo, [ME]: completeApplication({ status: 'REJECTED', canEdit: false }) });
    renderWithApi(api.call, <ParkRegister parkUrl={PARK_URL} />);
    expect(await screen.findByRole('link', { name: 'See your application' })).toBeDefined();
    expect(screen.queryByLabelText('Full address')).toBeNull();
  });

  it('says so when the application cannot be read, and tries again', async () => {
    answerWith(api.call, { ...geo, [ME]: new Error('down') });
    renderWithApi(api.call, <ParkRegister parkUrl={PARK_URL} />);
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeDefined();
  });
});

describe('Verify your identity (PH2)', () => {
  it('keeps Continue disabled until a name and an ID are there; uploading saves the document at once', async () => {
    api.upload.mockResolvedValueOnce(FILE.identity);
    answerWith(api.call, {
      [ME]: parkApplication({ form: completeForm, documents: [] }),
      [SAVE]: parkApplication({ form: completeForm, documents: [identityDoc] }),
    });
    const { container } = renderWithApi(api.call, <ParkIdentity />);
    const cont = await screen.findByRole<HTMLButtonElement>('button', { name: 'Continue to authorization' });
    expect(screen.getByText('2 / 5')).toBeDefined();
    expect(cont.disabled).toBe(true);
    attach('Government-issued ID');
    await waitFor(() => expect(cont.disabled).toBe(false));
    expect(api.upload.mock.calls[0]?.[2]).toEqual({ category: 'KYC_DOCUMENT', visibility: 'PRIVATE_OWNER' });
    expect(callsTo(api.call, 'PUT', '/park/applications/me')[0]?.body).toEqual({
      documents: [{ docType: 'IDENTITY_DOCUMENT', slot: 1, fileId: FILE.identity }],
    });
    fireEvent.click(cont);
    await waitFor(() => expect(nav.push).toHaveBeenCalledWith('/hub/register/authorization'));
    await expectNoAxeViolations(container, SHELL_RULES);
  });

  it('says so when an upload fails and does not save anything', async () => {
    api.upload.mockRejectedValueOnce(new Error('network'));
    answerWith(api.call, { [ME]: parkApplication({ form: completeForm }) });
    renderWithApi(api.call, <ParkIdentity />);
    await screen.findByLabelText('Full name');
    attach('Government-issued ID');
    expect(await screen.findByText(/didn’t upload/)).toBeDefined();
    expect(callsTo(api.call, 'PUT', '/park/applications/me')).toHaveLength(0);
  });
});

describe('Proof of park authorization (PH3)', () => {
  it('draws three evidence slots, locks Continue until one is held, and saves into the slot tapped', async () => {
    api.upload.mockResolvedValueOnce(FILE.evidence1);
    answerWith(api.call, {
      [ME]: parkApplication({ form: completeForm, documents: [identityDoc] }),
      [SAVE]: completeApplication(),
    });
    const { container } = renderWithApi(api.call, <ParkAuthorization />);
    const cont = await screen.findByRole<HTMLButtonElement>('button', { name: 'Continue to hub terms' });
    expect(screen.getByText('Submit stays locked')).toBeDefined();
    for (const slot of [1, 2, 3])
      expect(screen.getByRole('region', { name: `Evidence ${String(slot)}` })).toBeDefined();
    expect(cont.disabled).toBe(true);
    attach('Evidence 1');
    await waitFor(() => expect(cont.disabled).toBe(false));
    expect(callsTo(api.call, 'PUT', '/park/applications/me')[0]?.body).toEqual({
      documents: [{ docType: 'AUTHORIZATION_EVIDENCE', slot: 1, fileId: FILE.evidence1 }],
    });
    expect(screen.getByText(/1 of 3 added/)).toBeDefined();
    fireEvent.click(cont);
    expect(nav.push).toHaveBeenCalledWith('/hub/register/payout');
    await expectNoAxeViolations(container, SHELL_RULES);
  });
});

describe('Hub terms (PH4)', () => {
  it('is an acknowledgement only: no bank field and no fee amount, and nothing is saved', async () => {
    answerWith(api.call, { [ME]: completeApplication() });
    const { container } = renderWithApi(api.call, <ParkTerms />);
    const cont = await screen.findByRole<HTMLButtonElement>('button', { name: 'Continue to review' });
    expect(screen.getByText('4 / 5')).toBeDefined();
    expect(screen.queryByLabelText(/bank|account number/i)).toBeNull();
    expect(document.body.textContent).not.toMatch(/₦|NGN/);
    expect(cont.disabled).toBe(true);
    fireEvent.click(screen.getByRole('checkbox'));
    expect(cont.disabled).toBe(false);
    fireEvent.click(cont);
    expect(nav.push).toHaveBeenCalledWith('/hub/register/review');
    expect(callsTo(api.call, 'PUT', '/park/applications/me')).toHaveLength(0);
    await expectNoAxeViolations(container, SHELL_RULES);
  });
});

describe('Review and submit (PH5)', () => {
  it('lists the hub, the agent and the evidence, and submits for review', async () => {
    answerWith(api.call, {
      [ME]: completeApplication(),
      'POST /park/applications/:id/submit': inReview,
    });
    const { container } = renderWithApi(api.call, <ParkReview />);
    expect(await screen.findByText('Jibowu Park Hub')).toBeDefined();
    expect(screen.getByText('God is Good Motors')).toBeDefined();
    expect(screen.getByText('Jibowu Bus Terminal, Ikeja')).toBeDefined();
    expect(screen.getByText('Submitted, pending check')).toBeDefined();
    expect(screen.getByText('1 of 3 files')).toBeDefined();
    expect(screen.getByText('5 / 5')).toBeDefined();
    await expectNoAxeViolations(container, SHELL_RULES);
    fireEvent.click(screen.getByRole('button', { name: 'Submit for review' }));
    await waitFor(() => expect(nav.push).toHaveBeenCalledWith('/hub/register/submitted'));
    expect(callsTo(api.call, 'POST', '/park/applications/:id/submit')[0]?.params).toEqual({
      id: PARK_APP_ID,
    });
  });

  it('offers no submit while a step is open and points to it', async () => {
    answerWith(api.call, { [ME]: parkApplication({ form: completeForm, documents: [identityDoc] }) });
    renderWithApi(api.call, <ParkReview />);
    const link = await screen.findByRole('link', { name: 'Finish the missing step' });
    expect(link.getAttribute('href')).toBe('/hub/register/authorization');
    expect(screen.queryByRole('button', { name: 'Submit for review' })).toBeNull();
  });
});

describe('Submitted (PH6) and Application status (PA7)', () => {
  it('PH6 says the application is with TrustOps and points to the status', async () => {
    answerWith(api.call, { [ME]: inReview });
    const { container } = renderWithApi(api.call, <ParkSubmitted />);
    expect(await screen.findByRole('heading', { name: 'Application submitted' })).toBeDefined();
    expect(screen.getByText('Hub Dashboard is locked until approved')).toBeDefined();
    expect(screen.getByRole('link', { name: 'See application status' }).getAttribute('href')).toBe(
      '/hub/application',
    );
    await expectNoAxeViolations(container, SHELL_RULES);
  });

  it('PH6 draws nothing about review for an application that was never sent', async () => {
    answerWith(api.call, { [ME]: completeApplication() });
    renderWithApi(api.call, <ParkSubmitted />);
    expect(await screen.findByText('Nothing has been submitted')).toBeDefined();
  });

  it('PA7 draws the in-review state with the received time and what unlocks next', async () => {
    answerWith(api.call, { [ME]: inReview });
    const { container } = renderWithApi(api.call, <ParkStatus parkUrl={PARK_URL} />);
    expect(await screen.findByText('Jibowu Park Hub')).toBeDefined();
    expect(screen.getByText('In review')).toBeDefined();
    expect(screen.getByText('Application received')).toBeDefined();
    expect(screen.getByText('Unlocks automatically after approval')).toBeDefined();
    expect(screen.getByText('Keep operating elsewhere')).toBeDefined();
    await expectNoAxeViolations(container, SHELL_RULES);
  });

  it('PA7 shows the hub code and the way in once approved, and the reviewer’s words on a rejection', async () => {
    answerWith(api.call, {
      [ME]: completeApplication({
        status: 'APPROVED',
        submittedAt: '2026-12-02T08:14:00.000Z',
        hub: { id: id(700), code: 'H-IKE-001' },
      }),
    });
    const first = renderWithApi(api.call, <ParkStatus parkUrl={PARK_URL} />);
    expect(await screen.findByText('H-IKE-001')).toBeDefined();
    expect(screen.getByRole('link', { name: 'Open the Park Agent app' }).getAttribute('href')).toBe(PARK_URL);
    first.unmount();
    answerWith(api.call, {
      [ME]: completeApplication({
        status: 'REJECTED',
        submittedAt: '2026-12-02T08:14:00.000Z',
        lastDecision: {
          outcome: 'REJECTED',
          reason: 'We could not match the park.',
          decidedAt: '2026-12-03T08:00:00.000Z',
        },
      }),
    });
    renderWithApi(api.call, <ParkStatus parkUrl={PARK_URL} />);
    expect(await screen.findByText('We could not match the park.')).toBeDefined();
  });

  it('PA7 invites a person with no application to register', async () => {
    answerWith(api.call, { [ME]: null });
    renderWithApi(api.call, <ParkStatus parkUrl={PARK_URL} />);
    expect((await screen.findByRole('link', { name: 'Register a Park Hub' })).getAttribute('href')).toBe(
      '/hub/register',
    );
  });
});

describe('Steps PH2 to PH5 follow canEdit', () => {
  const locked = inReview;
  it.each([
    ['PH2', <ParkIdentity key="a" />, 'Full name'],
    ['PH3', <ParkAuthorization key="b" />, 'Park authorization evidence'],
  ])('%s draws no editable form for an application in review', async (_name, node, field) => {
    answerWith(api.call, { ...geo, [ME]: locked });
    renderWithApi(api.call, node);
    expect(await screen.findByRole('link', { name: 'See your application' })).toBeDefined();
    expect(screen.queryByLabelText(field)).toBeNull();
    expect(screen.queryByRole('region')).toBeNull();
  });

  it.each([
    ['PH4', <ParkTerms key="c" />],
    ['PH5', <ParkReview key="d" />],
  ])('%s sends a changes-requested or in-review application back to its status', async (_name, node) => {
    answerWith(api.call, {
      ...geo,
      [ME]: completeApplication({ status: 'CHANGES_REQUESTED', canEdit: true }),
    });
    renderWithApi(api.call, node);
    expect((await screen.findByRole('link', { name: 'See your application' })).getAttribute('href')).toBe(
      '/hub/application/changes',
    );
  });

  it('PH2 still edits a changes-requested application and returns to PA8', async () => {
    const asked = completeApplication({
      status: 'CHANGES_REQUESTED',
      canEdit: true,
      changesRequested: [{ kind: 'FIELD', key: 'applicantFullName' }],
    });
    answerWith(api.call, { [ME]: asked, [SAVE]: asked });
    renderWithApi(api.call, <ParkIdentity />);
    fireEvent.change(await screen.findByLabelText('Full name'), { target: { value: 'Ada N. Obi' } });
    fireEvent.click(screen.getByRole('button', { name: 'Continue to authorization' }));
    await waitFor(() => expect(nav.push).toHaveBeenCalledWith('/hub/application/changes'));
  });
});

describe('Changes requested (PA8)', () => {
  const asked = completeApplication({
    status: 'CHANGES_REQUESTED',
    canEdit: true,
    submissionCount: 1,
    submittedAt: '2026-12-02T08:14:00.000Z',
    changesRequested: [
      {
        kind: 'DOCUMENT',
        key: 'AUTHORIZATION_EVIDENCE',
        note: 'A counter photo alone cannot show authority.',
      },
      { kind: 'FIELD', key: 'addressLine' },
    ],
    lastDecision: {
      outcome: 'CHANGES_REQUESTED',
      reason: 'Please upload the letter or staff ID issued for the terminal.',
      decidedAt: '2026-12-03T08:00:00.000Z',
    },
  });

  it('says the application is not rejected, lists what was asked and the note, and links a field fix to PH1 (which edits it, see PH1)', async () => {
    answerWith(api.call, { [ME]: asked });
    const { container } = renderWithApi(api.call, <ParkChanges />);
    expect(await screen.findByText('TrustOps needs one more thing')).toBeDefined();
    expect(screen.getByText(/Your application is not rejected/)).toBeDefined();
    expect(screen.getByText('Park authorization letter or evidence')).toBeDefined();
    expect(screen.getByText('A counter photo alone cannot show authority.')).toBeDefined();
    expect(screen.getByText(/Please upload the letter or staff ID/)).toBeDefined();
    expect(screen.getByRole('link', { name: /Fix full address/i }).getAttribute('href')).toBe(
      '/hub/register',
    );
    await expectNoAxeViolations(container, SHELL_RULES);
  });

  it('locks resubmit until the requested document is added, then sends it back into review', async () => {
    api.upload.mockResolvedValueOnce(FILE.replacement);
    answerWith(api.call, {
      [ME]: asked,
      [SAVE]: asked,
      'POST /park/applications/:id/resubmit': inReview,
    });
    renderWithApi(api.call, <ParkChanges />);
    const resubmit = await screen.findByRole<HTMLButtonElement>('button', {
      name: 'Resubmit for TrustOps review',
    });
    expect(resubmit.disabled).toBe(true);
    attach('Add Park authorization letter or evidence');
    await waitFor(() => expect(resubmit.disabled).toBe(false));
    expect(callsTo(api.call, 'PUT', '/park/applications/me')[0]?.body).toEqual({
      documents: [{ docType: 'AUTHORIZATION_EVIDENCE', slot: 2, fileId: FILE.replacement }],
    });
    fireEvent.click(resubmit);
    await waitFor(() =>
      expect(callsTo(api.call, 'POST', '/park/applications/:id/resubmit')[0]?.params).toEqual({
        id: PARK_APP_ID,
      }),
    );
  });

  it('is empty when nothing was requested', async () => {
    answerWith(api.call, { [ME]: inReview });
    renderWithApi(api.call, <ParkChanges />);
    expect(await screen.findByText('Nothing is needed from you')).toBeDefined();
  });
});

describe('The Account row', () => {
  const row = () => (
    <ParkAgentRow
      label="Park Agent"
      serverHref="/hub/register"
      serverStatus="Not yet set up"
      parkUrl={PARK_URL}
    />
  );

  it('reads its state from the application', async () => {
    answerWith(api.call, { [ME]: inReview });
    renderWithApi(api.call, row());
    expect(await screen.findByText('Application in review')).toBeDefined();
    expect(screen.getByRole('link').getAttribute('href')).toBe('/hub/application');
  });

  it('keeps the server’s row when the application cannot be read', async () => {
    answerWith(api.call, { [ME]: new Error('down') });
    renderWithApi(api.call, row());
    await waitFor(() => expect(api.call).toHaveBeenCalled());
    expect(screen.getByText('Not yet set up')).toBeDefined();
    expect(screen.getByRole('link').getAttribute('href')).toBe('/hub/register');
  });

  it('opens the Park Agent app for an approved agent', async () => {
    answerWith(api.call, { [ME]: completeApplication({ status: 'APPROVED' }) });
    renderWithApi(api.call, row());
    expect(await screen.findByText('Active')).toBeDefined();
    expect(screen.getByRole('link').getAttribute('href')).toBe(PARK_URL);
  });
});
