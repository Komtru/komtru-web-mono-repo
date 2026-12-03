// T-130: what the Park hub application screens decide. Which screen a person sees, which step holds a field, what a
// step saves, and what the Account row says.
import type { ParkApplication } from '@komtru/api-client';
import { describe, expect, it } from 'vitest';
import {
  STEP_HREF,
  accountRowFor,
  authorizationComplete,
  changeLabel,
  identityComplete,
  nextStep,
  phaseOf,
  registerComplete,
  stepBody,
  stepForChange,
  valuesFrom,
} from '../src/park/rules';
import { completeApplication, completeForm, parkApplication } from './support/park';

const app = (over: Record<string, unknown> = {}) => parkApplication(over) as unknown as ParkApplication;
const full = (over: Record<string, unknown> = {}) => completeApplication(over) as unknown as ParkApplication;

describe('phaseOf', () => {
  it('reads the application the way the screens group it', () => {
    expect(phaseOf(null)).toBe('NOT_STARTED');
    expect(phaseOf(app({ status: 'DRAFT' }))).toBe('DRAFTING');
    expect(phaseOf(app({ status: 'SUBMITTED' }))).toBe('IN_REVIEW');
    expect(phaseOf(app({ status: 'IN_REVIEW' }))).toBe('IN_REVIEW');
    expect(phaseOf(app({ status: 'CHANGES_REQUESTED' }))).toBe('CHANGES_REQUESTED');
    expect(phaseOf(app({ status: 'APPROVED' }))).toBe('APPROVED');
    expect(phaseOf(app({ status: 'REJECTED' }))).toBe('REJECTED');
  });
});

describe('the Account row', () => {
  it('says where each state opens, and only an approved agent leaves for the Park Agent app', () => {
    const park = 'https://park.komtru.com';
    expect(accountRowFor(null, park)).toEqual({
      href: '/hub/register',
      status: 'Not yet set up',
      external: false,
    });
    expect(accountRowFor(app(), park).status).toBe('Application started');
    expect(accountRowFor(app({ status: 'IN_REVIEW' }), park)).toEqual({
      href: '/hub/application',
      status: 'Application in review',
      external: false,
    });
    expect(accountRowFor(app({ status: 'CHANGES_REQUESTED' }), park).href).toBe('/hub/application/changes');
    expect(accountRowFor(app({ status: 'APPROVED' }), park)).toEqual({
      href: park,
      status: 'Active',
      external: true,
    });
  });
});

describe('completeness', () => {
  it('needs every PH1 field and a phone the backend accepts', () => {
    expect(registerComplete(valuesFrom(null))).toBe(false);
    expect(registerComplete(valuesFrom(full()))).toBe(true);
    expect(registerComplete({ ...valuesFrom(full()), contactPhone: 'call me' })).toBe(false);
  });

  it('needs a name and an ID for PH2, and at least one piece of evidence for PH3', () => {
    expect(identityComplete(valuesFrom(full()), full())).toBe(true);
    expect(identityComplete(valuesFrom(full()), app({ form: completeForm }))).toBe(false);
    expect(authorizationComplete(app())).toBe(false);
    expect(authorizationComplete(full())).toBe(true);
  });

  it('sends a person to the first step that is still open', () => {
    expect(nextStep(null)).toBe('register');
    expect(nextStep(app({ form: completeForm }))).toBe('identity');
    expect(nextStep(app({ form: completeForm, documents: full().documents.slice(0, 1) }))).toBe(
      'authorization',
    );
    expect(nextStep(full())).toBe('payout');
    expect(STEP_HREF.review).toBe('/hub/register/review');
  });
});

describe('what a step saves', () => {
  it('sends only the fields the step owns, trimmed, and never a bank or fee field', () => {
    const values = { ...valuesFrom(full()), branchName: '  Jibowu  ' };
    expect(stepBody('register', values)).toEqual({
      operatorName: 'God is Good Motors',
      branchName: 'Jibowu',
      addressLine: 'Jibowu Bus Terminal',
      stateId: completeForm.stateId,
      cityId: completeForm.cityId,
      contactPhone: '+2348012345678',
    });
    expect(stepBody('identity', values)).toEqual({ applicantFullName: 'Ada Obi' });
    expect(JSON.stringify(stepBody('register', values))).not.toMatch(/bank|account|payout|fee/i);
  });
});

describe('requested changes', () => {
  it('names a change in the person’s words and sends it to the step that holds it', () => {
    expect(changeLabel({ kind: 'DOCUMENT', key: 'AUTHORIZATION_EVIDENCE' })).toBe(
      'Park authorization letter or evidence',
    );
    expect(changeLabel({ kind: 'FIELD', key: 'addressLine' })).toBe('Full address');
    expect(changeLabel({ kind: 'FIELD', key: 'something-new' })).toBe('something-new');
    expect(stepForChange({ kind: 'DOCUMENT', key: 'IDENTITY_DOCUMENT' })).toBe('identity');
    expect(stepForChange({ kind: 'DOCUMENT', key: 'AUTHORIZATION_EVIDENCE' })).toBe('authorization');
    expect(stepForChange({ kind: 'FIELD', key: 'applicantFullName' })).toBe('identity');
    expect(stepForChange({ kind: 'FIELD', key: 'cityId' })).toBe('register');
  });
});
