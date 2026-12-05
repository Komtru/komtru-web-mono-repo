// Reading a persona's email, which no check in this repository has ever been able to do.
//
// Until 2026-12-05 every persona was on `komtru.invalid`, which resolves nowhere by design. That
// made the "nobody real is messaged" rule trivially true and made a whole class of assertions
// impossible: a verification link, a one-time code, an invitation, a notification — the platform
// sends them, and no run could say whether any of them arrived, let alone what they said. The
// personas are now on Mailinator (see `SAFE_EMAIL_DOMAIN`), whose public inboxes a browser can read
// with no account and no API key, so this module is what a walk uses to look.
//
// THE COST, SAID PLAINLY. A public Mailinator inbox is world-readable. Anyone who knows the name
// reads the mail in it, and staging sends real email, so a sign-in link for a persona is an account
// takeover for whoever gets there first. The defence is that the names are unguessable — 24 random
// symbols each, committed in `personas.ts` — and the second half of that defence is here:
// `inboxNameFor` opens a persona's inbox and NOTHING else. The harness may not rummage in a
// stranger's mail any more than it may message a real person.
//
// WHAT IT MUST NEVER DO is pass when the mail did not come. Three things in here are only about
// that, and each one has shipped as a bug in this harness before in some other form:
//
//   * it WAITS, re-reading the inbox until the message lands or the clock runs out. A single
//     sample taken before the worker has sent is the "negative assertion that passed before the
//     answer arrived" that cost F-024 a false record.
//   * nothing found is a FAILURE, never a skip, and the error says which inbox was watched, for
//     how long, and what was in it instead.
//   * a match must be FRESH. Public mail survives a few hours, so last run's "Confirm your email"
//     is still sitting there; accepting it would be a guard satisfied by a stale duplicate. The
//     arrival time comes out of the row's own id, exactly, and an age the harness cannot read
//     counts as too old rather than as fine.
import type { Page } from '@playwright/test';

import { PERSONAS, SAFE_EMAIL_DOMAIN } from './personas.ts';
import { textMatcher } from './text.ts';

/**
 * Mailinator's own origin, and the only host this module ever opens.
 *
 * Deliberately NOT in `targets.ts`. That file answers "which deployment may this harness drive",
 * the production refusal lives in it, and an inbox is not a deployment: widening a target allowlist
 * to read mail would mix two questions that must stay apart.
 */
export const INBOX_ORIGIN = 'https://www.mailinator.com';

/** What a walk may match a message on. Named so a test can assert the list is not empty. */
export const MESSAGE_MATCHES: readonly string[] = Object.freeze(['subject', 'from']);

/** How long a walk waits for a message by default. */
export const DEFAULT_WAIT_MS = 120_000;
/**
 * How often it looks again, and why it is not every second.
 *
 * Mailinator sits behind Cloudflare and rate-limits by IP. Measured on 2026-12-05: roughly a dozen
 * loads of the public inbox page within ten minutes earns `Error 1015 — you are being rate limited`
 * and HTTP 429, and every load after that is the Cloudflare page, for several minutes. A poll every
 * five seconds would have spent that budget inside one two-minute wait, and the step would then
 * have reported "the inbox is empty" about a message the platform had sent perfectly well.
 */
export const POLL_MS = 15_000;
/** How long to stand off after Cloudflare says 429, rather than spending the budget on refusals. */
export const RATE_LIMIT_BACKOFF_MS = 60_000;
/**
 * How recently a message must have arrived to count as this run's.
 *
 * Ten minutes is longer than any walk and far shorter than Mailinator's retention, which the FAQ
 * puts at "several hours". So a message from the run before this one cannot satisfy a step, and a
 * platform that genuinely took eight minutes to send still does.
 */
export const DEFAULT_FRESH_MS = 600_000;

export class UnsafeInbox extends Error {}
export class NoSuchMessage extends Error {}
export class NoSuchLink extends Error {}
/**
 * The inbox could not be READ — which is a different failure from the mail not arriving.
 *
 * It has its own class so that the record never says "the platform did not send it" about a run
 * Cloudflare turned away. Confusing a harness fault with a product fault is the mistake that makes
 * a failing record worse than no record.
 */
export class InboxUnavailable extends Error {}

/** Cloudflare's rate-limit page, by the two things that identify it. */
export function isRateLimited(status: number | undefined, body: string): boolean {
  return status === 429 || /Error 1015|you are being rate limited/i.test(body);
}

/** One row of the inbox list: what the list itself shows, before the message is opened. */
export interface InboxRow {
  /** Mailinator's own row id, which is also the message id. */
  id: string;
  from: string;
  subject: string;
  /** Unix seconds, read out of the id. Null when the id was not the shape this expects. */
  arrivedAt: number | null;
}

/** An opened message. `text` is the rendered body as a person would read it. */
export interface InboxMessage extends InboxRow {
  text: string;
  links: readonly string[];
}

export interface MessageWanted {
  /** Required. Matched loosely, the way `expectText` matches a screen. */
  subject: string;
  /** Optional, matched the same way, against the sender column. */
  from?: string;
  /** How long to wait for it to land. */
  within?: number;
  /** How recent it must be to count as this run's. */
  freshFor?: number;
}

/**
 * The inbox name for a persona's address, refusing anything that is not one of ours.
 *
 * Both halves are load-bearing. The domain check keeps the module pointed at the one service whose
 * inboxes are readable at all — asking for `…@komtru.invalid` would wait out its timeout and report
 * a product fault about mail nobody could ever have received. The registry check keeps the harness
 * out of inboxes it does not own: they are public, so nothing but this would stop a walk reading a
 * stranger's mail by typo.
 */
export function inboxNameFor(address: string): string {
  const wanted = address.trim().toLowerCase();
  const [local, domain] = wanted.split('@');
  if (local === undefined || local === '' || domain !== SAFE_EMAIL_DOMAIN) {
    throw new UnsafeInbox(
      `Refusing to open an inbox for ${address.trim()}: only a ${SAFE_EMAIL_DOMAIN} address has one. ` +
        'A persona on the reserved TLD is deliverable nowhere, so there is nothing to read.',
    );
  }
  if (!PERSONAS.some((persona) => persona.email.toLowerCase() === wanted)) {
    throw new UnsafeInbox(
      `Refusing to open the inbox ${wanted}: it is not a persona in tools/staging-check/src/personas.ts. ` +
        'Mailinator inboxes are public, so reading one we do not own is reading somebody else’s mail.',
    );
  }
  return local;
}

/** The public inbox page for a persona's address. */
export function inboxUrlFor(address: string): string {
  return `${INBOX_ORIGIN}/v4/public/inboxes.jsp?to=${encodeURIComponent(inboxNameFor(address))}`;
}

/**
 * When a message arrived, out of the row's own id, or null when the id is not that shape.
 *
 * Mailinator names each row `row_<inbox>-<epoch seconds>-<serial>`. Our inbox names carry hyphens
 * of their own, so only the LAST two segments may be read. This is used instead of the "Received"
 * column because that column is relative prose — "just now", "2 min", "an hour" — and a freshness
 * rule built on parsing prose fails open the day the wording changes.
 */
export function arrivedAtOf(rowId: string): number | null {
  const found = /-(\d{9,11})-\d+$/.exec(rowId);
  const seconds = found?.[1];
  return seconds === undefined ? null : Number(seconds);
}

/** Too old to be this run's — and an age that could not be read counts as too old. */
export function isStale(arrivedAt: number | null, now: number, freshFor: number): boolean {
  if (arrivedAt === null) return true;
  return now - arrivedAt * 1000 > freshFor;
}

/** Whether this row is the message the walk is waiting for. A subject is mandatory. */
export function messageMatches(row: Pick<InboxRow, 'from' | 'subject'>, wanted: MessageWanted): boolean {
  if (wanted.subject.trim() === '') {
    throw new Error(
      'An inbox step must name the subject it is waiting for. Without one it would take whatever ' +
        'happened to be at the top of a public inbox, which asserts nothing.',
    );
  }
  if (!textMatcher(wanted.subject).test(row.subject)) return false;
  if (wanted.from !== undefined && !textMatcher(wanted.from).test(row.from)) return false;
  return true;
}

/**
 * A link out of a message: the first capture group of the first link the pattern matches.
 *
 * It throws rather than returning undefined, for the same reason `fillIn` throws on an
 * unsubstituted slot: a capture that quietly produced nothing would leave a later assertion
 * asserting about the empty string, and pass.
 */
export function linkMatching(links: readonly string[], pattern: string): string {
  if (links.length === 0) {
    throw new NoSuchLink(`This message has no links in it, so /${pattern}/ cannot be carried out of it.`);
  }
  const expression = new RegExp(pattern);
  for (const link of links) {
    const found = expression.exec(link);
    if (found === null) continue;
    // The capture group when the pattern has one, otherwise the WHOLE link — never the matched
    // fragment, which would be a substring of the pattern's own words rather than anything useful.
    return found[1] ?? link;
  }
  throw new NoSuchLink(
    `No link in this message matches /${pattern}/. The message holds: ${links.join(', ')}.`,
  );
}

/**
 * Waits for a message to reach a persona's inbox, opens it, and returns what it says.
 *
 * The page handed in is a page of its own, never an actor's: an actor's page is signed in to the
 * app and navigating it away mid-walk would lose that session, and Mailinator is not a host the
 * target allowlist knows or should know.
 *
 * The wait is a reload loop rather than a wait on a selector. The list is drawn by the page's own
 * AngularJS and does re-render on its own, but a walk must not depend on somebody else's polling
 * to be running; re-opening the page is the one thing that certainly re-reads the inbox.
 *
 * On a timeout the error names the inbox, the wait, and the subjects that WERE there, because the
 * two reasons a message does not arrive — the platform never sent it, and it was sent with
 * different wording — need different answers and look identical from a bare timeout. And there is
 * a THIRD reason, which is not about the product at all: Cloudflare turned the harness away. That
 * one raises `InboxUnavailable`, never `NoSuchMessage`.
 */
export async function readMessage(page: Page, address: string, wanted: MessageWanted): Promise<InboxMessage> {
  const name = inboxNameFor(address);
  const url = inboxUrlFor(address);
  const within = wanted.within ?? DEFAULT_WAIT_MS;
  const freshFor = wanted.freshFor ?? DEFAULT_FRESH_MS;
  // Thrown by `messageMatches` before any network happens, so a walk missing a subject fails in a
  // tenth of a second rather than after a two-minute wait that could never have ended well.
  messageMatches({ from: '', subject: '' }, { ...wanted, subject: wanted.subject });

  const deadline = Date.now() + within;
  let seen: InboxRow[] = [];
  let stale = 0;
  let refused = false;
  for (;;) {
    const response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30_000 });
    // Cloudflare's refusal renders as a perfectly valid page with no rows on it, so without this
    // the step would report "the inbox is empty" — the platform blamed for the harness's own
    // request rate. It is checked before the rows are read for exactly that reason.
    refused = isRateLimited(response?.status(), await page.locator('body').innerText());
    if (refused) {
      if (Date.now() >= deadline) break;
      await page.waitForTimeout(Math.min(RATE_LIMIT_BACKOFF_MS, Math.max(0, deadline - Date.now())));
      continue;
    }
    seen = await readInboxRows(page);
    stale = 0;
    for (const row of seen) {
      if (!messageMatches(row, wanted)) continue;
      if (isStale(row.arrivedAt, Date.now(), freshFor)) {
        stale += 1;
        continue;
      }
      return await openInboxMessage(page, row);
    }
    if (Date.now() >= deadline) break;
    await page.waitForTimeout(Math.min(POLL_MS, Math.max(0, deadline - Date.now())));
  }

  if (refused) {
    throw new InboxUnavailable(
      `Mailinator was still rate-limiting this machine (Cloudflare 1015) when this step gave up after ` +
        `${String(Math.round(within / 1000))}s, so ${name}@${SAFE_EMAIL_DOMAIN} could not be READ. ` +
        'This says NOTHING about whether the platform sent the message. Wait a few minutes and run ' +
        'again, and if it keeps happening, run fewer inbox steps per run rather than polling harder.',
    );
  }

  const also =
    seen.length === 0
      ? 'the inbox is empty'
      : `it holds: ${seen
          .slice(0, 8)
          .map((row) => `“${row.subject}”`)
          .join(', ')}`;
  const aged =
    stale === 0
      ? ''
      : ` ${String(stale)} message(s) DO match and are older than ${String(Math.round(freshFor / 1000))}s, ` +
        'so they are an earlier run’s and cannot stand in for this one.';
  throw new NoSuchMessage(
    `Nothing matching “${wanted.subject}” reached ${name}@${SAFE_EMAIL_DOMAIN} in ` +
      `${String(Math.round(within / 1000))}s — ${also}.${aged}`,
  );
}

/**
 * The inbox list as rows.
 *
 * Exported, with `openInboxMessage`, so that the half of this module that depends on somebody
 * else's markup can be driven against the live service when the markup is in doubt — which is the
 * only way to find out that it changed. They take a page that is already open and so carry no
 * guard of their own; `readMessage` is the guarded entry point and is what a walk uses.
 *
 * `tr[id^="row_"]` and the four cells — icon, From, Subject, Received — are Mailinator's own markup
 * as it stood on 2026-12-05. It is a third party's page and it will change; when it does this
 * selector finds nothing and every inbox step fails with "the inbox is empty", which is a lie about
 * the product. That is the known weakness of reading a service through its UI, and the honest fix
 * when it happens is to re-read the page, not to loosen the matcher.
 */
export async function readInboxRows(page: Page): Promise<InboxRow[]> {
  // Not a `waitFor`: an empty inbox is an ordinary state on every pass but the last, and waiting
  // out a timeout on each poll would make a two-minute wait take twenty.
  const raw = await page.$$eval('tr[id^="row_"]', (rows) =>
    rows.map((row) => ({
      id: row.id,
      cells: [...row.querySelectorAll('td')].map((cell) => (cell.textContent ?? '').trim()),
    })),
  );
  return raw.map((row) => ({
    id: row.id,
    from: row.cells[1] ?? '',
    subject: row.cells[2] ?? '',
    arrivedAt: arrivedAtOf(row.id),
  }));
}

/** Every `http(s)` URL written out in a body, trailing sentence punctuation trimmed off. */
export function urlsIn(text: string): string[] {
  return (text.match(/https?:\/\/[^\s<>"')\]]+/g) ?? []).map((url) => url.replace(/[.,;:]+$/, ''));
}

/**
 * The two panes Mailinator can render a message in, in the order to try them.
 *
 * It matters which: `sendEmail` gives Mailjet a `TextPart` and no `HtmlPart`, so every message this
 * platform sends is PLAIN TEXT, and the HTML pane of a plain-text message can be empty. Reading
 * only the first pane would have failed on the one kind of mail Komtru actually sends.
 */
const BODY_PANES = ['#html_msg_body', '#texthtml_msg_body'] as const;

/** How long to let Mailinator fill the body pane in after the row is clicked. */
const BODY_TIMEOUT_MS = 20_000;

/**
 * Opens a row and reads the body and its links.
 *
 * It POLLS for a non-empty body rather than waiting for the iframe. Both iframes are in the page
 * shell before any message is opened, so `waitFor({ state: 'attached' })` returns instantly and
 * true whether or not the message has rendered — and the first live run against Mailinator read an
 * empty pane and reported "Mailinator rendered no body", about a message that was perfectly there.
 * That is the same mistake as asserting before the answer arrives, caught here only because this
 * one fails instead of passing. An empty body after the whole timeout is a real failure.
 *
 * Links come from the anchors AND from the text. Both are needed: an HTML message carries its links
 * as `href`s, and a plain-text one — which is all this platform sends — carries them as words, and
 * whether Mailinator turns those into anchors is its business, not something to depend on.
 */
export async function openInboxMessage(page: Page, row: InboxRow): Promise<InboxMessage> {
  await page.locator(`tr[id="${row.id}"]`).click({ timeout: 20_000 });
  const deadline = Date.now() + BODY_TIMEOUT_MS;
  for (;;) {
    for (const pane of BODY_PANES) {
      const body = page.frameLocator(pane).locator('body');
      const text = (await body.innerText({ timeout: 2_000 }).catch(() => '')).trim();
      if (text === '') continue;
      const hrefs = await page
        .frameLocator(pane)
        .locator('a[href]')
        .evaluateAll((anchors) => anchors.map((anchor) => anchor.getAttribute('href') ?? ''))
        .catch(() => [] as string[]);
      return { ...row, text, links: [...new Set([...hrefs, ...urlsIn(text)])].filter((l) => l !== '') };
    }
    if (Date.now() >= deadline) break;
    await page.waitForTimeout(500);
  }
  throw new NoSuchMessage(
    `“${row.subject}” is in the inbox, and Mailinator rendered no body for it within ` +
      `${String(Math.round(BODY_TIMEOUT_MS / 1000))}s, so there is nothing to read.`,
  );
}
