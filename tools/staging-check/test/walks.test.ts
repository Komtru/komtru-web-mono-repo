import { existsSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import {
  assertSafeRecipient,
  PERSONAS,
  SAFE_LOCAL_EMAIL_DOMAIN,
  STAGING_PERSONAS,
  UnsafeRecipient,
  passwordFor,
  personaFor,
  referenceOf,
} from '../src/personas.ts';
import { LOCAL_TARGET_IDS, TARGET_IDS } from '../src/targets.ts';
import {
  MissingCapture,
  UnsafeFixture,
  actorsOf,
  describeStep,
  fillIn,
  fixturePath,
  looksAddressable,
  type Step,
} from '../src/walk.ts';
import { NoSuchWalk, WALKS, walkFor, walksFor } from '../src/walks.ts';
import { localWalks } from '../src/walks-local.ts';

const LOCAL_WALKS = localWalks(WALKS);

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

  it('never prints a captured value in the record, only the slot it went into', () => {
    expect(describeStep({ capture: 'div:text-is("Your pickup PIN") + div', into: 'PICKUP_PIN' })).toBe(
      'read div:text-is("Your pickup PIN") + div off the screen as {{PICKUP_PIN}}',
    );
    expect(describeStep({ captureUrl: '/trade/([0-9a-f-]{36})', into: 'TRADE_ID' })).toBe(
      "read the page's own address as {{TRADE_ID}}",
    );
    expect(describeStep({ viewport: 'tablet' })).toBe('use a tablet-width window from here on');
    expect(describeStep({ pause: 6_000 })).toBe('wait 6000ms');
  });

  it('puts a captured value into a later step’s text', () => {
    const captured = new Map([['TRADE_CODE', 'KMT-1234567-NG']]);
    expect(fillIn('a[href^="/trade/"]:has-text("{{TRADE_CODE}}")', captured)).toBe(
      'a[href^="/trade/"]:has-text("KMT-1234567-NG")',
    );
    expect(fillIn('/trades/{{TRADE_CODE}}', captured)).toBe('/trades/KMT-1234567-NG');
    expect(fillIn('nothing to replace', captured)).toBe('nothing to replace');
  });

  it('REFUSES a slot nothing captured, rather than leaving the placeholder standing', () => {
    // The whole point: `expectNoText: 'PIN {{PICKUP_PIN}}'` with nothing captured would otherwise
    // pass, because no screen contains the literal text `PIN {{PICKUP_PIN}}`.
    expect(() => fillIn('PIN {{PICKUP_PIN}}', new Map())).toThrow(MissingCapture);
    expect(() => fillIn('PIN {{PICKUP_PIN}}', new Map([['TRADE_CODE', 'KMT-1234567-NG']]))).toThrow(
      /Captured so far: TRADE_CODE/,
    );
  });

  it('spots the values that have to be checked against the registry', () => {
    expect(looksAddressable('staging-check-buyer@komtru.invalid')).toBe(true);
    expect(looksAddressable('+442079460101')).toBe(true);
    expect(looksAddressable('0803 123 4567')).toBe(true);
    expect(looksAddressable('A blue kettle')).toBe(false);
  });
});

describe('the local-only personas', () => {
  it('are kept out of what the staging provisioner is handed', () => {
    expect(STAGING_PERSONAS.some((persona) => persona.localOnly === true)).toBe(false);
    expect(PERSONAS.some((persona) => persona.localOnly === true)).toBe(true);
    // A deployment must never hold these accounts: the provisioner creates every row it is given.
    for (const persona of PERSONAS.filter((candidate) => candidate.localOnly === true)) {
      expect(STAGING_PERSONAS.map((row) => row.id)).not.toContain(persona.id);
    }
  });

  it('are refused on a staging run and offered on a local one', () => {
    expect(() => personaFor('halfverified')).toThrow(/only on a local stack/);
    expect(personaFor('halfverified', 'local').id).toBe('halfverified');
    // And the unprovisioned-on-staging rule still bites where it always did.
    expect(() => personaFor('merchant')).toThrow(/never been provisioned/);
    expect(personaFor('merchant', 'local').id).toBe('merchant');
  });

  it('are on the same unreachable domain and number range as every other persona', () => {
    for (const persona of PERSONAS.filter((candidate) => candidate.localOnly === true)) {
      expect(persona.email.endsWith('@komtru.invalid')).toBe(true);
      expect(persona.phone.startsWith('+442079460')).toBe(true);
      expect(assertSafeRecipient(persona.email)).toBe(persona.email);
    }
  });

  it('keeps PARK_OPERATIONS out of what staging grants, because that one is the owner’s call', () => {
    const staff = PERSONAS.find((persona) => persona.id === 'trustops');
    expect(staff?.staffRoles).not.toContain('PARK_OPERATIONS');
    expect(staff?.localStaffRoles).toContain('PARK_OPERATIONS');
  });
});

describe('the local walk table', () => {
  it('lays local walks over the staging ones and leaves the rest alone', () => {
    const local = walksFor('local');
    for (const [key, walk] of Object.entries(local)) expect(walk.feature).toBe(key);
    for (const [key, walk] of Object.entries(WALKS)) {
      if (!(key in LOCAL_WALKS)) expect(local[key]).toBe(walk);
    }
  });

  it('gives every local walk a known persona and a target that exists locally', () => {
    for (const walk of Object.values(LOCAL_WALKS)) {
      expect(LOCAL_TARGET_IDS).toContain(walk.target);
      for (const actor of actorsOf(walk)) {
        expect(PERSONAS.map((persona) => persona.id)).toContain(actor);
      }
      expect(walk.proves.length).toBeGreaterThan(40);
    }
  });

  it('asserts, and does not merely click, in every local walk', () => {
    for (const walk of Object.values(LOCAL_WALKS)) {
      const asserts = walk.steps.filter(
        (step) => 'expectText' in step || 'expectNoText' in step || 'expectUrl' in step,
      );
      expect(asserts.length, walk.feature).toBeGreaterThan(0);
    }
  });
});

describe('the address a local account carries', () => {
  it('is on the one reserved domain the payment provider accepts, and only where there is one', () => {
    for (const persona of PERSONAS) {
      if (persona.localEmail === undefined) continue;
      expect(persona.localEmail.endsWith(`@${SAFE_LOCAL_EMAIL_DOMAIN}`), persona.id).toBe(true);
      // The staging address is untouched: changing what a deployed account carries is the owner's.
      expect(persona.email.endsWith('@komtru.invalid')).toBe(true);
    }
  });

  it('is addressable by a walk, so a step may name it without being refused', () => {
    const buyer = PERSONAS.find((persona) => persona.id === 'buyer');
    expect(buyer?.localEmail).toBeDefined();
    expect(assertSafeRecipient(buyer?.localEmail ?? '')).toBe(buyer?.localEmail);
    // And nothing else on that domain is.
    expect(() => assertSafeRecipient('someone-else@example.com')).toThrow(UnsafeRecipient);
  });
});
