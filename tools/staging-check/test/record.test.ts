import { describe, expect, it } from 'vitest';

import { renderRecord, renderSummary, type RecordInput } from '../src/record.ts';

const base: RecordInput = {
  feature: 'F-016',
  title: "View a seller's profile and Trust Passport",
  proves: 'A buyer can read a seller’s Trust Passport.',
  target: { id: 'app', app: 'https://staging.komtru.com', api: 'https://staging-api.komtru.com' },
  persona: { id: 'buyer', username: 'stagingcheckbuyer', email: 'staging-check-buyer@komtru.invalid' },
  ranAt: '2026-12-03T10:00:00.000Z',
  pass: true,
  steps: [
    { index: 1, description: 'open the seller’s Trust Passport', ok: true },
    { index: 2, description: 'see “Trust Passport”', ok: true },
  ],
  shots: ['docs/staging-check/F-016/01-I1-trust-passport.png'],
  sideEffects: [],
};

describe('what a passing run found', () => {
  // A check that passes is not a check that found nothing, and a finding left in a code comment is a
  // finding nobody meets again. The record is the thing anybody reads afterwards.
  it('prints the findings even when the run passed', () => {
    const record = renderRecord({
      ...base,
      pass: true,
      findings: ['A history row never names the item.'],
    });
    expect(record).toContain('## What this run found');
    expect(record).toContain('- A history row never names the item.');
  });

  it('leaves the section out when the walk found nothing worth saying', () => {
    expect(renderRecord({ ...base, pass: true })).not.toContain('What this run found');
    expect(renderRecord({ ...base, pass: true, findings: [] })).not.toContain('What this run found');
  });
});

describe('the result record', () => {
  it('leads with the verdict, the deployment and the persona', () => {
    const record = renderRecord(base);
    expect(record).toContain('# F-016 — View a seller');
    expect(record).toContain('**Result:** **PASS**');
    expect(record).toContain('https://staging.komtru.com');
    expect(record).toContain('@stagingcheckbuyer');
  });

  it('says a read-only walk cost staging nothing', () => {
    expect(renderRecord(base)).toContain('none — this walk only reads');
  });

  it('lists the side effects of a walk that has them', () => {
    const record = renderRecord({ ...base, sideEffects: ['Writes: cancels a trade.'] });
    expect(record).toContain('- Writes: cancels a trade.');
  });

  it('names the failing step and asks for the user-visible symptom', () => {
    const record = renderRecord({
      ...base,
      pass: false,
      steps: [
        { index: 1, description: 'open the seller’s Trust Passport', ok: true },
        { index: 2, description: 'see “Trust Passport”', ok: false, detail: 'timed out after 20000ms' },
      ],
    });
    expect(record).toContain('**Result:** **FAIL**');
    expect(record).toContain('2. FAIL — see “Trust Passport”');
    expect(record).toContain('timed out after 20000ms');
    expect(record).toContain('## What a user sees');
  });

  it('records a run that never reached the walk', () => {
    const record = renderRecord({
      ...base,
      pass: false,
      abortedBy: 'Signing in as buyer left the browser on /login.',
      steps: [{ index: 0, description: 'sign in as buyer', ok: false, detail: 'left on /login' }],
      shots: [],
    });
    expect(record).toContain('## Aborted');
    expect(record).toContain('None: the walk failed before its first screenshot.');
  });

  it('carries no secret, only the persona identity it is safe to publish', () => {
    expect(renderRecord(base)).not.toMatch(/password|secret|token/i);
  });

  it('summarises a run in one line', () => {
    expect(renderSummary(base)).toBe('F-016 PASS — 2/2 steps on https://staging.komtru.com');
  });
});

describe('what the record says about money', () => {
  // The one fact about a funding run that cannot be reconstructed afterwards: the key is issued per
  // attempt, so if the record does not say which mode it was in, nothing ever will.
  it('states the mode when the deployment issued a checkout', () => {
    const record = renderRecord({ ...base, funding: { seen: true, mode: 'test' } });
    expect(record).toContain('## Money');
    expect(record).toContain('**test**-mode key');
  });

  it('quotes the platform’s refusal rather than claiming nobody asked', () => {
    const record = renderRecord({
      ...base,
      pass: false,
      funding: { seen: false, mode: 'unknown', declined: '403 — The seller is not identity-verified yet' },
    });
    expect(record).toContain('refused to issue one');
    expect(record).toContain('> 403 — The seller is not identity-verified yet');
    expect(record).not.toContain('never asked');
  });

  it('says plainly when no checkout was ever asked for', () => {
    const record = renderRecord({ ...base, funding: { seen: false, mode: 'unknown' } });
    expect(record).toContain('never asked for a checkout');
  });

  it('carries the harness’s own refusal of a key, which is a different emergency', () => {
    const record = renderRecord({
      ...base,
      pass: false,
      funding: { seen: true, mode: 'unknown', refusal: 'the deployment answered with a LIVE Paystack key' },
    });
    expect(record).toContain('**Refused:** the deployment answered with a LIVE Paystack key');
  });

  it('leaves the section out of a run that had nothing to do with money', () => {
    expect(renderRecord(base)).not.toContain('## Money');
  });
});
