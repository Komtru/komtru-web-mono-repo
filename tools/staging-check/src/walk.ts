// What a walk is, and the runner that performs one.
//
// A walk is data, as a visual-check walkthrough is: the persona, the deployment, the steps, and —
// the part that makes this a check rather than a screenshot — the assertions. `pnpm visual-check`
// proves a screen looks right against a fixture; this proves a user can do the thing against the
// real backend, which is the sentence FEATURE_MAP.md uses for Done.
import type { Page } from '@playwright/test';

import { assertSafeRecipient } from './personas.ts';
import { assertStagingUrl } from './targets.ts';

/** One action or one assertion. Order is the walk. */
export type Step =
  /** Open a path on the target app. Absolute URLs are guarded like everything else. */
  | { go: string; as?: string }
  | { click: string; as?: string }
  /** Types into a field. A value that looks like an address or a number is checked against the registry. */
  | { fill: string; value: string; as?: string }
  | { waitFor: string; as?: string }
  /** The assertion a user would make: this text is on the screen. */
  | { expectText: string; as?: string }
  /** The assertion that matters most on a deployed app: this is NOT on the screen (an error, a fallback). */
  | { expectNoText: string; as?: string }
  | { expectUrl: string; as?: string }
  /** A screenshot, filed under the feature. */
  | { shot: string };

export type WalkStatus = 'implemented' | 'stub';

export interface Walk {
  /** `F-016`. One walk per feature; the file name under `docs/staging-check/` is this id. */
  feature: string;
  /** The feature's title in FEATURE_MAP.md. */
  title: string;
  /** A `Target.id`: which deployment the walk opens. */
  target: string;
  /** The persona that signs in, or null for a walk that must work signed out. */
  persona: string | null;
  /** What a pass means, in the one sentence that would satisfy "a user can do the thing in an app". */
  proves: string;
  /**
   * Everything this walk leaves behind or sends on staging. `[]` means a read-only walk: nothing is
   * written and nobody is messaged. Written out even for a stub, because it is the thing to read
   * before anybody runs it.
   */
  sideEffects: readonly string[];
  status: WalkStatus;
  /** Empty for a stub: a stub names what the walk must prove, and does not pretend to prove it. */
  steps: readonly Step[];
  /** For a stub, what remains to be done before it can run. */
  blockedBy?: string;
}

export interface StepOutcome {
  index: number;
  description: string;
  ok: boolean;
  detail?: string;
}

export interface WalkOutcome {
  steps: StepOutcome[];
  shots: string[];
}

const TIMEOUT = 20_000;

export function describeStep(step: Step): string {
  if ('as' in step && step.as !== undefined) return step.as;
  if ('go' in step) return `open ${step.go}`;
  if ('click' in step) return `click ${step.click}`;
  if ('fill' in step) return `fill ${step.fill}`;
  if ('waitFor' in step) return `wait for ${step.waitFor}`;
  if ('expectText' in step) return `see “${step.expectText}”`;
  if ('expectNoText' in step) return `do not see “${step.expectNoText}”`;
  if ('expectUrl' in step) return `be on ${step.expectUrl}`;
  return `screenshot ${step.shot}`;
}

/** True when a typed value is something that could be messaged, so it must be a registered persona. */
export const looksAddressable = (value: string): boolean =>
  value.includes('@') || /^\+?\d[\d\s-]{6,}$/.test(value.trim());

export interface RunDeps {
  page: Page;
  origin: string;
  /** Writes a screenshot and returns the path recorded in the result. */
  shoot: (name: string) => Promise<string>;
}

/**
 * Runs the steps and stops at the first failure.
 *
 * It stops rather than carrying on because the steps are a journey: once "click Continue" has failed,
 * every assertion after it is about a screen the user never reached, and a result listing five
 * failures when one thing broke tells the next reader nothing.
 */
export async function runWalk(steps: readonly Step[], deps: RunDeps): Promise<WalkOutcome> {
  const outcome: WalkOutcome = { steps: [], shots: [] };
  for (const [index, step] of steps.entries()) {
    const description = describeStep(step);
    try {
      await performStep(step, deps, outcome);
      outcome.steps.push({ index: index + 1, description, ok: true });
    } catch (error) {
      const reason = error instanceof Error ? error.message.split('\n')[0] : String(error);
      outcome.steps.push({ index: index + 1, description, ok: false, detail: reason });
      return outcome;
    }
  }
  return outcome;
}

async function performStep(step: Step, deps: RunDeps, outcome: WalkOutcome): Promise<void> {
  const { page } = deps;
  if ('go' in step) {
    const url = assertStagingUrl(new URL(step.go, deps.origin).toString());
    await page.goto(url.toString(), { waitUntil: 'domcontentloaded', timeout: TIMEOUT });
    await settle(page);
    return;
  }
  if ('click' in step) {
    await page.locator(step.click).first().click({ timeout: TIMEOUT });
    await settle(page);
    return;
  }
  if ('fill' in step) {
    const value = looksAddressable(step.value) ? assertSafeRecipient(step.value) : step.value;
    await page.locator(step.fill).first().fill(value, { timeout: TIMEOUT });
    return;
  }
  if ('waitFor' in step) {
    await page.locator(step.waitFor).first().waitFor({ state: 'visible', timeout: TIMEOUT });
    return;
  }
  if ('expectText' in step) {
    await page
      .getByText(step.expectText, { exact: false })
      .first()
      .waitFor({ state: 'visible', timeout: TIMEOUT });
    return;
  }
  if ('expectNoText' in step) {
    const found = await page
      .getByText(step.expectNoText, { exact: false })
      .first()
      .isVisible()
      .catch(() => false);
    if (found) throw new Error(`“${step.expectNoText}” is on the screen, and a pass means it is not`);
    return;
  }
  if ('expectUrl' in step) {
    const landed = new URL(page.url());
    const wanted = new URL(step.expectUrl, deps.origin);
    if (landed.host !== wanted.host || landed.pathname !== wanted.pathname) {
      throw new Error(
        `the browser is on ${landed.host}${landed.pathname}, not ${wanted.host}${wanted.pathname}`,
      );
    }
    return;
  }
  outcome.shots.push(await deps.shoot(step.shot));
}

/** Give the client-side fetches a moment; a deployed app renders its data after hydration. */
async function settle(page: Page): Promise<void> {
  await page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => undefined);
}
