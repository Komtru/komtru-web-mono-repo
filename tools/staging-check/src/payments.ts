// What a walk is allowed to pay with, and the refusal that keeps it off real money.
//
// This is the `personas.ts` of the funding half. The reasoning is the same and so is the shape: a
// walk that funds a trade drives a payment provider's own checkout, and the one thing standing
// between a staging check and somebody's card being charged is a prefix on a key. So the check is
// code with a test, not a sentence in a runbook, and it runs at the only moment it CAN run.
//
// That moment is late, and the lateness is the point worth understanding before changing anything
// here. The key a walk would pay against is not a constant this repository holds: the platform
// issues it per attempt, in the body of `POST /trades/:code/payment/initiate`, so that rotating it
// on the host lands on the next call without rebuilding a front end
// (`charge.service.ts` → `inline.key`, from `PAYSTACK_PUBLIC_KEY`). There is therefore no way to
// know which mode the deployment is in before asking it for a checkout. What there IS a way to do
// is make sure the answer is read, and refused, BEFORE the app can hand it to Paystack — which is
// why `guardFunding` intercepts the response rather than watching it go by. A listener would fire
// in the same tick as the app's own `onSuccess`, and "we noticed afterwards" is not a guard.
//
// Nothing here is a credential. A Paystack PUBLIC key is published to every browser that opens a
// checkout; the secret key is the backend's alone and never reaches this harness. Even so, the
// guard logs only the key's prefix and its mode, never the key — a value that is safe to publish is
// still not a value a record needs.
import type { Page } from '@playwright/test';

/** The path the platform mints a checkout on. Matched loosely: the client sends the trade's id in it. */
export const INITIATE_PATH = /\/trades\/[^/]+\/payment\/initiate$/;

/** A test-mode Paystack public key. Test mode is the whole permission to drive a checkout. */
export const TEST_KEY_PREFIX = 'pk_test_';
/** A live-mode one. Naming it separately is what lets the refusal say which mistake was made. */
export const LIVE_KEY_PREFIX = 'pk_live_';

/**
 * Paystack's documented test card, and the only card details a walk may ever type.
 *
 * Verbatim from Paystack's "Test payments" documentation: a card number reserved by the provider
 * that exists in test mode and nowhere else. It is here, named, rather than typed into a walk,
 * because a sixteen-digit number inside a step is a number nobody reviewing that step can tell
 * apart from a real one — and the mistake it guards against is not a typo in the digits, it is
 * somebody pasting their own card in to "see if it works".
 *
 * The expiry is computed rather than fixed: Paystack accepts any future date on a test card, and a
 * hardcoded year is a walk that starts failing on a date nobody chose, with a message about an
 * expired card that sends the next reader looking in the wrong place entirely.
 */
export const TEST_CARD = Object.freeze({
  number: '4084084084084081',
  cvv: '408',
  /** The PIN the test card asks for, when the provider's flow asks for one. */
  pin: '0000',
  /** The one-time code the test flow accepts. */
  otp: '123456',
});

/** Two digits for the month and two for the year, always in the future. */
export function testCardExpiry(now: Date = new Date()): { month: string; year: string } {
  return { month: '12', year: String((now.getUTCFullYear() + 2) % 100).padStart(2, '0') };
}

export class UnsafePaymentKey extends Error {}

/**
 * The key a checkout would be opened with, or a refusal naming what is wrong with it.
 *
 * A live key is the one refusal that matters, and it is deliberately not merged with the unknown
 * case: "that is a live key, and a walk would charge a real card" and "that is not a Paystack
 * public key at all" need different things from whoever reads them. The same split `targets.ts`
 * makes between a production host and a host nobody allowlisted, for the same reason.
 */
export function assertTestPaymentKey(key: string): string {
  const value = key.trim();
  if (value.startsWith(TEST_KEY_PREFIX)) return value;
  if (value.startsWith(LIVE_KEY_PREFIX)) {
    throw new UnsafePaymentKey(
      'Refusing to open a checkout: the deployment answered with a LIVE Paystack key ' +
        `(${LIVE_KEY_PREFIX}…). A walk pays with the provider's test card, which exists in test mode ` +
        'and nowhere else, so against a live key the next thing to happen is a real card being charged. ' +
        'Stop, and have the owner check PAYSTACK_PUBLIC_KEY on the staging host.',
    );
  }
  throw new UnsafePaymentKey(
    `Refusing to open a checkout: "${value.slice(0, 8)}…" is not a Paystack public key. ` +
      `A test-mode key begins ${TEST_KEY_PREFIX}. Nothing was paid.`,
  );
}

/** What the guard saw, for the record: the mode, never the key. */
export interface FundingGuardReport {
  /** True once a checkout has been minted by the deployment during this run. */
  seen: boolean;
  /** `test` once a key has been read and accepted. */
  mode: 'test' | 'unknown';
  /** The refusal, when the deployment answered with a key a walk may not pay against. */
  refusal?: string;
  /**
   * The platform's own refusal to issue a checkout at all, as its status and title.
   *
   * Kept apart from `refusal`, which is this harness refusing a key: "the deployment would not let
   * this trade be funded" and "the deployment tried to make us pay against a live key" are opposite
   * facts, and only one of them is an emergency. Without this the record could only say nothing was
   * ever asked for, which is what the first run of F-024 said about a request the platform had
   * answered 403.
   */
  declined?: string;
}

interface InitiateBody {
  inline?: { key?: unknown };
}

/** An RFC 9457 problem, which is what every refusal from this backend is. */
interface Problem {
  title?: unknown;
  detail?: unknown;
}

/** The platform's refusal in its own words, which is the thing worth recording about it. */
async function declinedBy(response: { status: () => number; json: () => Promise<unknown> }): Promise<string> {
  const problem = await response.json().catch(() => undefined);
  const body = (problem ?? {}) as Problem;
  const words = [body.title, body.detail].filter((part): part is string => typeof part === 'string');
  return `${String(response.status())}${words.length === 0 ? '' : ` — ${words.join(': ')}`}`;
}

/**
 * Installs the money guard on one actor's page.
 *
 * Every actor gets one, whether or not its walk funds anything — the same reason `fixturePath` lives
 * in the runner and not in the review of each walk. A walk that starts funding a trade without
 * having thought about it is exactly the walk this has to catch.
 *
 * It intercepts rather than observes: the response is fetched here, read, and only handed to the app
 * once the key has passed. When it has not, the app is given the platform's own answer with the key
 * replaced by a value Paystack Inline cannot open a checkout with, so the walk fails at its next
 * assertion instead of charging anything, and `report.refusal` is what the record says about it.
 */
export function guardFunding(page: Page): FundingGuardReport {
  const report: FundingGuardReport = { seen: false, mode: 'unknown' };
  // `.catch`, not `void`: an un-handled rejection here is a process-level crash, and the one time
  // it fires is the one time it must not. `page.route` rejects when the page has gone, which on
  // this runner means the browser is being closed — so the REAL error, the one that sent the run
  // into its `finally`, is still unwinding when Node kills the process for the rejection and
  // nothing is ever written. One run of F-040 reported "page.route: Target page, context or
  // browser has been closed" and an empty record about a walk that had failed for its own reasons.
  //
  // A page that is still open and refused the route is the opposite case: this page is NOT
  // guarded, which is a refusal to vouch and must turn the run red rather than pass quietly.
  page
    .route(
      (url) => INITIATE_PATH.test(url.pathname),
      async (route) => {
        const response = await route.fetch();
        if (!response.ok()) {
          report.declined = await declinedBy(response);
          await route.fulfill({ response });
          return;
        }
        let body: InitiateBody;
        try {
          body = (await response.json()) as InitiateBody;
        } catch {
          await route.fulfill({ response });
          return;
        }
        const key = typeof body.inline?.key === 'string' ? body.inline.key : '';
        report.seen = true;
        try {
          assertTestPaymentKey(key);
          report.mode = 'test';
          await route.fulfill({ response });
        } catch (error) {
          report.refusal = error instanceof Error ? error.message : String(error);
          // Not `route.abort()`: an aborted request reads to the app as "the network went down", and
          // the screen then says so, which is a lie about what happened. The platform's own answer
          // with an unusable key leaves the app on the funding screen and the reason in the record.
          await route.fulfill({
            response,
            json: { ...body, inline: { ...(body.inline ?? {}), key: 'refused-by-staging-check' } },
          });
        }
      },
    )
    .catch((error: unknown) => {
      if (page.isClosed()) return;
      report.refusal = `the money guard could not be installed on this page: ${
        error instanceof Error ? error.message : String(error)
      }`;
    });
  return report;
}
