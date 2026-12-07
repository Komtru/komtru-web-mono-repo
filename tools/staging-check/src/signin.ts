// Signing a persona in, through the form that app actually ships.
//
// There are three forms, not one, and until now the harness knew only the consumer app's. That was
// not merely incomplete, it was unsafe: `/login` does not exist on the console or the portal, their
// middleware 307s to `/sign-in`, the old success test was "the path no longer starts with /login" —
// and `/sign-in` does not start with `/login`, so a sign-in that never happened read as a sign-in
// that worked, and every later step would have been asserted against a redirect to the login page.
// A profile per target, with the path and the button that app really uses, is what closes that.
//
// Deliberately not a sealed cookie: the whole point of a staging check, against `pnpm visual-check`,
// is that the session is one the deployed backend issued. If sign-in is broken, that is a finding.
//
// The password and the authenticator seed are passed to `fill` and nowhere else. Neither is ever
// put in a URL, a log line or the record.
import type { Page } from '@playwright/test';

import { passwordFor, type Persona } from './personas.ts';
import { assertSafeUrl, type Environment } from './targets.ts';
import { click } from './walk.ts';
import { msUntilNextStep, totpNow, totpSecretFor } from './totp.ts';

export interface SignInProfile {
  /** Where the form lives on this app. */
  path: string;
  /** The words on the button that submits the identifier and the password. */
  submit: string;
  /** What the identifier field is filled with: the apps differ in what they ask for. */
  identifier: (persona: Persona) => string;
  /**
   * The console's second step. `required` is the product's rule, not a guess about this account:
   * `IDENTITY_STAFF_REQUIRE_MFA=true` on staging and the form refuses a session a password alone
   * produced, so a staff persona without a seeded factor cannot be signed in at all and should say
   * so plainly rather than time out on a field that never appears.
   */
  mfa?: { required: boolean; submit: string };
}

/**
 * One row per deployment in `TARGETS`.
 *
 * Consumer: `/login`, one step, button "Log in".
 * Console: `/sign-in`, two steps, "Continue" then a six-digit code and "Sign in" (§S13 — a staff
 *   session's second factor is mandatory, and there is no remember-me).
 * Portal: `/sign-in`, one step, button "Sign in". A logistics session follows the consumer MFA
 *   rule — a factor is demanded only from an account that has one — so a persona with no factor
 *   signs in with a password alone. The harness deliberately enrols no factor on that persona.
 */
export const SIGN_IN: Readonly<Record<string, SignInProfile>> = Object.freeze({
  app: {
    path: '/login',
    submit: 'Log in',
    identifier: (persona) => (persona.signInWithEmail === true ? persona.email : persona.username),
  },
  ops: {
    path: '/sign-in',
    submit: 'Continue',
    identifier: (persona) => (persona.signInWithEmail === true ? persona.email : persona.username),
    mfa: { required: true, submit: 'Sign in' },
  },
  /**
   * The Park Agent custody app. A Park agent is a `logistics_company_members` row on the Komtru Park
   * company, so this is the PORTAL's form, not the consumer one: `/sign-in`, "Email or phone",
   * "Sign in".
   *
   * It was written as the consumer app's (`/login`, "Log in", the handle) and had never been run —
   * there was no Park walk to run it. Both halves were wrong, and the second one quietly: `/login`
   * does not exist here, the middleware 307s it to `/sign-in?next=/login`, the identifier and the
   * password go in fine, and then the click waits out twenty seconds on a button called "Log in"
   * that this app does not have. Confirmed on 2026-12-05 by driving it: the form reported
   * "could not be filled in: locator.waitFor: Timeout 20000ms exceeded" on a screen whose only
   * button reads "Sign in".
   */
  park: {
    path: '/sign-in',
    submit: 'Sign in',
    identifier: (persona) => persona.email,
  },
  logistics: {
    path: '/sign-in',
    // The portal's field is labelled "Email or phone"; the backend accepts a handle too, but the
    // email is what the label asks for and what a real operator would type.
    submit: 'Sign in',
    identifier: (persona) => persona.email,
  },
});

export class NoSignInProfile extends Error {}

export function signInProfile(targetId: string): SignInProfile {
  const profile = SIGN_IN[targetId];
  if (profile === undefined) {
    throw new NoSignInProfile(
      `No sign-in profile for target "${targetId}". Add one to tools/staging-check/src/signin.ts: ` +
        'the three apps have three different forms, and guessing one is how a walk passes without a session.',
    );
  }
  return profile;
}

/** Returns null when the persona is signed in, or the reason as a sentence a reader can act on. */
export async function signIn(
  page: Page,
  origin: string,
  persona: Persona,
  targetId: string,
  env: Environment = 'staging',
): Promise<string | null> {
  const profile = signInProfile(targetId);
  const secret = passwordFor(persona);
  const seed = totpSecretFor(persona.id);
  if (profile.mfa?.required === true && seed === null) {
    return (
      `${persona.id} signs in to the ${targetId} app, where a second factor is mandatory, and no ` +
      `KOMTRU_STAGING_CHECK_TOTP_${persona.id.toUpperCase()} is exported. Seal the seed onto the ` +
      'account with the provisioner and export it (docs/runbooks/staging-check.md).'
    );
  }

  const loginUrl = assertSafeUrl(new URL(profile.path, origin).toString(), env).toString();
  try {
    await page.goto(loginUrl, { waitUntil: 'domcontentloaded', timeout: 30_000 });
    await page.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => undefined);
    await typeInto(page, 'input[autocomplete="username"]', profile.identifier(persona));
    await typeInto(page, 'input[autocomplete="current-password"]', secret);
    await click(page, `button:${profile.submit}`);
  } catch (error) {
    const reason = error instanceof Error ? error.message.split('\n')[0] : String(error);
    return `The sign-in form at ${loginUrl} could not be filled in: ${reason}`;
  }

  if (profile.mfa !== undefined && seed !== null) {
    // In its own try, because everything inside it can throw a Playwright timeout and the catch above
    // has already closed. A throw here used to come out of `signIn` uncaught and end the whole run
    // with a stack trace, when the thing that happened — the console's second screen did not behave —
    // is exactly the kind of finding this harness exists to report as a sentence.
    try {
      const refused = await presentCode(page, profile, seed);
      if (refused !== null) return `${persona.id}: ${refused}`;
    } catch (error) {
      const reason = error instanceof Error ? error.message.split('\n')[0] : String(error);
      return `${persona.id}: the two-step screen at ${profile.path} could not be completed: ${reason}`;
    }
  }

  // The app navigates away from its sign-in path on success. A failure leaves the form up with its
  // own message — which is the thing worth reporting, so it is read off the form rather than guessed.
  await page
    .waitForURL((url) => !url.pathname.startsWith(profile.path), { timeout: 30_000 })
    .catch(() => undefined);
  if (new URL(page.url()).pathname.startsWith(profile.path)) {
    const problem = await page
      .locator('main, form')
      .first()
      .innerText()
      .then((text) =>
        text.split('\n').find((line) => /couldn|did not|incorrect|wrong|try again|locked|cannot/i.test(line)),
      )
      .catch(() => undefined);
    return (
      `Signing in as ${persona.id} (@${persona.username}) left the browser on ${profile.path} of ` +
      `${new URL(origin).host}. ` +
      (problem === undefined ? 'The form showed no message.' : `The form said: ${problem}`)
    );
  }
  return null;
}

/**
 * The console's second step.
 *
 * The code is computed from the seed the harness holds, not read out of the database — the persona
 * really does have an authenticator. One retry, and it waits for the step to roll over first: the
 * backend burns a step when it accepts it, so a second sign-in inside the same thirty seconds
 * presents a code the server will refuse for a reason no screen explains.
 */
async function presentCode(page: Page, profile: SignInProfile, seed: string): Promise<string | null> {
  const field = page.locator('input[autocomplete="one-time-code"]').first();
  try {
    // 60s, not 25s: on a cold staging backend the console's POST /api/auth/login has taken over half
    // a minute to answer, and a harness that gives up first reports a two-step screen that "never
    // appeared" when the only thing wrong was that nothing had woken the API up yet.
    await field.waitFor({ state: 'visible', timeout: 60_000 });
  } catch {
    return profile.mfa?.required === true
      ? 'the password was accepted but the two-step screen never appeared. Either the account holds no ' +
          'second factor this screen can use, or the password was refused — read the screenshot.'
      : null;
  }

  for (let attempt = 0; attempt < 2; attempt += 1) {
    if (attempt > 0) await page.waitForTimeout(msUntilNextStep() + 1_000);
    await typeInto(page, 'input[autocomplete="one-time-code"]', totpNow(seed));
    await click(page, `button:${profile.mfa?.submit ?? 'Sign in'}`);
    // Wait for the SCREEN to answer, not for the network to go quiet. Asking `isVisible` straight
    // after the press samples a React tree that has not unmounted yet, reads a code field that is on
    // its way out as "still asking", and sends the harness round for a second attempt it does not
    // need — which then times out looking for a field on the page it successfully signed in to.
    // Accepted means the field goes away; refused means it stays, with the form's own message.
    const accepted = await field
      .waitFor({ state: 'detached', timeout: 25_000 })
      .then(() => true)
      .catch(() => false);
    if (accepted || !(await field.isVisible().catch(() => false))) return null;
  }
  return 'the authenticator code was refused twice. The seed the harness holds is not the one sealed onto the account.';
}

/**
 * Fills a field and proves the value stuck.
 *
 * The forms are React controlled inputs inside Next.js apps served as HTML first and hydrated
 * after. A `fill` that lands between those two sets the DOM value, and hydration then replaces it
 * with the component's empty state — so the form submits blank, the backend is never called, and
 * the browser simply stays on the sign-in page with no message. That cost a run here, and it reads
 * exactly like a wrong password, so the fix is to read the value back rather than to wait a hopeful
 * number of milliseconds.
 */
async function typeInto(page: Page, selector: string, value: string): Promise<void> {
  const field = page.locator(selector).first();
  await field.waitFor({ state: 'visible', timeout: 20_000 });
  for (let attempt = 0; attempt < 5; attempt += 1) {
    await field.fill(value, { timeout: 20_000 });
    await page.waitForTimeout(250);
    if ((await field.inputValue()) === value) return;
  }
  throw new Error(`${selector} would not keep what was typed into it (the page may not have hydrated)`);
}
