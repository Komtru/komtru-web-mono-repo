// What a walk is, and the runner that performs one.
//
// A walk is data, as a visual-check walkthrough is: the personas, the deployments, the steps, and —
// the part that makes this a check rather than a screenshot — the assertions. `pnpm visual-check`
// proves a screen looks right against a fixture; this proves a user can do the thing against the
// real backend, which is the sentence FEATURE_MAP.md uses for Done.
//
// Every step names an actor, implicitly or explicitly. One actor is one signed-in persona in one
// browser context on one app, and a walk may have several: the two-party features are only
// provable when the buyer and the seller, or the staff reviewer and the person they restricted, are
// signed in at the same time. The actor also carries the ORIGIN, because the second actor is often
// on a different app — F-052's whole point is that staff act on `staging-ops` and the consumer is
// refused on `staging`.
import { fileURLToPath } from 'node:url';

import type { FrameLocator, Locator, Page } from '@playwright/test';

import { linkMatching, readMessage } from './inbox.ts';
import { acceptSettlement } from './mediation.ts';
import { TEST_CARD, testCardExpiry } from './payments.ts';
import { emailOf, assertSafeRecipient } from './personas.ts';
import { nameMatcher, textMatcher } from './text.ts';
import type { Clock } from './clock.ts';
import { assertSafeUrl, type Environment } from './targets.ts';

/**
 * The three widths this app lays out at, by the breakpoint each starts on.
 *
 * `workspace/viewport.ts`: Tailwind's `md` is 768 and `lg` is 1024, and a window narrower than `md`
 * is a phone. The numbers below are a real device in each band rather than the breakpoint itself.
 */
export const VIEWPORTS = Object.freeze({
  phone: { width: 390, height: 844 },
  tablet: { width: 834, height: 1112 },
  desktop: { width: 1280, height: 900 },
});

export type ViewportName = keyof typeof VIEWPORTS;

/** One action. `as` names it for the record; `actor` says who performs it. */
type Action =
  /** Open a path on the actor's app. Absolute URLs are guarded like everything else. */
  | { go: string }
  | { click: string }
  /** Types into a field. A value that looks like an address or a number is checked against the registry. */
  | { fill: string; value: string }
  /**
   * Picks an option by the words on it. `fill` cannot drive a `<select>`, and the apps use real
   * ones — the state and city of a delivery address, the role on an invitation.
   *
   * By label, never by value: a value is an id the walk would have to know from the database, and
   * a walk that knew that would be asserting against the database rather than against the screen.
   */
  | { select: string; option: string }
  | { waitFor: string }
  /**
   * Attaches a file to a file input, by the name of a fixture in `tools/staging-check/fixtures/`.
   *
   * A walk may only name a file in that directory — no path, no `..` — because a walk that could
   * reach outside it could upload anything on this machine to a deployed app. The fixtures are
   * deliberately obvious placeholders: a Park hub applicant has to attach an ID and a proof of
   * authorization before the platform will let them submit, and the only honest way to walk that
   * gate is to attach something real enough for the upload to succeed and plain enough that a
   * reviewer who opens it can see at once that it is not a person's document.
   */
  | { upload: string; file: string }
  /**
   * Pays the open checkout with the payment provider's own test card (`payments.ts`).
   *
   * The one step that can cost real money if anything above it is wrong, so it is the one step with
   * a guard underneath it that is not in the walk: `guardFunding` has already read the key the
   * platform issued and refused anything that is not a test key, before Paystack Inline was handed
   * it. See `payments.ts` for why that check cannot happen any earlier than this.
   *
   * **No run has ever reached this step.** Funding on staging stops at the eligibility gate before a
   * checkout is ever minted — the seller persona is `CONTACT_VERIFIED` and §6.3 wants the seller
   * `IDENTITY_VERIFIED` before any trade can be funded — so what is written here is the provider's
   * documented checkout and not a flow this harness has watched work. Read the record of F-024
   * before trusting it, and treat the first run that gets this far as the thing that proves it.
   */
  | { pay: 'card' }
  /**
   * Reads what the screen says into a named slot, for a later step to type.
   *
   * There are things one person reads off their own screen and another types into theirs, and a
   * Park handover is nothing but that: the trade code the agent asks for, the seller's drop-off PIN,
   * the buyer's pickup PIN. None of them exists until this run makes it, so no walk can be written
   * with them in it, and the honest way to carry one is the way a person does — read it off the
   * screen that shows it, say it to the person at the counter.
   *
   * The value comes from the APP, never from the database. That is the whole point: reading a PIN
   * out of `park_handover_pins` would prove a walk could type a number, not that the platform ever
   * showed it to the person it belongs to.
   *
   * The slot is shared across the walk's actors, because the people are. The value itself is never
   * written to the record or a log — only the slot's name is.
   */
  | { capture: string; into: string }
  /**
   * The same, but from the ADDRESS BAR: one capture group of a regular expression matched against
   * the page's current URL.
   *
   * It exists because the thing that names a trade on every later screen — its id — is never
   * printed anywhere a `capture` could read it. The trade LIST shows an amount, a counterparty and
   * a status and no code at all, so on a laptop whose database holds every trade every local run
   * has ever made, "the first row that needs an answer" is a coin toss, and the app's own by-code
   * route (`/trades/<code>`, where `/scan` and every shared link land) answers 500 — see F-061's
   * findings. What is left is the URL the buyer is standing on once they have paid, which is the
   * trade's own, and which no other run can have put there.
   */
  | { captureUrl: string; into: string }
  /**
   * Stands still for a moment, and says in `as` what is being waited out.
   *
   * The only honest use is an asynchronous thing the PLATFORM accepted and has not finished, where
   * no screen says when it has. `POST /v1/files/:id/finalize` answers 202 and the worker finishes
   * about a second and a half later; `ProofCapture` returns as soon as the 202 lands, the screen
   * says "3 of 3", and `POST /trades/:id/counter` then refuses proof that is not finished yet. A
   * person filling in a delivery address never notices; this harness gets there in 1.07 seconds and
   * loses the race every time (F-061's findings carry the timings).
   *
   * It asserts nothing and weakens nothing: every gate after it is still the server's. It is NOT a
   * way to make a flaky assertion pass — an assertion that needs a sleep in front of it is waiting
   * for the wrong thing, and `expectText` already waits twenty seconds for the screen.
   */
  | { pause: number }
  /**
   * LOCAL ONLY. Runs one of a dispute's clocks out, then lets the PLATFORM move the case.
   *
   * The one gate in Komtru that cannot be walked in a single run. A dispute reaches a reviewer only
   * when C13's mediation window and M3 D2's evidence window have both closed, and the shortest the
   * two can be configured to is about twenty-five hours — which is why F-035 had an empty queue and
   * no check. See `clock.ts` for what this fakes (a calendar) and what it refuses to fake (the
   * dispute, the sweep, the transition, the decision).
   *
   * It is an ASSERTION as much as an action: it resolves only when the platform's own sweep has
   * genuinely moved the case to `reaches`, and a timeout is a failure.
   */
  | {
      /** Which clock to run out. */
      elapse: 'mediation' | 'evidence';
      /** The trade whose dispute it is, normally a `{{TRADE_ID}}` captured off the workspace URL. */
      onTrade: string;
      /** The status the platform's own sweep must produce. */
      reaches: string;
    }
  /**
   * LOCAL ONLY. The actor ACCEPTS the settlement offer the other party put on the table.
   *
   * The second gate in Komtru that cannot be walked, and for a worse reason than the clocks: there is
   * no button. A return is the agreed note on a full refund (Q10), the only code that writes that note
   * is the backend's `respondToMediation`, and the hook that reaches it — `useRespondToSettlement` —
   * has zero call sites in any app. The buyer can MAKE the offer on Y1; nobody can answer it. So the
   * return track F-033 draws is unreachable through the product, and this step is the admission of it.
   *
   * It fakes the BUTTON and nothing else: the request is sent from the actor's own signed-in page,
   * with the access token the app's own refresh handler issues, to the platform's own route. The
   * decision, the agreed note, the appeal window, the escrow settlement and the buyer's refund are all
   * the platform's. See `mediation.ts`, and the finding in F-033's record — a step like this must
   * never be read as "a user did this".
   *
   * It is an ASSERTION: it resolves only when the platform's own answer says the case reached
   * `DECIDED`, and a refusal is a failure with the platform's words in it.
   */
  | {
      /** The agreed note the open offer must carry, so the walk accepts the offer it meant to. */
      agree: string;
      /** The trade whose case it is, normally a `{{TRADE_ID}}` captured off the workspace URL. */
      onTrade: string;
    }
  /**
   * Resizes this actor's window.
   *
   * Not decoration: a screen can be a different screen at a different width, and a walk that never
   * resizes can only ever report on one of them.
   *
   * It used to be needed for a worse reason, and the reason is worth keeping. `DispatchRoute` drew
   * the phone's own dispatch step below 768px and the ship workspace above it, and the workspace was
   * the only place the Park and logistics choosers existed — so the F-061, F-062 and F-066 walks all
   * widened the window to 834px to reach a chooser, and all three passed. Widening the window is not
   * a thing a seller can do. The branch was deleted on 2026-12-08 and those three walks now pass at
   * 390px; what had looked like a harness convenience was the only visible symptom of two shipped
   * features being unreachable on a phone. **If a walk has to resize to reach a screen at all, that
   * is a finding about the app, not a step.** Resizing to assert a wide LAYOUT — with
   * `expectDesktop`, below — is the legitimate use.
   */
  /**
   * Asserts the screen is laid out for the width it is being shown at.
   *
   * The gap this closes is the reason it exists. Every consumer-app walk runs at 390x844
   * (`run.ts`), so all 44 features marked Done were proven on a phone and NOTHING ever asserted
   * what they look like on a desktop. The result, measured across all 108 routes in December 2026:
   * 79 of them drew a 480px phone column marooned in a 1260px window, and 7 drew a single action
   * as a midnight bar the full width of the monitor. Both had been true for months, under a green
   * check, because the check never opened a wide window.
   *
   * Two mechanical claims, neither of them a matter of taste:
   *
   *   · no painted action is wider than `MAX_ACTION` — a button that spans a desktop window is
   *     not a button, and the reference never draws one (every desktop action it draws sits
   *     inside a panel or a slide-over)
   *   · the content uses the width it was given — if the widest block under `<main>` is still
   *     phone-width while `<main>` is desktop-wide, the screen has no desktop layout at all
   *
   * It REFUSES rather than passes when it cannot measure: no `<main>`, or a window too narrow to
   * be a desktop, is an error. A layout assertion that quietly skipped would be worse than none,
   * because the record would still read "desktop: pass".
   */
  | { expectDesktop: true }
  /**
   * `expectDesktop`'s tablet, and the two measurements are the same two.
   *
   * It exists because the desktop form refuses below 1000px — rightly, since a phone that passed a
   * desktop assertion would be the worst possible record — and that refusal left the tablet
   * unassertable by anything. TX-01 to TX-05 were built on 2026-11-22 and merged, and until this
   * step nothing in the repository had opened them at a tablet's width; F-073's note records the
   * same hole on the visual-check side, where the harness compares tablet screens at 560px and so
   * scores the phone layout.
   *
   * A tablet is where the app's own `md` breakpoint starts, so it is the width at which a
   * two-column layout first has to hold up — and the width at which a layout built only for a
   * desktop falls back to the phone column without anyone noticing.
   */
  | { expectTablet: true }
  /**
   * Asserts two things on the screen are in two COLUMNS, the first entirely to the left of the second, so
   * the frame is a layout and not a long page. Both the width steps above measure the widest block under
   * `<main>`; neither can see whether two panels are side by side, and a layout whose "rail" is simply
   * drawn under the stage passes both.
   *
   * Name one thing from each panel, by its words. With `stacked: true` it asserts the opposite, that the
   * first is NOT left of the second: the control an assertion of this shape needs, because the same words
   * at 390px are what prove the arrangement is something the width bought. It waits for both to be
   * visible, and it fails rather than passing when either is missing.
   *
   * `apart` also asks that the two panels' LEFT edges are at least that many pixels apart. Order alone cannot
   * tell a layout that uses the window from the same columns crowded into a narrow centred strip: DX-38's three
   * evidence panels were drawn inside a 640px reading column on a 1280px desktop, in order and side by side,
   * under a page header that spans the window, so `expectDesktop` and the order both passed it.
   */
  | { expectBeside: string; and: string; stacked?: boolean; apart?: number }
  | { viewport: ViewportName }
  /**
   * Reads a persona's EMAIL, which until 2026-12-05 no check in this repository could do.
   *
   * The personas now carry Mailinator addresses (`personas.ts`), whose public inboxes a browser
   * reads with no account, so a walk can finally assert the thing a user actually waits for: the
   * message arrived, it says what it should, and the link in it goes where it should.
   *
   *   { inbox: 'merchant', subject: 'You have been invited', says: 'Staging Check Logistics' }
   *   { inbox: 'buyer', subject: 'Confirm your email', link: '/verify\\?token=([A-Za-z0-9._-]+)',
   *     into: 'VERIFY_TOKEN' }
   *
   * It WAITS — `within` milliseconds, re-reading the inbox — rather than sampling once, and a
   * message that never lands is a FAILURE with the inbox's actual contents in it, never a skip.
   * `optional: true` on one of these would turn "the platform never sent the email" into a pass,
   * which is the one thing this harness must not do.
   *
   * A match must also be FRESH (`freshFor`, ten minutes by default). Public Mailinator mail lives
   * for hours, so the previous run's copy of the same message is still sitting in the inbox, and
   * accepting it would be a guard satisfied by a stale duplicate.
   *
   * It needs no actor and borrows none: the inbox opens in a page of its own, so the signed-in
   * session on the actor's page is not navigated away from.
   */
  | {
      /** The persona whose inbox to read, by registry id. */
      inbox: string;
      /** Required. The subject to wait for, matched the way `expectText` matches a screen. */
      subject: string;
      /** Optional. The sender, matched the same way. */
      from?: string;
      /** Words the message body must contain. The assertion, when the walk makes one. */
      says?: string;
      /** A regular expression matched against the message's links; its capture group goes to `into`. */
      link?: string;
      /** The slot `link` is carried in, for a later step's `{{SLOT}}`. */
      into?: string;
      /** How long to wait for the message. Default two minutes. */
      within?: number;
      /** How recent the message must be to count as this run's. Default ten minutes. */
      freshFor?: number;
    }
  /** The assertion a user would make: this text is on the screen. */
  | { expectText: string }
  /** The assertion that matters most on a deployed app: this is NOT on the screen (an error, a fallback). */
  | { expectNoText: string }
  | { expectUrl: string }
  /**
   * The state of one switch, by the name a screen reader hears.
   *
   * A settings screen is the one place where "the control is on the screen" proves almost nothing:
   * what a person came to check is which way it is set, and `expectText` cannot see that — the
   * ui-kit draws a switch as a `role="switch"` button whose whole state lives in `aria-checked`,
   * with no text of its own. Without this a walk could only claim the matrix was DRAWN, and the one
   * thing F-046 has to show — the platform kept the change across a reload — would be unassertable.
   */
  | { expectSwitch: string; on: boolean }
  /** A screenshot, filed under the feature. */
  | { shot: string };

export type Step = Action & {
  /** What a user did, for the record. Write one whenever the selector is not self-explanatory. */
  as?: string;
  /**
   * Which signed-in persona performs this step. Defaults to the walk's `persona`.
   *
   * A step may only name a persona the walk signs in — `actorsOf` is the list, and the registry
   * test refuses a walk that points a step at somebody who was never signed in.
   */
  actor?: string;
  /**
   * Skip this step, and say so in the record, when its control is not on the screen.
   *
   * For ONE situation only: a control that legitimately appears on one path and not another, where
   * both paths are a pass. The delivery-address block is the case this exists for — the picker shows
   * the form on an account with no saved address and a chosen address on every run after, and the
   * walk must work on both without a conditional.
   *
   * Never put it on an assertion. A skipped `expectText` would turn a broken screen into a pass,
   * which is the one thing this harness must not do.
   */
  optional?: boolean;
};

export type WalkStatus = 'implemented' | 'stub';

export interface Walk {
  /** `F-016`. One walk per feature; the file name under `docs/staging-check/` is this id. */
  feature: string;
  /** The feature's title in FEATURE_MAP.md. */
  title: string;
  /** A `Target.id`: the deployment the walk's primary persona opens. */
  target: string;
  /** The persona that signs in, or null for a walk that must work signed out. */
  persona: string | null;
  /**
   * Further personas, each signed in in a browser context of its own before the first step.
   *
   * Each one opens the app its registry row names, so a walk can hold a staff session on the
   * console and a consumer session on the app at once and assert that one acted on the other.
   */
  alsoAs?: readonly string[];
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
  /**
   * Steps that run after the walk, pass or fail, to put staging back as it was found.
   *
   * This is not politeness. F-052 restricts a consumer account, and a restriction left in force
   * breaks every walk after it — so the undo runs in a `finally`, its outcome is recorded beside
   * the walk's own steps, and a clean-up that fails turns the whole run red however well the
   * assertions went. A result that says PASS while staging is still broken would be a lie.
   */
  cleanup?: readonly Step[];
  /**
   * What the walk found that a pass does not say.
   *
   * A check that passes is not a check that found nothing. F-052 passes AND the restricted buyer is
   * told only "Please contact support and we will help." after filling in a whole proposal; F-031
   * passes AND no history row names the item. Those belong in the record, which is the thing anybody
   * reads afterwards — a finding left in a code comment is a finding nobody will meet again.
   *
   * One sentence each, in a user's words, about the product and not about the harness.
   */
  findings?: readonly string[];
  /** For a stub, what remains to be done before it can run. */
  blockedBy?: string;
}

/** Every persona a walk signs in, primary first. The order contexts are opened in. */
export function actorsOf(walk: Walk): readonly string[] {
  const names = walk.persona === null ? [] : [walk.persona];
  for (const extra of walk.alsoAs ?? []) if (!names.includes(extra)) names.push(extra);
  return names;
}

export interface StepOutcome {
  index: number;
  description: string;
  ok: boolean;
  detail?: string;
  /** Present when the walk has more than one actor, so the record reads as who did what. */
  actor?: string;
  /** True for a step that ran after the walk, to put staging back. */
  cleanup?: boolean;
  /** True for an `optional` step whose control was not on this run's screen. Not a pass, not a failure. */
  skipped?: boolean;
}

export interface WalkOutcome {
  steps: StepOutcome[];
  shots: string[];
}

const TIMEOUT = 20_000;

/**
 * The widest a painted action is ever drawn. `ui-kit`'s `Button` caps itself at 480px; the slack
 * above that is for a screen that has measured its own panel and asked for `width="full"` inside
 * it. Past this it is a bar across a window, which is the defect, not a design choice.
 */
const MAX_ACTION = 560;

/**
 * Taller than this and the control is a card you click, not an action. A trade row is a painted
 * `<a>` that spans its column on purpose; an action is one line between 12px paddings.
 */
const ACTION_HEIGHT = 56;

/** Below this a window is not a desktop and this assertion is measuring the wrong thing. */
const DESKTOP_MAIN = 1000;

/**
 * The same floor for a tablet. `VIEWPORTS.tablet` is 834px wide and the app's shell takes some of
 * it, so the content area lands in the 700s — above the phone column it must beat, and far enough
 * below `DESKTOP_MAIN` that a phone cannot be mistaken for a tablet.
 */
const TABLET_MAIN = 700;

/** `ScreenColumn`'s 480px, plus slack. Content no wider than this in a desktop window is the phone layout. */
const PHONE_COLUMN = 560;

/** Re-exported: the matchers moved to `text.ts`, and every call site here and in the walks uses these. */
export { nameMatcher, textMatcher } from './text.ts';

/**
 * The steps that make a CLAIM, as against the ones that merely drive the screen.
 *
 * `optional` is refused on these: see `performAll`. An inbox step is one of them — waiting for an
 * email is an assertion that the platform sent it.
 */
export function isAssertion(step: Step): boolean {
  return (
    'expectText' in step ||
    'expectNoText' in step ||
    'expectUrl' in step ||
    'expectSwitch' in step ||
    // Never `optional`: a screen with no layout for the width is exactly what these steps are for,
    // so letting one be skipped would restore the hole they were written to close.
    'expectDesktop' in step ||
    'expectTablet' in step ||
    // A layout claim, like the two above: an `optional` one is a layout nobody is asked to have.
    'expectBeside' in step ||
    'inbox' in step ||
    // `elapse` claims the platform's own sweep moved the case. Letting it be `optional` would turn
    // "the sweep never ran" into a pass, which is the single thing F-035 exists to prove.
    'elapse' in step ||
    // `agree` claims the platform resolved the case on the parties' own agreement. A skipped one
    // would leave every return screen after it looking at a trade with no return, and report a pass.
    'agree' in step
  );
}

export function describeStep(step: Step): string {
  if (step.as !== undefined) return step.as;
  if ('go' in step) return `open ${step.go}`;
  if ('click' in step) return `click ${step.click}`;
  if ('fill' in step) return `fill ${step.fill}`;
  if ('select' in step) return `choose “${step.option}”`;
  if ('waitFor' in step) return `wait for ${step.waitFor}`;
  if ('upload' in step) return `attach ${step.file}`;
  if ('pay' in step) return `pay with the provider’s test card`;
  // The slot's NAME, never its value: a record is read by people who were not in the room.
  if ('capture' in step) return `read ${step.capture} off the screen as {{${step.into}}}`;
  if ('captureUrl' in step) return `read the page's own address as {{${step.into}}}`;
  if ('pause' in step) return `wait ${String(step.pause)}ms`;
  if ('elapse' in step) {
    return `let the ${step.elapse} window run out, and the platform move the case to ${step.reaches}`;
  }
  // Says in the record that no screen did this, because a reader must not take it for one.
  if ('agree' in step) {
    return 'accept the settlement offer through the platform’s own route — no screen in any app can';
  }
  // The subject and the inbox's OWNER, never the address: the local part is the only thing keeping
  // a world-readable inbox private, and a record is a file anybody may read.
  if ('inbox' in step) {
    const carried = step.into === undefined ? '' : `, and carry its link as {{${step.into}}}`;
    return `wait for the “${step.subject}” email to reach ${step.inbox}’s inbox${carried}`;
  }
  if ('viewport' in step) return `use a ${step.viewport}-width window from here on`;
  if ('expectText' in step) return `see “${step.expectText}”`;
  if ('expectNoText' in step) return `do not see “${step.expectNoText}”`;
  if ('expectUrl' in step) return `be on ${step.expectUrl}`;
  if ('expectSwitch' in step) return `see “${step.expectSwitch}” switched ${step.on ? 'on' : 'off'}`;
  if ('expectDesktop' in step || 'expectTablet' in step)
    return 'see a screen laid out for this window, not a phone screen stretched';
  if ('expectBeside' in step) {
    return step.stacked === true
      ? `see “${step.expectBeside}” NOT in a column to the left of “${step.and}”`
      : `see “${step.expectBeside}” in a column to the left of “${step.and}”`;
  }
  return `screenshot ${step.shot}`;
}

/**
 * How a step names the thing on the screen.
 *
 * A bare string is a CSS selector, as it always was. The five prefixes are what a walk should
 * normally use, and they exist because these apps do not put `name` or `id` on their fields: the
 * ui-kit `TextField` renders a `<label htmlFor>` pointing at a React `useId()`, so there is nothing
 * stable to write CSS against. Worse, a walk written against class names would be asserting on the
 * markup rather than on what a user can see, which is the one thing a staging check is for.
 *
 *   label:Agreed price      the field under that label
 *   button:Send invite      the button with that accessible name, exactly
 *   link:Back to your trades
 *   radio:Full refund to the buyer
 *   switch:Email for News from Komtru   a ui-kit `Toggle`, which is role="switch" and not a button
 *
 * `button:` and `link:` match exactly, not by substring. A screen with both "Cancel this request"
 * and "Cancel request" on it is not hypothetical — the trade workspace has exactly that pair, the
 * opener and the confirm — and a substring match would click whichever happened to come first.
 */
export function resolve(page: Page, selector: string): ReturnType<Page['locator']> {
  const split = selector.indexOf(':');
  const kind = split === -1 ? '' : selector.slice(0, split);
  const name = selector.slice(split + 1);
  switch (kind) {
    case 'label':
      return page.getByLabel(nameMatcher(name));
    case 'button':
      return page.getByRole('button', { name: nameMatcher(name) });
    case 'link':
      return page.getByRole('link', { name: nameMatcher(name) });
    case 'radio':
      return page.getByRole('radio', { name: nameMatcher(name) });
    // A ui-kit `Toggle`, which is a `role="switch"` button and so is NOT found by `button:`.
    case 'switch':
      return page.getByRole('switch', { name: nameMatcher(name) });
    default:
      return page.locator(selector);
  }
}

/**
 * The first match a PERSON could see, not the first in the document.
 *
 * The consumer app draws its navigation and its account list more than once — a phone list, a tablet
 * top nav, a desktop sidebar — and hides all but one with CSS. So "Park Agent" matches three elements
 * on Account at 390px and the first two are the copies for windows this one is not. A step written
 * against `.first()` then waits out its timeout on an element that is doing exactly what it should,
 * and the record says the row was not offered when the screenshot beside it plainly shows it.
 *
 * It matters most for a NEGATIVE assertion, where the same trap turns a broken screen into a pass:
 * "do not see X" asked of a permanently hidden duplicate is satisfied while a visible copy of X sits
 * on the screen. That is the one thing this harness must never do, so the filter is here rather than
 * in each walk.
 *
 * `visible` in Playwright's sense — a box, and not `visibility: hidden` — which is why an `sr-only`
 * radio or file input, a one-pixel clipped element kept for the keyboard, still counts.
 */
function firstVisible(locator: ReturnType<Page['locator']>): ReturnType<Page['locator']> {
  return locator.filter({ visible: true }).first();
}

/**
 * Clicks a control that may rename itself while it works.
 *
 * Every action button in these apps carries a busy label — "Continue" becomes "Checking…",
 * "Record decision" becomes "Recording…", "Take this case" becomes "Taking…". Playwright's click is
 * not one atomic act: it resolves the locator, hovers, presses and releases, and re-resolves if the
 * element changes underneath it. So the press lands, React re-renders the button under its busy
 * name, the re-resolution finds no button called "Sign in" any more, and the click waits out its
 * timeout on a control that is doing exactly what was asked of it. That cost this harness a run, and
 * it reported "the two-step screen could not be completed" about a sign-in that had succeeded —
 * the screenshot in the failure record showed the signed-in console behind the error.
 *
 * So the wait and the press are separated. The wait is strict: a control that is not on the screen
 * fails here, loudly, as it must — the first version of this helper forgave any click whose target
 * could not be found, and a run in which the walk never reached the restriction still reported
 * "lift the trade hold — pass", because there was no such button to find. A pass for an undo that
 * never ran is the worst thing this harness could print.
 *
 * Only once the control has been SEEN is a timeout on the press forgiven, and only when the control
 * has since gone from the screen under the name the walk used. Still there means the click genuinely
 * did not happen — a disabled button, something covering it — and the error stands.
 *
 * This leans on a rule the registry test enforces: every implemented walk ASSERTS after it clicks.
 * The claim made here is only "the button was there, and the press made it go", and the step that
 * follows is what says the right thing happened.
 */
export async function click(page: Page, selector: string): Promise<void> {
  const target = clickTarget(page, selector);
  await target.waitFor({ state: 'visible', timeout: TIMEOUT });
  try {
    await target.click({ timeout: TIMEOUT });
  } catch (error) {
    if (!(error instanceof Error) || !/Timeout .* exceeded/.test(error.message)) throw error;
    if ((await resolve(page, selector).count()) > 0) throw error;
  }
}

/**
 * What a person actually presses, which for a radio is not the radio.
 *
 * The ui-kit draws a choice as `OptionCard`: a bordered card with a dot, and the real
 * `<input type="radio">` inside it as `sr-only` — a one-pixel, clipped element kept for the keyboard
 * and the screen reader. A user presses the card, which is the `<label>` wrapped around it.
 * Playwright pressing the input itself waits out its timeout, because the pixel it aims at belongs to
 * the card drawn over it. So for a radio the press goes to the enclosing label, and the input is
 * still what every other step resolves — `resolve` is unchanged, and an assertion about the radio is
 * an assertion about the radio.
 */
function clickTarget(page: Page, selector: string): ReturnType<Page['locator']> {
  const control = firstVisible(resolve(page, selector));
  if (!selector.startsWith('radio:')) return control;
  return control.locator('xpath=ancestor::label[1]').or(control).first();
}

export class MissingCapture extends Error {}

const PLACEHOLDER = /\{\{([A-Z0-9_]+)\}\}/g;

/**
 * Puts captured values into a step's text, and REFUSES rather than leaving a placeholder standing.
 *
 * The refusal is the important half. `expectNoText: 'PIN {{PICKUP_PIN}}'` with nothing captured
 * would be a negative assertion about a string no screen could ever contain — a guaranteed pass
 * that says nothing, which is the one failure mode this harness must not have. So an unknown slot
 * is an error, on the positive and the negative alike.
 */
export function fillIn(text: string, captured: ReadonlyMap<string, string>): string {
  return text.replace(PLACEHOLDER, (_whole, name: string) => {
    const value = captured.get(name);
    if (value === undefined) {
      throw new MissingCapture(
        `This step needs {{${name}}}, and no earlier step captured it. ` +
          `Captured so far: ${[...captured.keys()].join(', ') || 'nothing'}. ` +
          'Add a `capture` step on the screen that shows it, before the step that uses it.',
      );
    }
    return value;
  });
}

/** True when a typed value is something that could be messaged, so it must be a registered persona. */
export const looksAddressable = (value: string): boolean =>
  value.includes('@') || /^\+?\d[\d\s-]{6,}$/.test(value.trim());

/** One signed-in persona, in a context of its own, on the app its registry row names. */
export interface Actor {
  id: string;
  origin: string;
  page: Page;
  /**
   * Which allowlist this actor's navigation is checked against. Defaults to `staging`, so an Actor
   * built without one — every call site that existed before the local environment — is guarded
   * exactly as it was.
   */
  env?: Environment;
  /**
   * The backend this actor's app talks to, origin only (`Target.api`).
   *
   * A walk never calls it: every assertion in this harness is about a screen. The one step that
   * needs it is `agree`, which sends the request a missing button would have sent, and which refuses
   * to run without it rather than guessing a host. Omitted by every caller built before it existed.
   */
  api?: string;
}

export interface RunDeps {
  /** Keyed by persona id. Never empty for a walk with a persona. */
  actors: Readonly<Record<string, Actor>>;
  /** The actor a step uses when it names none. */
  primary: string;
  /** Writes a screenshot of the given actor's page and returns the path recorded in the result. */
  shoot: (name: string, actor: Actor) => Promise<string>;
  /**
   * What `capture` has read off the screen so far, for `{{SLOT}}` in a later step.
   *
   * One map for the whole walk, not one per actor: a PIN is useful precisely because the person who
   * reads it is not the person who types it. Omitted by a caller with no captures, so every runner
   * written before this existed keeps working.
   */
  captured?: Map<string, string>;
  /**
   * A page for reading a persona's public inbox, made on demand and reused.
   *
   * A page of its own, in a context of its own: an actor's page holds a signed-in session that
   * navigating to Mailinator would lose, and Mailinator is not a deployment, so it has no business
   * in `targets.ts`. Omitted by a caller with no inbox step, and an inbox step then fails loudly
   * rather than quietly doing nothing.
   */
  inboxPage?: () => Promise<Page>;
  /**
   * LOCAL ONLY. Runs a dispute's clock out so the platform's own sweep can move the case.
   *
   * Built by `run.ts` on the `local` environment and nowhere else, which is what makes an `elapse`
   * step physically unable to reach a deployment: on staging there is no clock here, and the step
   * fails rather than quietly doing nothing. Omitted by every caller that has no `elapse` step.
   */
  clock?: Clock;
}

export class UnknownActor extends Error {}

export function actorFor(step: Step, deps: RunDeps): Actor {
  const wanted = step.actor ?? deps.primary;
  const actor = deps.actors[wanted];
  if (actor === undefined) {
    throw new UnknownActor(
      `This step is performed by "${wanted}", who is not signed in by this walk. ` +
        `Signed in: ${Object.keys(deps.actors).join(', ') || 'nobody'}. ` +
        'Add the persona to the walk’s `alsoAs` so it gets a browser context of its own.',
    );
  }
  return actor;
}

/**
 * Runs the steps and stops at the first failure.
 *
 * It stops rather than carrying on because the steps are a journey: once "click Continue" has failed,
 * every assertion after it is about a screen the user never reached, and a result listing five
 * failures when one thing broke tells the next reader nothing.
 *
 * Clean-up is the exception and does not run here — `stagingCheck` runs it in a `finally`, so an
 * assertion that fails halfway still hands staging back in the state it borrowed it in.
 */
export async function runWalk(steps: readonly Step[], deps: RunDeps): Promise<WalkOutcome> {
  const outcome: WalkOutcome = { steps: [], shots: [] };
  await performAll(steps, deps, outcome, { stopOnFailure: true, cleanup: false, from: 0 });
  return outcome;
}

/**
 * The clean-up pass: every step is attempted even after one fails.
 *
 * The opposite rule to the walk's, and for the opposite reason. If "lift the restriction" fails,
 * "check it is gone" is still worth knowing, and a second undo after a first one failed may be the
 * thing that saves the next run.
 */
export async function runCleanup(steps: readonly Step[], deps: RunDeps, outcome: WalkOutcome): Promise<void> {
  await performAll(steps, deps, outcome, {
    stopOnFailure: false,
    cleanup: true,
    from: outcome.steps.length,
  });
}

async function performAll(
  steps: readonly Step[],
  deps: RunDeps,
  outcome: WalkOutcome,
  mode: { stopOnFailure: boolean; cleanup: boolean; from: number },
): Promise<void> {
  const multi = Object.keys(deps.actors).length > 1;
  for (const [offset, step] of steps.entries()) {
    const index = mode.from + offset + 1;
    const description = describeStep(step);
    const named = step.actor ?? deps.primary;
    const common = {
      index,
      description,
      ...(multi ? { actor: named } : {}),
      ...(mode.cleanup ? { cleanup: true } : {}),
    };
    try {
      await performStep(step, deps, outcome);
      outcome.steps.push({ ...common, ok: true });
    } catch (error) {
      const reason = error instanceof Error ? error.message.split('\n')[0] : String(error);
      // `optional` forgives a CONTROL that is legitimately not on this path. It may never forgive
      // an assertion: a skipped assertion turns a broken screen — or an email the platform never
      // sent — into a pass, which is the one outcome this harness must not produce. The rule was
      // prose on the `optional` field and is enforced here so that it cannot be forgotten.
      if (step.optional === true && isAssertion(step)) {
        outcome.steps.push({
          ...common,
          ok: false,
          detail: `${reason} — and \`optional\` may not be put on an assertion, so this is a failure`,
        });
        if (mode.stopOnFailure) return;
        continue;
      }
      if (step.optional === true) {
        outcome.steps.push({ ...common, ok: true, skipped: true, detail: 'not on the screen on this run' });
        continue;
      }
      outcome.steps.push({ ...common, ok: false, detail: reason });
      if (mode.stopOnFailure) return;
    }
  }
}

async function performStep(step: Step, deps: RunDeps, outcome: WalkOutcome): Promise<void> {
  const actor = actorFor(step, deps);
  const { page } = actor;
  const captured = deps.captured ?? new Map<string, string>();
  const said = (text: string): string => fillIn(text, captured);
  if ('go' in step) {
    // A path takes `{{SLOT}}` too. `/trades/<code>` is the app's own by-code route — the one `/scan`
    // pushes to — and it is how a walk reaches the trade it just made without guessing which row of
    // a list of fifty is this run's. The list row does not print the code, so no selector could.
    const url = assertSafeUrl(new URL(said(step.go), actor.origin).toString(), actor.env ?? 'staging');
    await page.goto(url.toString(), { waitUntil: 'domcontentloaded', timeout: TIMEOUT });
    await settle(page);
    return;
  }
  if ('click' in step) {
    // Selectors take `{{SLOT}}` too: a trade list has one row per trade this laptop has ever made,
    // and the only thing that tells this run's from the rest is the code it was given.
    await click(page, said(step.click));
    await settle(page);
    return;
  }
  if ('fill' in step) {
    // Substituted FIRST, then checked: a captured value is as much a thing being typed into a
    // deployed app as a literal one, so `assertSafeRecipient` must see what the field will hold.
    const typed = said(step.value);
    const value = looksAddressable(typed) ? assertSafeRecipient(typed) : typed;
    await firstVisible(resolve(page, step.fill)).fill(value, { timeout: TIMEOUT });
    return;
  }
  if ('select' in step) {
    // The city list is fetched after the state is chosen, so the option a walk wants may not be in
    // the DOM yet. Playwright's auto-wait covers the element, not its children.
    const field = firstVisible(resolve(page, step.select));
    await field.waitFor({ state: 'visible', timeout: TIMEOUT });
    // `attached`, NOT the default `visible`: an <option> inside a native <select> has no layout box,
    // so Playwright reports it hidden and a visible-wait can never pass. This wait is here to let an
    // async catalogue arrive — the states list is fetched — so attachment is exactly what to wait for.
    await field
      .locator('option', { hasText: textMatcher(step.option) })
      .first()
      .waitFor({ state: 'attached', timeout: TIMEOUT });
    await field.selectOption({ label: step.option }, { timeout: TIMEOUT });
    return;
  }
  if ('waitFor' in step) {
    await firstVisible(resolve(page, said(step.waitFor))).waitFor({ state: 'visible', timeout: TIMEOUT });
    return;
  }
  if ('upload' in step) {
    // `attached`, not `visible`: the ui-kit's upload box keeps the real `<input type="file">`
    // `sr-only` inside the card a person taps, exactly as it does for a radio, so the input a walk
    // must hand the file to is never visible. `setInputFiles` does not need it to be.
    const field = resolve(page, step.upload).first();
    await field.waitFor({ state: 'attached', timeout: TIMEOUT });
    await field.setInputFiles(fixturePath(step.file), { timeout: TIMEOUT });
    await settle(page);
    return;
  }
  if ('pay' in step) {
    await payWithTestCard(page);
    await settle(page);
    return;
  }
  if ('pause' in step) {
    await page.waitForTimeout(step.pause);
    return;
  }
  if ('elapse' in step) {
    // No clock means this is not a local run. Fail loudly: the alternative is a staging walk that
    // silently skips the step it was written for and still reports a pass.
    if (deps.clock === undefined) {
      throw new Error(
        'This step runs a dispute clock out, which only the local environment can do. ' +
          'Run the check with `--target local`.',
      );
    }
    const tradeId = said(step.onTrade);
    await deps.clock.elapseDispute({ tradeId, clock: step.elapse, reaches: step.reaches });
    return;
  }
  if ('agree' in step) {
    // The same refusal `elapse` makes, for the same reason: on staging this step would reach a
    // deployment's money through a route no screen calls, so it must fail rather than run.
    if ((actor.env ?? 'staging') !== 'local') {
      throw new Error(
        'This step answers a settlement offer through a route no screen calls, which only the local ' +
          'environment may do. Run the check with `--env local`.',
      );
    }
    if (actor.api === undefined) {
      throw new Error(
        `This runner gave ${actor.id} no API origin, and this step cannot guess one. See run.ts.`,
      );
    }
    await acceptSettlement(page, actor.api, { tradeId: said(step.onTrade), note: step.agree });
    return;
  }
  if ('captureUrl' in step) {
    if (deps.captured === undefined) {
      throw new Error('This runner was built without a `captured` map, so no step may capture anything.');
    }
    const found = new RegExp(step.captureUrl).exec(page.url());
    const value = found?.[1];
    if (value === undefined || value === '') {
      throw new Error(
        `The address bar reads ${page.url()}, and /${step.captureUrl}/ finds nothing to carry in it. ` +
          'Either the app did not navigate where this walk expects, or the pattern is wrong.',
      );
    }
    deps.captured.set(step.into, value);
    return;
  }
  if ('capture' in step) {
    // Loud rather than quiet: a capture written into a map nobody reads would make every later
    // `{{SLOT}}` fail with "nothing was captured", which points at the walk instead of the runner.
    if (deps.captured === undefined) {
      throw new Error('This runner was built without a `captured` map, so no step may capture anything.');
    }
    const source = firstVisible(resolve(page, step.capture));
    await source.waitFor({ state: 'visible', timeout: TIMEOUT });
    const text = (await source.innerText({ timeout: TIMEOUT })).trim();
    if (text === '') {
      throw new Error(`${step.capture} is on the screen but has no text, so there is nothing to carry`);
    }
    deps.captured.set(step.into, text);
    return;
  }
  if ('inbox' in step) {
    if (deps.inboxPage === undefined) {
      throw new Error(
        'This runner was built without an inbox reader, so no step may read email. ' +
          'Pass `inboxPage` in RunDeps (see run.ts).',
      );
    }
    const address = emailOf(step.inbox);
    const message = await readMessage(await deps.inboxPage(), address, {
      subject: said(step.subject),
      ...(step.from === undefined ? {} : { from: said(step.from) }),
      ...(step.within === undefined ? {} : { within: step.within }),
      ...(step.freshFor === undefined ? {} : { freshFor: step.freshFor }),
    });
    if (step.says !== undefined) {
      const wanted = said(step.says);
      if (!textMatcher(wanted).test(message.text)) {
        throw new Error(
          `the “${message.subject}” email arrived, and “${wanted}” is not in it. ` +
            'The message is in the inbox if you want to read it.',
        );
      }
    }
    if (step.link !== undefined) {
      if (step.into === undefined || deps.captured === undefined) {
        throw new Error(
          'An inbox step that reads a link must name the slot to carry it in (`into`), and the ' +
            'runner must have been built with a `captured` map.',
        );
      }
      deps.captured.set(step.into, linkMatching(message.links, said(step.link)));
    }
    return;
  }
  if ('viewport' in step) {
    await page.setViewportSize(VIEWPORTS[step.viewport]);
    await settle(page);
    return;
  }
  if ('expectText' in step) {
    await firstVisible(page.getByText(textMatcher(said(step.expectText)))).waitFor({
      state: 'visible',
      timeout: TIMEOUT,
    });
    return;
  }
  if ('expectNoText' in step) {
    // Waits for the words to be gone rather than sampling once. Both readings of a negative
    // assertion have to work: "this error never appears", where nothing matches and the wait returns
    // at once, and "this is no longer here", where a panel is on its way out while react-query
    // refetches behind it. The single sample only served the first, and read a restriction that had
    // just been lifted as a restriction still in force — a clean-up reported as a failure when
    // staging had in fact been handed back.
    const forbidden = said(step.expectNoText);
    try {
      await firstVisible(page.getByText(textMatcher(forbidden))).waitFor({
        state: 'hidden',
        timeout: TIMEOUT,
      });
    } catch {
      throw new Error(`“${forbidden}” is on the screen, and a pass means it is not`);
    }
    return;
  }
  if ('expectUrl' in step) {
    const landed = new URL(page.url());
    // `{{SLOT}}`, like `go` and `click`: the address a walk wants to land on is nearly always a
    // trade's own, and a trade's id is never known until the run that made it captured it. Without
    // this the only assertable addresses are the ones with nothing of this run in them.
    const wanted = new URL(said(step.expectUrl), actor.origin);
    if (landed.host !== wanted.host || landed.pathname !== wanted.pathname) {
      throw new Error(
        `the browser is on ${landed.host}${landed.pathname}, not ${wanted.host}${wanted.pathname}`,
      );
    }
    return;
  }
  if ('expectSwitch' in step) {
    const name = said(step.expectSwitch);
    // By the accessible name, not a class or a position: it is the only handle on a switch that is
    // the same thing the person reading the row sees, and the ui-kit's `label` prop sets it.
    const control = firstVisible(page.getByRole('switch', { name: nameMatcher(name) }));
    await control.waitFor({ state: 'visible', timeout: TIMEOUT });
    const checked = await control.getAttribute('aria-checked');
    if (checked === null) {
      throw new Error(`“${name}” is on the screen but says nothing about its state — no aria-checked`);
    }
    const want = step.on ? 'true' : 'false';
    if (checked !== want) {
      throw new Error(
        `“${name}” is switched ${checked === 'true' ? 'on' : 'off'}, and a pass means it is ` +
          `switched ${step.on ? 'on' : 'off'}`,
      );
    }
    return;
  }
  if ('expectBeside' in step) {
    const first = said(step.expectBeside);
    const second = said(step.and);
    const [a, b] = await Promise.all(
      [first, second].map(async (words) => {
        const target = firstVisible(page.getByText(textMatcher(words)));
        await target.waitFor({ state: 'visible', timeout: TIMEOUT });
        const box = await target.boundingBox();
        if (box === null) throw new Error(`“${words}” is on the screen but has no box to measure`);
        return box;
      }),
    );
    if (a === undefined || b === undefined) throw new Error('could not measure both ends');
    // Entirely left of the other, with a pixel of slack for sub-pixel layout. Two blocks in ONE column share
    // a left edge, so the first one's right edge is always past the second's left: this cannot be passed by
    // stacking.
    const beside = a.x + a.width <= b.x + 1;
    if (step.stacked === true) {
      if (beside) {
        throw new Error(
          `“${first}” is in a column to the left of “${second}”; a pass means they are stacked`,
        );
      }
    } else if (!beside) {
      throw new Error(
        `“${first}” (x ${String(Math.round(a.x))}–${String(Math.round(a.x + a.width))}) is not in a ` +
          `column to the left of “${second}” (from x ${String(Math.round(b.x))}): the two panels are stacked, ` +
          `not side by side`,
      );
    } else if (step.apart !== undefined && b.x - a.x < step.apart) {
      throw new Error(
        `“${first}” and “${second}” are side by side but only ${String(Math.round(b.x - a.x))}px apart, and ` +
          `a pass means at least ${String(step.apart)}px: the panels are crowded into a narrow strip of the window`,
      );
    }
    return;
  }
  if ('expectDesktop' in step || 'expectTablet' in step) {
    const tablet = 'expectTablet' in step;
    const floor = tablet ? TABLET_MAIN : DESKTOP_MAIN;
    const called = tablet ? 'a tablet' : 'a desktop';
    const seen = await page.evaluate((ACTION_HEIGHT: number) => {
      const main = document.querySelector('main');
      if (main === null) return null;
      const painted = [...main.querySelectorAll('button, a')]
        .filter((el) => {
          const style = getComputedStyle(el);
          const box = el.getBoundingClientRect();
          if (box.width < 40 || box.height < 24) return false;
          // Short enough to be an ACTION rather than a clickable card. A trade row is a painted,
          // outlined `<a>` 112px tall and it is MEANT to span the column — flagging it would make
          // this step fail every list in the app. A `.btn-primary` is 12px of padding either side
          // of one line: 44px. Anything half again as tall is a card, and not this step's business.
          if (box.height > ACTION_HEIGHT) return false;
          // A painted action: filled, or drawn with a hairline outline. A bare text link is
          // neither, and a paragraph of them spanning the column is prose, not a control.
          const filled =
            style.backgroundColor !== 'rgba(0, 0, 0, 0)' && style.backgroundColor !== 'transparent';
          const outlined = parseFloat(style.borderTopWidth) >= 1 && style.borderTopStyle !== 'none';
          return filled || outlined;
        })
        .map((el) => ({
          label: (el.textContent ?? '').trim().slice(0, 48),
          width: Math.round(el.getBoundingClientRect().width),
        }))
        .sort((a, b) => b.width - a.width);
      const blocks = [...main.children].map((el) => Math.round(el.getBoundingClientRect().width));
      return {
        mainWidth: Math.round(main.getBoundingClientRect().width),
        content: blocks.length > 0 ? Math.max(...blocks) : 0,
        widest: painted[0] ?? null,
      };
    }, ACTION_HEIGHT);

    if (seen === null) {
      throw new Error('There is no <main> on this screen, so there is no content area to measure');
    }
    if (seen.mainWidth < floor) {
      throw new Error(
        `The content area is ${String(seen.mainWidth)}px, which is not ${called}. Put a ` +
          `{ viewport: '${tablet ? 'tablet' : 'desktop'}' } step before this one — measuring a ` +
          `phone proves nothing here.`,
      );
    }
    if (seen.widest !== null && seen.widest.width > MAX_ACTION) {
      throw new Error(
        `“${seen.widest.label}” is ${String(seen.widest.width)}px wide — a button across the ` +
          `whole window, not a button. The reference never draws an action wider than ` +
          `${String(MAX_ACTION)}px; it puts actions inside a panel.`,
      );
    }
    if (seen.content <= PHONE_COLUMN) {
      throw new Error(
        `The widest thing on this screen is ${String(seen.content)}px inside a ` +
          `${String(seen.mainWidth)}px window — this is the phone layout, centred, with no ` +
          `treatment for ${called}. The screen needs a layout for this width, not a wider margin.`,
      );
    }
    return;
  }
  outcome.shots.push(await deps.shoot(step.shot, actor));
}

/**
 * Types the provider's test card into the checkout the app opened, and answers what it asks next.
 *
 * Paystack Inline draws its checkout in an iframe of its own, so none of this is the app's markup
 * and none of it can be addressed the way the rest of a walk addresses a screen: the fields are
 * named by their own labels inside `checkout.paystack.com`. The PIN and the one-time code are
 * `optional` in the same sense a walk's `optional` step is — the test card is asked for them on one
 * path and not another, and both are a payment that went through.
 *
 * The safety, again, is not here: `guardFunding` has already refused a key that is not a test key,
 * and this function is only ever reached once that has passed.
 *
 * Two first screens, not one. A checkout opened for a payer the provider has never seen asks for a
 * card; one opened for a payer who has paid this integration before offers the card it kept and
 * skips straight to the simulator below. Which of the two a run gets is therefore a fact about the
 * history of that email address, not about the build — so the walk waits for EITHER and carries on,
 * rather than timing out on a card field that was never going to be drawn. The first local run of
 * F-024 failed exactly that way, on a screen the screenshot showed working.
 */
async function payWithTestCard(page: Page): Promise<void> {
  const checkout = page.frameLocator('iframe[src*="paystack"]').first();
  const number = checkout.getByLabel(/card number/i).first();
  const opened = await Promise.any([
    number.waitFor({ state: 'visible', timeout: 60_000 }).then(() => 'card' as const),
    testOutcomes(checkout)
      .waitFor({ state: 'visible', timeout: 60_000 })
      .then(() => 'saved-card' as const),
  ]).catch(() => undefined);
  if (opened === undefined) {
    // The checkout never opened, and the reason is almost always on the screen behind it: the
    // platform refused to issue one and the app is showing its own banner. Reporting the timeout
    // alone would make a product refusal read as a harness fault, and that is the one mistake a
    // failing record must not make — so the screen's own words become the failure.
    //
    // This is not a nicety. The first run of F-024 pressed "Confirm & pay" against a cold API, and
    // the three `expectNoText` steps after it all passed BEFORE the answer arrived — a refusal the
    // screenshot plainly showed, recorded as three clean passes. A negative assertion cannot wait
    // for something that has not happened yet; this can, and does.
    const said = await page
      .locator('[role="alert"]')
      .first()
      .innerText()
      .catch(() => '');
    const words = said.trim().split('\n')[0] ?? '';
    throw new Error(
      words === ''
        ? 'the payment provider’s checkout never opened, and the screen gave no reason'
        : `the payment provider’s checkout never opened. The screen says: ${words}`,
    );
  }
  if (opened === 'card') {
    await number.fill(TEST_CARD.number, { timeout: TIMEOUT });
    const expiry = testCardExpiry();
    await checkout
      .getByLabel(/expiry|valid (thru|until)/i)
      .first()
      .fill(`${expiry.month}${expiry.year}`, { timeout: TIMEOUT });
    await checkout
      .getByLabel(/cvv|security code/i)
      .first()
      .fill(TEST_CARD.cvv, { timeout: TIMEOUT });
    await checkout.getByRole('button', { name: /pay/i }).first().click({ timeout: TIMEOUT });
  }

  await chooseTestOutcome(checkout);

  // What the test card is asked for next, if anything. Each is skipped when its field is not there,
  // never retried: a PIN screen that did not appear is a flow that did not need one.
  for (const [pattern, value] of [
    [/pin/i, TEST_CARD.pin],
    [/otp|one.?time|code/i, TEST_CARD.otp],
  ] as const) {
    const field = checkout.getByLabel(pattern).first();
    const asked = await field
      .waitFor({ state: 'visible', timeout: 15_000 })
      .then(() => true)
      .catch(() => false);
    if (!asked) continue;
    await field.fill(value, { timeout: TIMEOUT });
    await checkout
      .getByRole('button', { name: /continue|authorise|authorize|submit|pay/i })
      .first()
      .click({ timeout: TIMEOUT });
  }
}

/**
 * The provider's test-mode outcome picker, by the sentence it heads itself with.
 *
 * Addressed by its own words rather than by a radio's label because the three choices — Success,
 * Bank Authentication, Declined — are generic enough to appear elsewhere, while this sentence is
 * the provider's and belongs to this screen alone. If the provider rewords it the walk fails with
 * "the checkout never opened", which is the right failure: nobody should be guessing which outcome
 * an unrecognised screen is about to take with money.
 */
const testOutcomes = (checkout: FrameLocator): Locator =>
  checkout.getByText(/test the payment flow/i).first();

/**
 * Answers the provider's test-mode simulator, choosing the successful outcome.
 *
 * In test mode Paystack does not move money; it asks which of its outcomes to pretend. Choosing
 * `Success` is therefore not the walk faking a payment — the payment is simulated either way, by
 * the provider, because the key is a test key and `guardFunding` refused to let it be anything
 * else. What the walk is proving is everything on this side of that: that the platform minted a
 * real checkout for a real trade at the right amount, and that it does the right thing with the
 * provider's answer. `Declined` would prove a different thing and belongs in its own walk.
 *
 * Skipped silently when the screen is not there: a card typed into a fresh checkout can be
 * authorised with a PIN instead, and that is a payment that went through too.
 */
async function chooseTestOutcome(checkout: FrameLocator): Promise<void> {
  const asked = await testOutcomes(checkout)
    .waitFor({ state: 'visible', timeout: 20_000 })
    .then(() => true)
    .catch(() => false);
  if (!asked) return;
  await checkout
    .getByText(/^\s*Success\s*$/)
    .first()
    .click({ timeout: TIMEOUT });
  await checkout
    .getByRole('button', { name: /^pay\b/i })
    .first()
    .click({ timeout: TIMEOUT });
}

export class UnsafeFixture extends Error {}

/**
 * The absolute path of a fixture, refusing anything that is not a plain file name.
 *
 * The one rule: a walk names a file IN `tools/staging-check/fixtures/`, never a path. Everything
 * else on this machine — a real passport scan in Downloads, a `.env`, an SSH key — is a file a
 * deployed app would happily accept if a walk could name it, and the person reading the walk would
 * see only a file name either way. So the guard is here, where it cannot be forgotten, rather than
 * in the review of each walk.
 */
export function fixturePath(file: string): string {
  if (file === '' || file.includes('/') || file.includes('\\') || file.includes('..')) {
    throw new UnsafeFixture(
      `Refusing to upload "${file}": a walk may only name a file in tools/staging-check/fixtures/, ` +
        'not a path. Put the fixture there and name it on its own.',
    );
  }
  return fileURLToPath(new URL(`../fixtures/${file}`, import.meta.url));
}

/** Give the client-side fetches a moment; a deployed app renders its data after hydration. */
async function settle(page: Page): Promise<void> {
  await page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => undefined);
}
