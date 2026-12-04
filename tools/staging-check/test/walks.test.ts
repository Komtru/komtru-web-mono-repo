import { existsSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import {
  assertSafeRecipient,
  PERSONAS,
  UnsafeRecipient,
  passwordFor,
  personaFor,
  referenceOf,
} from '../src/personas.ts';
import { TARGET_IDS } from '../src/targets.ts';
import { UnsafeFixture, describeStep, fixturePath, looksAddressable, type Step } from '../src/walk.ts';
import { NoSuchWalk, WALKS, walkFor } from '../src/walks.ts';

const walks = Object.values(WALKS);

describe('the walk registry', () => {
  it('keys every walk by its own feature id', () => {
    for (const [key, walk] of Object.entries(WALKS)) expect(walk.feature).toBe(key);
  });

  it('names a known target and a known persona', () => {
    for (const walk of walks) {
      expect(TARGET_IDS).toContain(walk.target);
      if (walk.persona !== null) {
        expect(PERSONAS.map((persona) => persona.id)).toContain(walk.persona);
      }
    }
  });

  it('says what a pass means and what the walk costs staging', () => {
    for (const walk of walks) {
      expect(walk.proves.length).toBeGreaterThan(40);
      expect(Array.isArray(walk.sideEffects)).toBe(true);
    }
  });

  it('gives every stub a reason it is a stub, and no steps', () => {
    for (const walk of walks.filter((candidate) => candidate.status === 'stub')) {
      expect(walk.steps).toHaveLength(0);
      expect(walk.blockedBy).toBeTruthy();
    }
  });

  it('refuses to run a stub rather than passing it', () => {
    const stub = walks.find((candidate) => candidate.status === 'stub');
    expect(stub, 'this test needs at least one stub to be meaningful').toBeDefined();
    expect(() => walkFor((stub as NonNullable<typeof stub>).feature)).toThrow(NoSuchWalk);
    expect(() => walkFor((stub as NonNullable<typeof stub>).feature)).toThrow(/stub/);
  });

  it('names the defined walks when asked for one that does not exist', () => {
    expect(() => walkFor('F-999')).toThrow(/No walk for F-999/);
  });

  it('returns F-016, which is implemented, and takes a lower-case id too', () => {
    expect(walkFor('f-016').feature).toBe('F-016');
    expect(walkFor('F-016').steps.length).toBeGreaterThan(5);
  });

  it('never pays without the guard having something to guard', () => {
    // A `pay` step is the one step that can cost money, and it is only ever reachable through the
    // app's own funding screen — never straight after a `go`. The registry is where that is worth
    // stating, because the walk that gets it wrong will look perfectly reasonable in review.
    for (const walk of walks) {
      const paying = walk.steps.findIndex((step) => 'pay' in step);
      if (paying === -1) continue;
      expect(
        walk.sideEffects.some((effect) => /^Money:/.test(effect)),
        walk.feature,
      ).toBe(true);
      expect(paying, walk.feature).toBeGreaterThan(0);
    }
  });

  it('asserts, and does not merely click, in every implemented walk', () => {
    for (const walk of walks.filter((candidate) => candidate.status === 'implemented')) {
      const assertions = walk.steps.filter(
        (step) => 'expectText' in step || 'expectNoText' in step || 'expectUrl' in step,
      );
      expect(assertions.length).toBeGreaterThan(0);
      expect(walk.steps.some((step) => 'shot' in step)).toBe(true);
    }
  });
});

describe('what a walk may upload', () => {
  // A deployed app will happily take whatever file it is handed. The only thing standing between a
  // typo in a walk and a real document leaving this machine is that a walk may name a FILE and never
  // a path, so that is tested rather than trusted.
  it('refuses anything that is not a plain file name in the fixtures directory', () => {
    expect(() => fixturePath('../../../docs/specs/backend-apis.env')).toThrow(UnsafeFixture);
    expect(() => fixturePath('/Users/someone/passport.png')).toThrow(/only name a file in/);
    expect(() => fixturePath('nested/thing.png')).toThrow(UnsafeFixture);
    expect(() => fixturePath('')).toThrow(UnsafeFixture);
  });

  it('resolves a fixture that is really there, because a missing one fails mid-run', () => {
    const resolved = fixturePath('staging-check-document.png');
    expect(resolved.endsWith('/fixtures/staging-check-document.png')).toBe(true);
    expect(existsSync(resolved)).toBe(true);
  });

  it('only ever uploads a fixture that exists', () => {
    for (const walk of walks) {
      for (const step of walk.steps) {
        if ('upload' in step) expect(existsSync(fixturePath(step.file)), step.file).toBe(true);
      }
    }
  });
});

describe('persona safety', () => {
  it('accepts a registered address and a registered number', () => {
    expect(assertSafeRecipient('staging-check-buyer@komtru.invalid')).toBe(
      'staging-check-buyer@komtru.invalid',
    );
    expect(assertSafeRecipient('+442079460101')).toBe('+442079460101');
  });

  it('refuses any address outside the registry, however plausible', () => {
    expect(() => assertSafeRecipient('owner@komtru.com')).toThrow(UnsafeRecipient);
    expect(() => assertSafeRecipient('someone-else@komtru.invalid')).toThrow(/not a persona/);
    expect(() => assertSafeRecipient('+2348012345678')).toThrow(UnsafeRecipient);
  });

  it('puts every persona on a domain and a number range that cannot reach a person', () => {
    for (const persona of PERSONAS) {
      expect(persona.email.endsWith('@komtru.invalid')).toBe(true);
      expect(persona.phone.startsWith('+442079460')).toBe(true);
    }
  });

  it('refuses a persona that has never been provisioned, rather than failing at the login form', () => {
    // `merchant` is the one left: it has no walk, so nothing has had a reason to create it.
    expect(() => personaFor('merchant')).toThrow(/never been provisioned/);
  });

  it('asks for an authenticator only where the app demands one', () => {
    // The console refuses a session a password alone produced; the other two apps ask for a second
    // factor only from an account that already has one, so enrolling there buys nothing.
    for (const persona of PERSONAS) {
      expect(persona.authenticator ?? false, persona.id).toBe(persona.app === 'ops');
    }
  });

  it('grants a console persona the narrow roles its walks need, and nothing wider', () => {
    const staff = PERSONAS.find((persona) => persona.id === 'trustops');
    expect(staff?.staffRoles).toEqual(['DISPUTE_REVIEWER', 'FRAUD_ANALYST']);
    expect(staff?.staffRoles).not.toContain('SUPER_ADMIN');
  });

  it('never attaches the logistics persona to the default company', () => {
    const courier = PERSONAS.find((persona) => persona.id === 'logistics');
    expect(courier?.logisticsCompany?.name).toBeTruthy();
    expect(courier?.logisticsCompany?.name).not.toMatch(/komtru park/i);
  });

  it('carries the account reference a walk has to type into the console, for every provisioned persona', () => {
    // Not cosmetic: F-052 names the buyer to staff by this string, and no consumer screen shows it, so a
    // registry row without one means that walk cannot run at all.
    for (const persona of PERSONAS.filter((candidate) => candidate.provisioned)) {
      expect(persona.reference, persona.id).toMatch(/^KMT-U-[A-Z0-9]+$/);
    }
    expect(referenceOf('buyer')).toBe(personaFor('buyer').reference);
  });

  it('says what to do about a persona whose reference nobody has copied over yet', () => {
    expect(() => referenceOf('merchant')).toThrow(/never been provisioned/);
  });

  it('reads the password from the environment and holds none itself', () => {
    const persona = personaFor('buyer');
    expect(() => passwordFor(persona, {})).toThrow(/KOMTRU_STAGING_CHECK_PASSWORD is not set/);
    expect(passwordFor(persona, { KOMTRU_STAGING_CHECK_PASSWORD: 'x' })).toBe('x');
    expect(
      passwordFor(persona, { KOMTRU_STAGING_CHECK_PASSWORD: 'x', KOMTRU_STAGING_CHECK_PASSWORD_BUYER: 'y' }),
    ).toBe('y');
    expect(JSON.stringify(PERSONAS)).not.toMatch(/password/i);
  });
});

describe('steps', () => {
  it('describes itself for the record', () => {
    const steps: Step[] = [
      { go: '/passport/x' },
      { click: 'button' },
      { expectText: 'Trust Passport' },
      { shot: 'I1' },
      { go: '/home', as: 'open the home tab' },
    ];
    expect(steps.map(describeStep)).toEqual([
      'open /passport/x',
      'click button',
      'see “Trust Passport”',
      'screenshot I1',
      'open the home tab',
    ]);
  });

  it('describes an upload by the file it attaches', () => {
    expect(describeStep({ upload: 'input[type="file"]', file: 'staging-check-document.png' })).toBe(
      'attach staging-check-document.png',
    );
  });

  it('describes a payment as a person would read it in the record', () => {
    expect(describeStep({ pay: 'card' })).toBe('pay with the provider’s test card');
  });

  it('spots the values that have to be checked against the registry', () => {
    expect(looksAddressable('staging-check-buyer@komtru.invalid')).toBe(true);
    expect(looksAddressable('+442079460101')).toBe(true);
    expect(looksAddressable('0803 123 4567')).toBe(true);
    expect(looksAddressable('A blue kettle')).toBe(false);
  });
});
