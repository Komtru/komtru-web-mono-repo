// One run: open a browser, sign the persona in through the real login form, perform the walk, write
// the record. Everything that can refuse does so before the browser starts.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { chromium, type Browser, type Page } from '@playwright/test';

import { passwordFor, personaFor, type Persona } from './personas.ts';
import { renderRecord, renderSummary, type RecordInput } from './record.ts';
import { assertStagingUrl, targetFor } from './targets.ts';
import { runWalk, type Walk } from './walk.ts';

export const RECORD_DIR = 'docs/staging-check';

/** The consumer app is drawn mobile-first; the reference frame is 340px wide and the app is used on a phone. */
const VIEWPORT = { width: 390, height: 844 };

export interface RunOptions {
  walk: Walk;
  /** Overrides the walk's target app origin. Guarded like any other host. */
  appOrigin?: string;
  outDir?: string;
  commit?: string;
  headed?: boolean;
}

export interface RunResult {
  pass: boolean;
  record: string;
  recordPath: string;
  summary: string;
}

export async function stagingCheck(options: RunOptions): Promise<RunResult> {
  const { walk } = options;
  const target = targetFor(walk.target);
  const origin = assertStagingUrl(options.appOrigin ?? target.app).origin;
  const persona = walk.persona === null ? null : personaFor(walk.persona);
  // Read before the browser opens: a missing secret should fail in a tenth of a second, not after a page load.
  const secret = persona === null ? null : passwordFor(persona);

  const outDir = path.join(options.outDir ?? RECORD_DIR, walk.feature);
  await mkdir(outDir, { recursive: true });

  const ranAt = new Date().toISOString();
  const browser = await chromium.launch({ headless: options.headed !== true });
  const input: RecordInput = {
    feature: walk.feature,
    title: walk.title,
    proves: walk.proves,
    target: { id: target.id, app: origin, api: target.api },
    persona: persona === null ? null : { id: persona.id, username: persona.username, email: persona.email },
    ranAt,
    ...(options.commit === undefined ? {} : { commit: options.commit }),
    pass: false,
    steps: [],
    shots: [],
    sideEffects: walk.sideEffects,
  };

  try {
    const context = await browser.newContext({ viewport: VIEWPORT });
    const page = await context.newPage();
    let shotIndex = 0;
    const shoot = async (name: string): Promise<string> => {
      shotIndex += 1;
      const file = path.join(outDir, `${String(shotIndex).padStart(2, '0')}-${name}.png`);
      await page.screenshot({ path: file, fullPage: true });
      return file;
    };

    if (persona !== null && secret !== null) {
      const signedIn = await signIn(page, origin, persona, secret);
      if (signedIn !== null) {
        input.abortedBy = signedIn;
        input.steps = [{ index: 0, description: `sign in as ${persona.id}`, ok: false, detail: signedIn }];
        return await finish(input, outDir);
      }
    }

    const outcome = await runWalk(walk.steps, { page, origin, shoot });
    input.steps = outcome.steps;
    input.shots = outcome.shots;
    input.pass = outcome.steps.length > 0 && outcome.steps.every((step) => step.ok);
    // A failing walk is worth a picture of the screen it failed on, which is the thing a reader wants.
    if (!input.pass) {
      input.shots = [...input.shots, await shoot('failure')];
    }
    return await finish(input, outDir);
  } finally {
    await browser.close();
  }
}

async function finish(input: RecordInput, outDir: string): Promise<RunResult> {
  const record = renderRecord(input);
  const recordPath = path.join(outDir, 'result.md');
  await writeFile(recordPath, record, 'utf8');
  return { pass: input.pass, record, recordPath, summary: renderSummary(input) };
}

/**
 * Signs in through the login form the user uses. Returns null on success, or the reason as a sentence.
 *
 * Deliberately not a sealed cookie: the whole point of a staging check, against `pnpm visual-check`,
 * is that the session is one the deployed backend issued. If sign-in is broken, that is a finding.
 *
 * The password is passed to `fill` and nowhere else. It is never put in a URL, a log line or the record.
 */
async function signIn(page: Page, origin: string, persona: Persona, secret: string): Promise<string | null> {
  const loginUrl = assertStagingUrl(new URL('/login', origin).toString()).toString();
  try {
    await page.goto(loginUrl, { waitUntil: 'domcontentloaded', timeout: 30_000 });
    await page.locator('input[autocomplete="username"]').first().fill(persona.username, { timeout: 20_000 });
    await page.locator('input[autocomplete="current-password"]').first().fill(secret, { timeout: 20_000 });
    await page
      .getByRole('button', { name: /^log in$/i })
      .first()
      .click({ timeout: 20_000 });
  } catch (error) {
    const reason = error instanceof Error ? error.message.split('\n')[0] : String(error);
    return `The login form at ${loginUrl} could not be filled in: ${reason}`;
  }

  // The app navigates away from /login on success. A failure leaves the form up with its own message.
  await page
    .waitForURL((url) => !url.pathname.startsWith('/login'), { timeout: 30_000 })
    .catch(() => undefined);
  if (new URL(page.url()).pathname.startsWith('/login')) {
    const problem = await page
      .locator('form')
      .first()
      .innerText()
      .then((text) => text.split('\n').find((line) => /couldn|incorrect|wrong|try again|locked/i.test(line)))
      .catch(() => undefined);
    return (
      `Signing in as ${persona.id} (@${persona.username}) left the browser on /login. ` +
      (problem === undefined ? 'The form showed no message.' : `The form said: ${problem}`)
    );
  }
  return null;
}

export type { Browser };
