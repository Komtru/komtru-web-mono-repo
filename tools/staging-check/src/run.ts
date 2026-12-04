// One run: open a browser, sign every actor in through the real form of the app it uses, perform
// the walk, put staging back, write the record. Everything that can refuse does so before the
// browser starts.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { chromium, type Browser, type BrowserContext } from '@playwright/test';

import { guardFunding, type FundingGuardReport } from './payments.ts';
import { personaFor, type Persona } from './personas.ts';
import { renderRecord, renderSummary, type RecordInput } from './record.ts';
import { signIn } from './signin.ts';
import { assertStagingUrl, targetFor } from './targets.ts';
import { actorsOf, runCleanup, runWalk, type Actor, type RunDeps, type Walk } from './walk.ts';

export const RECORD_DIR = 'docs/staging-check';

/** The consumer app is drawn mobile-first; the reference frame is 340px wide and the app is used on a phone. */
const PHONE = { width: 390, height: 844 };
/** The console and the portal are desktop products: a 390px window hides their tables behind a scroll. */
const DESKTOP = { width: 1280, height: 900 };

export interface RunOptions {
  walk: Walk;
  /** Overrides the PRIMARY actor's app origin. Guarded like any other host. */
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

  // Every refusal that can happen without a browser happens here: an unprovisioned persona, a
  // missing secret, a production host. A run that is going to be refused should cost a tenth of a
  // second, not a page load.
  const names = actorsOf(walk);
  const cast = names.map((name) => {
    const persona = personaFor(name);
    const theirTarget = targetFor(persona.app);
    return {
      persona,
      // The primary actor honours --app; a second actor is on its own app and is never overridden.
      origin: name === walk.persona ? origin : assertStagingUrl(theirTarget.app).origin,
      targetId: persona.app,
    };
  });

  const outDir = path.join(options.outDir ?? RECORD_DIR, walk.feature);
  await mkdir(outDir, { recursive: true });

  const ranAt = new Date().toISOString();
  const browser = await chromium.launch({ headless: options.headed !== true });
  const input: RecordInput = {
    feature: walk.feature,
    title: walk.title,
    proves: walk.proves,
    ...(walk.findings === undefined ? {} : { findings: walk.findings }),
    target: { id: target.id, app: origin, api: target.api },
    persona: describe(cast[0]?.persona),
    cast: cast.slice(1).map((member) => ({
      id: member.persona.id,
      username: member.persona.username,
      email: member.persona.email,
      app: member.origin,
    })),
    ranAt,
    ...(options.commit === undefined ? {} : { commit: options.commit }),
    pass: false,
    steps: [],
    shots: [],
    sideEffects: walk.sideEffects,
  };

  try {
    const actors: Record<string, Actor> = {};
    const contexts: BrowserContext[] = [];
    /**
     * One money guard per page, installed for EVERY actor whether or not its walk funds anything.
     *
     * The same posture as `fixturePath`: the check sits where it cannot be forgotten rather than in
     * the review of each walk, because the walk that starts funding a trade without anybody having
     * thought about it is exactly the walk it has to catch.
     */
    const guards: FundingGuardReport[] = [];
    let shotIndex = 0;
    const shoot = async (name: string, actor: Actor): Promise<string> => {
      shotIndex += 1;
      const file = path.join(outDir, `${String(shotIndex).padStart(2, '0')}-${name}.png`);
      await actor.page.screenshot({ path: file, fullPage: true });
      return file;
    };
    /**
     * The two screenshots taken OUTSIDE a step — the sign-in failure and the failure of the walk —
     * where a picture that will not arrive must not cost the record.
     *
     * `page.screenshot` waits for the page's web fonts, and on a cold deployment that wait has
     * exceeded its own timeout: one run of F-082 ended with "waiting for fonts loaded" thrown out of
     * the failure screenshot, which killed `stagingCheck` before it wrote anything, so a run that had
     * found something real reported only a stack trace. A step's own `shot` is already caught by the
     * runner and recorded as a failed step; these two had nobody to catch them.
     */
    const tryShoot = async (name: string, actor: Actor): Promise<string[]> => {
      try {
        return [await shoot(name, actor)];
      } catch {
        return [];
      }
    };

    for (const member of cast) {
      // A context each, not a page each: two sessions in one context would share cookies and the
      // second sign-in would simply replace the first.
      const context = await browser.newContext({
        viewport: member.targetId === 'app' ? PHONE : DESKTOP,
      });
      contexts.push(context);
      const page = await context.newPage();
      guards.push(guardFunding(page));
      const refused = await signIn(page, member.origin, member.persona, member.targetId);
      if (refused !== null) {
        input.abortedBy = refused;
        input.steps = [
          { index: 0, description: `sign in as ${member.persona.id}`, ok: false, detail: refused },
        ];
        input.shots = await tryShoot('sign-in-failure', {
          id: member.persona.id,
          origin: member.origin,
          page,
        });
        return await finish(input, outDir);
      }
      actors[member.persona.id] = { id: member.persona.id, origin: member.origin, page };
    }

    // A signed-out walk still needs a page to drive. It gets one actor, named for nobody.
    if (cast.length === 0) {
      const context = await browser.newContext({ viewport: target.id === 'app' ? PHONE : DESKTOP });
      contexts.push(context);
      const page = await context.newPage();
      guards.push(guardFunding(page));
      actors['anonymous'] = { id: 'anonymous', origin, page };
    }

    const deps: RunDeps = {
      actors,
      primary: cast[0]?.persona.id ?? 'anonymous',
      shoot,
    };

    const outcome = await runWalk(walk.steps, deps);
    const walkPassed = outcome.steps.length > 0 && outcome.steps.every((step) => step.ok);
    // A failing walk is worth a picture of the screen it failed on, which is the thing a reader wants.
    if (!walkPassed) {
      const failed = outcome.steps.find((step) => !step.ok);
      const where = deps.actors[failed?.actor ?? deps.primary] ?? deps.actors[deps.primary];
      if (where !== undefined) outcome.shots.push(...(await tryShoot('failure', where)));
    }

    // Always, pass or fail: a check that leaves a persona restricted has broken staging for the
    // next run, and a record that says PASS while it did so would be worse than a failure.
    if (walk.cleanup !== undefined && walk.cleanup.length > 0) {
      await runCleanup(walk.cleanup, deps, outcome);
    }

    input.steps = outcome.steps;
    input.shots = outcome.shots;
    // Said in the record whenever money was in play: either the deployment issued a checkout, or the
    // walk meant to pay and never got one. A walk that neither funds nor could fund says nothing.
    const funding = summariseFunding(guards);
    if (funding.seen || funding.declined !== undefined || walk.steps.some((step) => 'pay' in step)) {
      input.funding = funding;
    }
    // A refused key is a failed run however the assertions went, for the same reason a failed
    // clean-up is: the record must not say PASS about a run that was pointed at real money.
    input.pass = walkPassed && outcome.steps.every((step) => step.ok) && funding.refusal === undefined;
    return await finish(input, outDir);
  } finally {
    await browser.close();
  }
}

/** Every actor's guard as one answer: any checkout seen, and the first refusal if there was one. */
export function summariseFunding(guards: readonly FundingGuardReport[]): NonNullable<RecordInput['funding']> {
  const refusal = guards.find((guard) => guard.refusal !== undefined)?.refusal;
  const declined = guards.find((guard) => guard.declined !== undefined)?.declined;
  const seen = guards.some((guard) => guard.seen);
  return {
    seen,
    mode: guards.find((guard) => guard.mode === 'test') === undefined ? 'unknown' : 'test',
    ...(refusal === undefined ? {} : { refusal }),
    ...(declined === undefined ? {} : { declined }),
  };
}

const describe = (persona: Persona | undefined): RecordInput['persona'] =>
  persona === undefined ? null : { id: persona.id, username: persona.username, email: persona.email };

async function finish(input: RecordInput, outDir: string): Promise<RunResult> {
  const record = renderRecord(input);
  const recordPath = path.join(outDir, 'result.md');
  await writeFile(recordPath, record, 'utf8');
  return { pass: input.pass, record, recordPath, summary: renderSummary(input) };
}

export type { Browser };
