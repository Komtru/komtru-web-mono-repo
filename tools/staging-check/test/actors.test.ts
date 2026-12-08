// The multi-actor foundation: who performs a step, and the per-app sign-in that replaced the
// consumer-only one. No browser is started; these are about the runner's logic.
import { describe, expect, it, vi } from 'vitest';

import { PERSONAS, UnsafeRecipient, assertSafeRecipient, personaFor } from '../src/personas.ts';
import { NoSignInProfile, SIGN_IN, signInProfile } from '../src/signin.ts';
import { TARGET_IDS } from '../src/targets.ts';
import {
  UnknownActor,
  actorFor,
  actorsOf,
  click,
  resolve,
  runCleanup,
  runWalk,
  type Actor,
  type RunDeps,
  type Step,
  type Walk,
} from '../src/walk.ts';
import { WALKS } from '../src/walks.ts';

const walk = (over: Partial<Walk>): Walk => ({
  feature: 'F-000',
  title: 'A walk',
  target: 'app',
  persona: 'buyer',
  proves: 'A long enough sentence about what a pass would mean for this imaginary feature.',
  sideEffects: [],
  status: 'implemented',
  steps: [],
  ...over,
});

/** A page that records what was asked of it and can be told to fail one call. */
function stubPage(options: { failOn?: string } = {}): { page: never; calls: string[] } {
  const calls: string[] = [];
  const fail = (what: string): void => {
    if (options.failOn === what) throw new Error(`${what} was refused`);
  };
  const did = (what: string): Promise<undefined> => {
    calls.push(what);
    fail(what);
    return Promise.resolve(undefined);
  };
  // `filter` answers with the same locator: every step now asks for the first VISIBLE match, because
  // the app draws its navigation and its account list once per window size and hides all but one.
  const locator = (selector: string) => {
    const self = {
      first: () => ({
        click: () => did(`click ${selector}`),
        fill: (value: string) => did(`fill ${selector}=${value}`),
        waitFor: () => did(`waitFor ${selector}`),
        isVisible: () => Promise.resolve(false),
      }),
      filter: (options: { visible?: boolean }) => {
        if (options.visible === true) calls.push(`visible-only ${selector}`);
        return self;
      },
    };
    return self;
  };
  const byName = (kind: string) => (name: string) => locator(`${kind}:${name}`);
  const page = {
    url: () => 'https://staging.komtru.com/home',
    goto: (url: string) => did(`goto ${url}`),
    waitForLoadState: () => Promise.resolve(undefined),
    locator,
    getByText: locator,
    getByLabel: byName('label'),
    getByRole: (role: string, options: { name: string }) => locator(`${role}:${options.name}`),
    screenshot: () => Promise.resolve(Buffer.alloc(0)),
  };
  return { page: page as never, calls };
}

const depsFor = (ids: string[], failOn?: string): RunDeps & { calls: Record<string, string[]> } => {
  const actors: Record<string, Actor> = {};
  const calls: Record<string, string[]> = {};
  for (const id of ids) {
    const stub = stubPage(failOn === undefined ? {} : { failOn });
    calls[id] = stub.calls;
    actors[id] = { id, origin: 'https://staging.komtru.com', page: stub.page };
  }
  return {
    actors,
    primary: ids[0] as string,
    shoot: (name) => Promise.resolve(`shots/${name}.png`),
    calls,
  };
};

describe('who performs a step', () => {
  it('lists the primary persona first, then the rest, without repeating one', () => {
    expect(actorsOf(walk({ persona: 'buyer', alsoAs: ['seller', 'buyer'] }))).toEqual(['buyer', 'seller']);
    expect(actorsOf(walk({ persona: null }))).toEqual([]);
  });

  it('defaults to the primary and honours a named actor', () => {
    const deps = depsFor(['buyer', 'seller']);
    expect(actorFor({ go: '/home' }, deps).id).toBe('buyer');
    expect(actorFor({ go: '/home', actor: 'seller' }, deps).id).toBe('seller');
  });

  it('refuses a step pointed at somebody the walk never signed in', () => {
    const deps = depsFor(['buyer']);
    expect(() => actorFor({ go: '/home', actor: 'trustops' }, deps)).toThrow(UnknownActor);
    expect(() => actorFor({ go: '/home', actor: 'trustops' }, deps)).toThrow(/alsoAs/);
  });
});

describe('running steps across two contexts', () => {
  it('sends each step to its own actor’s page', async () => {
    const deps = depsFor(['buyer', 'seller']);
    const steps: Step[] = [
      { go: '/trades' },
      { go: '/trades', actor: 'seller' },
      { click: 'button', actor: 'seller' },
    ];
    const outcome = await runWalk(steps, deps);
    expect(outcome.steps.every((step) => step.ok)).toBe(true);
    expect(deps.calls['buyer']).toEqual(['goto https://staging.komtru.com/trades']);
    // The click waits for the control before pressing it, so that a target which was never on the
    // screen fails loudly instead of being forgiven as "the press made it go" — and it asks for the
    // visible match, not the first in the document, because the hidden copies are real.
    expect(deps.calls['seller']).toEqual([
      'goto https://staging.komtru.com/trades',
      'visible-only button',
      'waitFor button',
      'click button',
    ]);
  });

  it('records who did what, but only when there is more than one of them', async () => {
    const two = await runWalk([{ go: '/a' }], depsFor(['buyer', 'seller']));
    expect(two.steps[0]?.actor).toBe('buyer');
    const one = await runWalk([{ go: '/a' }], depsFor(['buyer']));
    expect(one.steps[0]?.actor).toBeUndefined();
  });

  it('stops the walk at the first failure, because the rest is about a screen nobody reached', async () => {
    const deps = depsFor(['buyer'], 'click button');
    const outcome = await runWalk([{ go: '/a' }, { click: 'button' }, { go: '/b' }], deps);
    expect(outcome.steps.map((step) => step.ok)).toEqual([true, false]);
  });
});

describe('putting staging back', () => {
  it('numbers clean-up after the walk and marks it as clean-up', async () => {
    const deps = depsFor(['buyer']);
    const outcome = await runWalk([{ go: '/a' }], deps);
    await runCleanup([{ go: '/undo' }], deps, outcome);
    expect(outcome.steps.map((step) => [step.index, step.cleanup ?? false])).toEqual([
      [1, false],
      [2, true],
    ]);
  });

  it('attempts every undo even after one of them fails', async () => {
    const deps = depsFor(['buyer'], 'click button');
    const outcome = await runWalk([], deps);
    await runCleanup([{ click: 'button' }, { go: '/check' }], deps, outcome);
    expect(outcome.steps.map((step) => step.ok)).toEqual([false, true]);
  });
});

describe('naming the thing on the screen', () => {
  // The names go to Playwright as anchored regexes, not plain strings, so that a curly apostrophe in
  // a walk still finds a label the app wrote with `&apos;`. The stub returns the pattern so a test can
  // assert what the control would and would not match.
  const page = {
    locator: (selector: string) => `css:${selector}`,
    getByLabel: (name: RegExp) => `label:${name.source}`,
    getByRole: (role: string, options: { name: RegExp }) => ({ role, name: options.name }),
  } as never;

  const roleName = (selector: string): RegExp =>
    (resolve(page, selector) as unknown as { name: RegExp }).name;

  it('reads a label, a button, a link and a radio by the words a user sees', () => {
    expect(resolve(page, 'label:Agreed price')).toBe('label:^Agreed\\s+price$');
    expect(roleName('button:Send invite').test('Send invite')).toBe(true);
    expect(roleName('link:Back to your trades').test('Back to your trades')).toBe(true);
    expect(roleName('radio:Full refund to the buyer').test('Full refund to the buyer')).toBe(true);
  });

  it('matches a control exactly, because one screen holds both “Cancel this request” and “Cancel request”', () => {
    const name = roleName('button:Cancel request');
    expect(name.test('Cancel request')).toBe(true);
    expect(name.test('Cancel this request')).toBe(false);
  });

  it('still finds a label whose apostrophe the app wrote as &apos;', () => {
    expect(roleName('button:Who\u2019s the seller?').test("Who's the seller?")).toBe(true);
  });

  it('leaves anything without a prefix as the CSS selector it always was', () => {
    expect(resolve(page, 'a[href^="/trade/"]')).toBe('css:a[href^="/trade/"]');
    expect(resolve(page, 'input[autocomplete="username"]')).toBe('css:input[autocomplete="username"]');
  });
});

describe('clicking a button that renames itself', () => {
  // The console's buttons carry a busy label: "Sign in" becomes "Checking…" the moment it is pressed.
  // Playwright re-resolves the locator mid-click, finds no button under the old name, and times out on
  // a press that already landed. A run was lost to that, reported as a sign-in that "could not be
  // completed" while the screenshot showed the signed-in console.
  const pageWhere = (options: { remaining: number; everThere?: boolean }) => {
    const calls: string[] = [];
    return {
      calls,
      page: {
        getByRole: () => {
          const self = {
            filter: () => self,
            first: () => ({
              waitFor: () => {
                calls.push('waitFor');
                return options.everThere === false
                  ? Promise.reject(new Error('locator.waitFor: Timeout 20000ms exceeded.'))
                  : Promise.resolve(undefined);
              },
              click: () => {
                calls.push('click');
                return Promise.reject(new Error('locator.click: Timeout 20000ms exceeded.'));
              },
            }),
            count: () => Promise.resolve(options.remaining),
          };
          return self;
        },
      } as never,
    };
  };

  it('accepts the click when the control is gone, because the press is what made it go', async () => {
    const { page, calls } = pageWhere({ remaining: 0 });
    await expect(click(page, 'button:Sign in')).resolves.toBeUndefined();
    expect(calls).toEqual(['waitFor', 'click']);
  });

  it('refuses to forgive a control that was never on the screen at all', async () => {
    // The bug this is here for: forgiving any unfindable target reported "lift the trade hold — pass"
    // in a run whose walk never applied one, which is a pass for an undo that never ran.
    const { page, calls } = pageWhere({ remaining: 0, everThere: false });
    await expect(click(page, 'button:Lift early')).rejects.toThrow(/Timeout/);
    expect(calls).toEqual(['waitFor']);
  });

  it('still fails when the button is sitting there under its own name', async () => {
    const { page } = pageWhere({ remaining: 1 });
    await expect(click(page, 'button:Sign in')).rejects.toThrow(/Timeout/);
  });

  it('never swallows an error that is not a timeout', async () => {
    const self: Record<string, unknown> = {
      first: () => ({
        waitFor: () => Promise.resolve(undefined),
        click: () => Promise.reject(new Error('strict mode violation: 2 elements')),
      }),
      count: () => Promise.resolve(0),
    };
    self['filter'] = () => self;
    const page = { getByRole: () => self } as never;
    await expect(click(page, 'button:Sign in')).rejects.toThrow(/strict mode violation/);
  });
});

describe('the sign-in profiles', () => {
  it('has one for every target, because guessing one is how a walk passes with no session', () => {
    for (const id of TARGET_IDS) expect(() => signInProfile(id)).not.toThrow();
    expect(() => signInProfile('nope')).toThrow(NoSignInProfile);
  });

  it('knows the console and the portal do not use the consumer app’s /login', () => {
    expect(SIGN_IN['app']?.path).toBe('/login');
    expect(SIGN_IN['ops']?.path).toBe('/sign-in');
    expect(SIGN_IN['logistics']?.path).toBe('/sign-in');
    // The bug this replaced: '/sign-in' does not start with '/login', so the old success test
    // ("we left /login") was true the moment the middleware redirected, session or no session.
    expect(SIGN_IN['ops']?.path.startsWith(SIGN_IN['app']?.path ?? '')).toBe(false);
  });

  it('demands a second factor on the console and nowhere else', () => {
    expect(SIGN_IN['ops']?.mfa?.required).toBe(true);
    expect(SIGN_IN['ops']?.mfa?.submit).toBe('Sign in');
    expect(SIGN_IN['app']?.mfa).toBeUndefined();
    expect(SIGN_IN['logistics']?.mfa).toBeUndefined();
  });

  it('types the identifier each form asks for', () => {
    const logistics = PERSONAS.find((persona) => persona.id === 'logistics');
    expect(logistics).toBeDefined();
    // The portal's field is labelled "Email or phone", so it types the account's own address — the
    // one on `mailinator.com` since 2026-12-05, which means the STAGING ACCOUNT must carry it too.
    // Until the provisioner is re-run on the staging host, this persona cannot sign in there.
    expect(SIGN_IN['logistics']?.identifier(logistics as never)).toBe(logistics?.email);
    expect(SIGN_IN['logistics']?.identifier(logistics as never)).toContain('@mailinator.com');
    expect(SIGN_IN['app']?.identifier(personaFor('buyer'))).toBe('stagingcheckbuyer');
  });
});

describe('the registry, now that a walk can have a cast', () => {
  it('points every step at a persona the walk actually signs in', () => {
    for (const row of Object.values(WALKS)) {
      const cast = new Set(actorsOf(row));
      for (const step of row.steps) {
        if (step.actor !== undefined) expect(cast).toContain(step.actor);
      }
      for (const step of row.cleanup ?? []) {
        if (step.actor !== undefined) expect(cast).toContain(step.actor);
      }
    }
  });

  it('signs in only personas the registry knows', () => {
    const known = new Set(PERSONAS.map((persona) => persona.id));
    for (const row of Object.values(WALKS)) {
      for (const actor of actorsOf(row)) expect(known).toContain(actor);
    }
  });

  it('gives a walk with side effects a clean-up, or declares it leaves them behind', () => {
    for (const row of Object.values(WALKS).filter((candidate) => candidate.status === 'implemented')) {
      // A restriction is the one side effect that breaks the next run, so it must be undone.
      const restricts = row.sideEffects.some((effect) => /restrict/i.test(effect));
      if (restricts) expect(row.cleanup?.length ?? 0).toBeGreaterThan(0);
    }
  });
});

describe('secrets', () => {
  it('are nowhere in the harness source', async () => {
    const fs = await import('node:fs/promises');
    const dir = new URL('../src/', import.meta.url);
    for (const file of await fs.readdir(dir)) {
      const source = await fs.readFile(new URL(file, dir), 'utf8');
      expect(source, file).not.toMatch(/sk_(test|live)_/);
      expect(source, file).not.toMatch(/KOMTRU_STAGING_CHECK_PASSWORD\s*=\s*['"][^'"]/);
    }
  });
});

// Keeps vitest from complaining about an unused import when a test above is skipped.
expect(vi).toBeDefined();

describe('a bank account number', () => {
  // The guard briefly carried an exception for the provider's published test account, because
  // F-040's SO4 looked as though it had to be typed into the app. It does not: Paystack refuses
  // to make a recipient of it at all, so the seeder adds the account through the platform's own
  // endpoint and no walk ever types a ten-digit number. The exception went with the need for it —
  // a guard with a hole in it for a case that no longer exists is just a hole.
  it('is refused like any other bare run of digits, test fixture or not', () => {
    expect(() => assertSafeRecipient('0000000000')).toThrow(UnsafeRecipient);
    expect(() => assertSafeRecipient('0000000000@example.com')).toThrow(UnsafeRecipient);
  });
});
