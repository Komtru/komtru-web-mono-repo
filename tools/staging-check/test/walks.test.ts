import { existsSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import {
  assertSafeRecipient,
  PERSONAS,
  RESERVED_EMAIL_DOMAIN,
  SAFE_EMAIL_DOMAIN,
  SAFE_EMAIL_DOMAINS,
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
  isAssertion,
  looksAddressable,
  runWalk,
  type Actor,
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
    const buyer = personaFor('buyer');
    expect(assertSafeRecipient(buyer.email)).toBe(buyer.email);
    expect(assertSafeRecipient('+442079460101')).toBe('+442079460101');
  });

  it('refuses any address outside the registry, however plausible', () => {
    expect(() => assertSafeRecipient('owner@komtru.com')).toThrow(UnsafeRecipient);
    expect(() => assertSafeRecipient('someone-else@komtru.invalid')).toThrow(/only address a registered/);
    // The whole reason the local parts are line noise: the friendly name is NOT one of ours.
    expect(() => assertSafeRecipient('buyer@mailinator.com')).toThrow(UnsafeRecipient);
    expect(() => assertSafeRecipient('komtru-buyer@mailinator.com')).toThrow(UnsafeRecipient);
    expect(() => assertSafeRecipient('+2348012345678')).toThrow(UnsafeRecipient);
  });

  it('refuses a real person’s address even if somebody puts one in the registry', () => {
    // The domain check runs on a REGISTERED address too, so the registry alone cannot widen this.
    const planted = { ...personaFor('buyer'), email: 'a.real.person@gmail.com' };
    const spliced = [planted, ...PERSONAS.slice(1)];
    expect(spliced.some((persona) => persona.email === planted.email)).toBe(true);
    expect(() => assertSafeRecipient(planted.email)).toThrow(UnsafeRecipient);
    expect(SAFE_EMAIL_DOMAINS).not.toContain('gmail.com');
  });

  it('puts every persona on a domain and a number range that cannot reach a person', () => {
    for (const persona of PERSONAS) {
      const domain = persona.email.toLowerCase().split('@')[1];
      expect(SAFE_EMAIL_DOMAINS, persona.id).toContain(domain);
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

  it('counts the two platform steps as assertions, so neither can be made optional', () => {
    // Both claim the platform did something. `optional` on either would turn "the sweep never ran"
    // or "the case was never resolved" into a pass, and every screen after it would be asserted
    // against a trade in the wrong state.
    expect(
      isAssertion({ elapse: 'mediation', onTrade: '{{TRADE_ID}}', reaches: 'OPEN_EVIDENCE_COLLECTION' }),
    ).toBe(true);
    expect(isAssertion({ agree: 'Full refund; the item goes back.', onTrade: '{{TRADE_ID}}' })).toBe(true);
  });

  it('says in the record that no screen performed an acceptance', () => {
    expect(describeStep({ agree: 'Full refund; the item goes back.', onTrade: '{{TRADE_ID}}' })).toBe(
      'accept the settlement offer through the platform\u2019s own route \u2014 no screen in any app can',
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
      expect(SAFE_EMAIL_DOMAINS, persona.id).toContain(persona.email.toLowerCase().split('@')[1]);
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

  it('keeps `elapse` out of every staging walk, because only a local run has a clock', () => {
    // `run.ts` builds the clock on the local environment alone, so an `elapse` step in a staging
    // walk would throw mid-run. Caught here instead, where it reads as the rule it is.
    for (const walk of Object.values(WALKS)) {
      expect(
        walk.steps.some((step) => 'elapse' in step),
        walk.feature,
      ).toBe(false);
    }
  });

  it('moves a clock only on a trade an earlier step captured, never on a literal id', () => {
    // An `elapse` pointed at a hard-coded uuid would age whatever row that happens to be on this
    // laptop — which is the shape of the mistake the whole `{{TRADE_ID}}` convention exists to stop.
    let seen = 0;
    for (const walk of Object.values(LOCAL_WALKS)) {
      for (const step of walk.steps) {
        if (!('elapse' in step)) continue;
        seen += 1;
        expect(step.onTrade, walk.feature).toMatch(/^\{\{[A-Z_]+\}\}$/);
        // The slot has to be one an earlier step in the SAME walk actually fills, or the run dies
        // on `MissingCapture` rather than here.
        const slot = step.onTrade.slice(2, -2);
        const captured = walk.steps.some(
          (earlier) => ('capture' in earlier || 'captureUrl' in earlier) && earlier.into === slot,
        );
        expect(captured, `${walk.feature} elapses on {{${slot}}}, which nothing captures`).toBe(true);
      }
    }
    // Not vacuous: if the local table ever loses its `elapse` steps, this test must fail rather
    // than quietly guard nothing.
    expect(seen).toBeGreaterThan(0);
  });

  it('keeps `agree` out of every staging walk, because only a local run may answer an offer', () => {
    // `agree` sends the request a missing button would send. On a deployment that is a stranger's
    // money moved through a route no screen calls, so `performStep` refuses it off `local` and this
    // keeps one out of the staging table in the first place.
    for (const walk of Object.values(WALKS)) {
      expect(
        walk.steps.some((step) => 'agree' in step),
        walk.feature,
      ).toBe(false);
    }
  });

  it('answers an offer only on a trade an earlier step captured, and only by its agreed words', () => {
    let seen = 0;
    for (const walk of Object.values(LOCAL_WALKS)) {
      for (const step of walk.steps) {
        if (!('agree' in step)) continue;
        seen += 1;
        // The same rule `elapse` keeps: a literal id would answer an offer on whatever row that
        // happens to be on this laptop.
        expect(step.onTrade, walk.feature).toMatch(/^\{\{[A-Z_]+\}\}$/);
        const slot = step.onTrade.slice(2, -2);
        const captured = walk.steps.some(
          (earlier) => ('capture' in earlier || 'captureUrl' in earlier) && earlier.into === slot,
        );
        expect(captured, `${walk.feature} agrees on {{${slot}}}, which nothing captures`).toBe(true);
        // Named by the words on the offer, never "whatever is open": a case can carry a superseded
        // offer and the other party's own, and accepting the wrong one moves the wrong money.
        expect(step.agree.length, walk.feature).toBeGreaterThan(20);
        // And the walk must have an actor for it: an offer may not be answered by the person who
        // made it (`cannotRespondToOwnProposal`), so a step that borrows the primary is a bug.
        expect(step.actor, walk.feature).toBeDefined();
      }
    }
    expect(seen).toBeGreaterThan(0);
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

describe('the one address a persona carries, in both environments', () => {
  it('is a Mailinator inbox, because the payment provider refuses a reserved TLD', () => {
    // Confirmed against the live provider on 2026-12-05: `komtru.invalid` is answered
    // `"email" must be a valid email`, this domain is answered "Transaction initialized".
    for (const persona of PERSONAS) {
      expect(persona.email.endsWith(`@${SAFE_EMAIL_DOMAIN}`), persona.id).toBe(true);
    }
    // One address, not an environment-dependent pair: a walk that reads an inbox has to read the
    // inbox the account really posts to.
    expect(JSON.stringify(PERSONAS)).not.toMatch(/localEmail/);
  });

  it('has an UNGUESSABLE local part, because a public inbox is readable by anyone', () => {
    // Staging sends real email, so a friendly name would hand a stranger every link we are sent.
    const seen = new Set<string>();
    for (const persona of PERSONAS) {
      const local = persona.email.split('@')[0] ?? '';
      const slug = local.slice(`komtru-${persona.id}-`.length);
      expect(local.startsWith(`komtru-${persona.id}-`), persona.id).toBe(true);
      expect(slug.length, persona.id).toBeGreaterThanOrEqual(24);
      expect(slug, persona.id).toMatch(/^[a-z2-9]+$/);
      // Not derived from anything: a slug a reader could work out is not a secret.
      expect(slug).not.toContain(persona.id);
      expect(slug).not.toContain(persona.username);
      expect(seen.has(slug), persona.id).toBe(false);
      seen.add(slug);
      // Mailinator takes an inbox name of up to 50 characters.
      expect(local.length, persona.id).toBeLessThanOrEqual(50);
    }
  });

  it('still admits the reserved TLD, and still refuses everything else', () => {
    expect(SAFE_EMAIL_DOMAINS).toEqual([SAFE_EMAIL_DOMAIN, RESERVED_EMAIL_DOMAIN]);
    expect(SAFE_EMAIL_DOMAINS).not.toContain('example.com');
    expect(() => assertSafeRecipient('staging-check-buyer@example.com')).toThrow(UnsafeRecipient);
  });
});

describe('reading a persona’s email', () => {
  const inboxSteps = (walk: { steps: readonly Step[]; cleanup?: readonly Step[] }): Step[] =>
    [...walk.steps, ...(walk.cleanup ?? [])].filter((step) => 'inbox' in step);

  it('is exercised by at least one walk, so the capability is used and not merely present', () => {
    const using = [...walks, ...Object.values(LOCAL_WALKS)].filter((walk) => inboxSteps(walk).length > 0);
    expect(using.map((walk) => walk.feature)).toContain('F-065');
  });

  it('names a persona that exists, and waits for a subject rather than for anything at all', () => {
    for (const walk of [...walks, ...Object.values(LOCAL_WALKS)]) {
      for (const step of inboxSteps(walk)) {
        if (!('inbox' in step)) continue;
        expect(
          PERSONAS.map((persona) => persona.id),
          walk.feature,
        ).toContain(step.inbox);
        expect(step.subject.trim().length, walk.feature).toBeGreaterThan(0);
        // A link read into nowhere is a capture no step can use, which is a step doing nothing.
        if (step.link !== undefined) expect(step.into, walk.feature).toBeTruthy();
      }
    }
  });

  it('is never `optional`, because a skipped inbox step is "the email never came" reported as a pass', () => {
    for (const walk of [...walks, ...Object.values(LOCAL_WALKS)]) {
      for (const step of inboxSteps(walk)) expect(step.optional, walk.feature).not.toBe(true);
    }
    expect(isAssertion({ inbox: 'buyer', subject: 'anything' })).toBe(true);
    expect(isAssertion({ expectText: 'x' })).toBe(true);
    expect(isAssertion({ click: 'button:x' })).toBe(false);
  });

  // A settings screen is the one place where "the control is there" proves nothing: what a person
  // came to check is WHICH WAY it is set, and a switch has no text to assert on.
  describe('the state of a switch (F-046)', () => {
    /**
     * A page with exactly one switch on it. Narrow on purpose: these tests are about whether the
     * runner reads `aria-checked` and believes it, not about Playwright.
     */
    const pageWith = (aria: string | null): never => {
      const locator = {
        filter: () => locator,
        first: () => locator,
        waitFor: () => Promise.resolve(),
        getAttribute: () => Promise.resolve(aria),
      };
      return { getByRole: () => locator } as never;
    };

    const ask = (aria: string | null, on: boolean) =>
      runWalk([{ expectSwitch: 'Email for News from Komtru', on }], {
        actors: { buyer: { id: 'buyer', origin: 'http://localhost:3001', page: pageWith(aria) } },
        primary: 'buyer',
        shoot: () => Promise.resolve(''),
      });

    it('passes when the switch is set the way the walk says', async () => {
      expect((await ask('false', false)).steps[0]?.ok).toBe(true);
      expect((await ask('true', true)).steps[0]?.ok).toBe(true);
    });

    it('FAILS when it is set the other way, which is the whole point of the step', async () => {
      const outcome = await ask('true', false);
      expect(outcome.steps[0]?.ok).toBe(false);
      expect(outcome.steps[0]?.detail).toMatch(/switched on, and a pass means it is switched off/);
    });

    it('fails rather than passes when the control says nothing about its state', async () => {
      // A switch drawn without `aria-checked` is unreadable to a screen reader and to this harness
      // alike. Reading that as "not on" would turn a broken control into a pass.
      const outcome = await ask(null, false);
      expect(outcome.steps[0]?.ok).toBe(false);
      expect(outcome.steps[0]?.detail).toMatch(/says nothing about its state/);
    });

    it('is an assertion, so it can never be made `optional`', () => {
      expect(isAssertion({ expectSwitch: 'Email for News from Komtru', on: false })).toBe(true);
    });

    it('reads in the record as a person would say it', () => {
      expect(describeStep({ expectSwitch: 'Push for Trades', on: true })).toBe(
        'see “Push for Trades” switched on',
      );
      expect(describeStep({ expectSwitch: 'Push for Trades', on: false })).toBe(
        'see “Push for Trades” switched off',
      );
    });
  });

  describe('a screen laid out for the window it is in (F-070)', () => {
    /**
     * A page that reports one measurement. Narrow on purpose: these tests are about whether the
     * runner believes what it measured, not about Playwright or about CSS.
     */
    const pageShowing = (seen: unknown): never => ({ evaluate: () => Promise.resolve(seen) }) as never;

    const ask = (seen: unknown) =>
      runWalk([{ expectDesktop: true }], {
        actors: { buyer: { id: 'buyer', origin: 'http://localhost:3001', page: pageShowing(seen) } },
        primary: 'buyer',
        shoot: () => Promise.resolve(''),
      });

    it('passes a screen that uses the width it was given', async () => {
      const outcome = await ask({
        mainWidth: 1212,
        content: 1212,
        widest: { label: 'Compare the evidence', width: 220 },
      });
      expect(outcome.steps[0]?.ok).toBe(true);
    });

    it('FAILS the phone column marooned in a desktop window, which is the common case', async () => {
      // 79 of the app's 108 routes were in exactly this state in December 2026, under a green check.
      const outcome = await ask({ mainWidth: 1260, content: 480, widest: { label: 'Continue', width: 480 } });
      expect(outcome.steps[0]?.ok).toBe(false);
      expect(outcome.steps[0]?.detail).toMatch(/this is the phone layout, centred/);
    });

    it('FAILS an action drawn as a bar across the window', async () => {
      const outcome = await ask({
        mainWidth: 1212,
        content: 1212,
        widest: { label: 'Start a Trade', width: 1212 },
      });
      expect(outcome.steps[0]?.ok).toBe(false);
      expect(outcome.steps[0]?.detail).toMatch(/not a button/);
    });

    it('refuses rather than passes when there is no content area to measure', async () => {
      const outcome = await ask(null);
      expect(outcome.steps[0]?.ok).toBe(false);
      expect(outcome.steps[0]?.detail).toMatch(/no <main>/);
    });

    it('refuses rather than passes when the window is not a desktop', async () => {
      // Measuring a phone and reporting "desktop: pass" is the one outcome this step must not have.
      const outcome = await ask({ mainWidth: 390, content: 390, widest: null });
      expect(outcome.steps[0]?.ok).toBe(false);
      expect(outcome.steps[0]?.detail).toMatch(/is not a desktop/);
    });

    it('is an assertion, so it can never be made `optional`', () => {
      expect(isAssertion({ expectDesktop: true })).toBe(true);
    });

    it('reads in the record as a person would say it', () => {
      expect(describeStep({ expectDesktop: true })).toBe(
        'see a screen laid out for this window, not a phone screen stretched',
      );
    });
  });

  describe('two panels in two columns (F-068)', () => {
    /** A page whose `getByText` answers with the box registered for those words. */
    const pageWithBoxes = (boxes: Record<string, { x: number; width: number } | null>): never =>
      ({
        getByText: (matcher: RegExp) => {
          const found = Object.keys(boxes).find((words) => matcher.test(words));
          const box = found === undefined ? null : (boxes[found] ?? null);
          const target = {
            filter: () => target,
            first: () => target,
            waitFor: () =>
              found === undefined ? Promise.reject(new Error('not on the screen')) : Promise.resolve(),
            boundingBox: () => Promise.resolve(box === null ? null : { ...box, y: 0, height: 20 }),
          };
          return target;
        },
      }) as never;

    const ask = (step: Step, boxes: Record<string, { x: number; width: number } | null>) =>
      runWalk([step], {
        actors: { buyer: { id: 'buyer', origin: 'http://localhost:3001', page: pageWithBoxes(boxes) } },
        primary: 'buyer',
        shoot: () => Promise.resolve(''),
      });

    const columns = { 'The stage': { x: 100, width: 500 }, 'The summary': { x: 700, width: 300 } };
    const stacked = { 'The stage': { x: 100, width: 400 }, 'The summary': { x: 100, width: 400 } };

    it('passes two panels in two columns', async () => {
      const outcome = await ask({ expectBeside: 'The stage', and: 'The summary' }, columns);
      expect(outcome.steps[0]?.ok).toBe(true);
    });

    it('FAILS two panels one under the other, which is what a phone column stretched looks like', async () => {
      const outcome = await ask({ expectBeside: 'The stage', and: 'The summary' }, stacked);
      expect(outcome.steps[0]?.ok).toBe(false);
      expect(outcome.steps[0]?.detail).toMatch(/stacked, not side by side/);
    });

    it('FAILS panels in order but crowded into a narrow strip, when `apart` says how far they must be', async () => {
      const wide = await ask({ expectBeside: 'The stage', and: 'The summary', apart: 500 }, columns);
      expect(wide.steps[0]?.ok).toBe(true);
      const crowded = await ask({ expectBeside: 'The stage', and: 'The summary', apart: 800 }, columns);
      expect(crowded.steps[0]?.ok).toBe(false);
      expect(crowded.steps[0]?.detail).toMatch(/only 600px apart/);
    });

    it('FAILS the wrong way round, so the order named is the order asserted', async () => {
      const outcome = await ask({ expectBeside: 'The summary', and: 'The stage' }, columns);
      expect(outcome.steps[0]?.ok).toBe(false);
    });

    it('passes `stacked` for the phone and fails it for the desktop, the control for the pair', async () => {
      const phone = await ask({ expectBeside: 'The stage', and: 'The summary', stacked: true }, stacked);
      expect(phone.steps[0]?.ok).toBe(true);
      const desktop = await ask({ expectBeside: 'The stage', and: 'The summary', stacked: true }, columns);
      expect(desktop.steps[0]?.ok).toBe(false);
      expect(desktop.steps[0]?.detail).toMatch(/a pass means they are stacked/);
    });

    it('FAILS rather than passes when one of the two is not on the screen', async () => {
      const outcome = await ask(
        { expectBeside: 'The stage', and: 'The summary' },
        { 'The stage': { x: 100, width: 500 } },
      );
      expect(outcome.steps[0]?.ok).toBe(false);
    });

    it('is an assertion, so it can never be made `optional`', () => {
      expect(isAssertion({ expectBeside: 'a', and: 'b' })).toBe(true);
    });
  });

  it('REFUSES `optional` on an assertion at run time, rather than trusting the rule to be read', () => {
    // The runner, not the registry: a walk written tomorrow must not be able to buy a pass with it.
    const actor: Actor = { id: 'buyer', origin: 'https://staging.komtru.com', page: {} as never };
    return runWalk([{ inbox: 'buyer', subject: 'Confirm your email', optional: true }], {
      actors: { buyer: actor },
      primary: 'buyer',
      shoot: () => Promise.resolve(''),
    }).then((outcome) => {
      expect(outcome.steps).toHaveLength(1);
      expect(outcome.steps[0]?.ok).toBe(false);
      expect(outcome.steps[0]?.skipped).toBeUndefined();
      expect(outcome.steps[0]?.detail).toMatch(/may not be put on an assertion/);
    });
  });

  it('says in the record which inbox was watched and for what, and never the address', () => {
    const step: Step = { inbox: 'merchant', subject: 'You were invited', link: '(.+)', into: 'JOIN' };
    expect(describeStep(step)).toBe(
      'wait for the “You were invited” email to reach merchant’s inbox, and carry its link as {{JOIN}}',
    );
    // The local part is the only thing keeping a world-readable inbox private.
    expect(describeStep(step)).not.toContain('@');
  });
});
