// Fills up the seller persona's SELLING ALLOWANCE FOR TODAY, so that F-082's per-day refusal can be
// walked. Local only, and it refuses to run anywhere else.
//
//   pnpm local-check:sell-day
//
// Why this exists at all. F-082 has two halves and only one of them is one screen away. The
// per-TRADE cap refuses a single price over ₦200,000 and a walk reaches it by typing a big number.
// The per-DAY cap refuses a price that is fine on its own because the seller has already committed
// ₦2,000,000 in the Lagos calendar day (`trades/domain/sellLimit.ts`, owner ruling 2026-11-20), and
// a walk cannot reach it by typing anything: the account has to have SPENT the day's allowance
// first, and the per-trade cap means it takes ten trades to do it. Ten trades through the screens
// is ten long walks of setup in front of one assertion, and a walk that is 95% setup is a walk
// nobody will keep working.
//
// So the day is committed HERE, and the refusal is still proved THERE. What matters is that this
// script does not write a number into the database: every trade it makes is made by asking the
// platform, as the seller, over the same HTTP routes the Sell flow calls —
//
//   POST /v1/files/upload-url + the storage POST + /finalize   the three photos the standard asks for
//   POST /v1/trades                                            the seller's own terms, priced
//   POST /v1/trades/:id/send                                   sent to the buyer persona
//
// — and the total the platform then refuses against is its own `SUM(item_amount_minor)` over those
// trades (`infrastructure/postgres/sellLimit.ts`). Nothing here knows what the limit is: it reads
// `sellLimit` off `POST /v1/trades/preview` before every trade and stops when the platform says
// there is not enough room left for another one. If the owner changes the figures in
// `config/fees.yaml` tomorrow, this still does the right thing and the walk still proves the rule.
//
// What it leaves behind: up to ten AWAITING_ACCEPTANCE trades between the two consumer personas,
// which is exactly what a seller who had really sold that much today would leave behind. They are
// not cancelled afterwards — a cancelled trade stops counting (`status NOT IN (… 'CANCELLED' …)`),
// so cleaning up would undo the very state this creates. They age out of the sum at midnight Lagos.
import { createRequire } from 'node:module';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '../../..');
const BACKEND = path.join(REPO, 'apps/backend-api');
const ENV_FILE = process.env.KOMTRU_BACKEND_ENV ?? path.join(BACKEND, '.env');

const require = createRequire(path.join(BACKEND, 'package.json'));
const { Client } = require('pg');
const { PERSONAS, SAFE_EMAIL_DOMAINS, SAFE_PHONE_PREFIX } = await import(
  pathToFileURL(path.join(HERE, '../src/personas.ts')).href
);

// --- the refusals, the same ones and in the same order as seed-local.mjs ------------------------

if (!existsSync(ENV_FILE)) {
  die(`No ${ENV_FILE}. Run \`pnpm env:backend --force\` in this worktree first.`);
}
const env = {};
for (const line of readFileSync(ENV_FILE, 'utf8').split('\n')) {
  const match = /^([A-Z0-9_]+)=(.*)$/.exec(line);
  if (match) env[match[1]] = match[2].replace(/^["']|["']$/g, '');
}

const LOOPBACK = new Set(['localhost', '127.0.0.1', '::1']);
const directUrl = env.POSTGRES_DIRECT_URL || env.POSTGRES_URL;
if (!directUrl) die('Neither POSTGRES_DIRECT_URL nor POSTGRES_URL is set in the backend env.');
if (!LOOPBACK.has(new URL(directUrl).hostname)) {
  die('Refusing: the backend env names a database that is not on this machine.');
}
if ((env.NODE_ENV ?? 'development') === 'production') die('Refusing: NODE_ENV is production.');

const API = `http://127.0.0.1:${env.PORT ?? '7813'}`;
if (!LOOPBACK.has(new URL(API).hostname)) die(`Refusing: ${API} is not on this machine.`);

const password = process.env.KOMTRU_STAGING_CHECK_PASSWORD ?? env.KOMTRU_STAGING_CHECK_PASSWORD;
if (!password || password.length < 16) {
  die(
    'KOMTRU_STAGING_CHECK_PASSWORD is missing or shorter than 16 characters. It lives in the ' +
      'git-ignored docs/specs/backend-apis.env and is copied in by `pnpm env:backend`.',
  );
}

const seller = personaFor('seller');
const buyer = personaFor('buyer');
for (const persona of [seller, buyer]) {
  const domain = persona.email.toLowerCase().split('@')[1];
  if (!SAFE_EMAIL_DOMAINS.includes(domain) || !persona.phone.startsWith(SAFE_PHONE_PREFIX)) {
    die(
      `Refusing ${persona.id}: a persona must use a ${SAFE_EMAIL_DOMAINS.join(' or ')} address and a ` +
        `${SAFE_PHONE_PREFIX} number.`,
    );
  }
}

const answered = await fetch(`${API}/v1/auth/terms`).catch(() => null);
if (answered === null || !answered.ok) {
  die(`The local API at ${API} did not answer /v1/auth/terms. Start it and the worker first.`);
}

// --- the category the trades are in -------------------------------------------------------------

/**
 * Fashion: three photos and no video (`config/domain/standards.ts`).
 *
 * Electronics asks for four photos AND a video, and a video fixture would be a large binary in the
 * repository for no gain — the same reason `walks.ts` picked Fashion for F-024.
 */
const CATEGORY = 'fashion';
const PHOTOS = ['staging-check-item-1.png', 'staging-check-item-2.png', 'staging-check-item-3.png'];
const SPEC = { brand: 'Local Check', size: 'One size', condition: 'Brand new' };
/** The seller's proof of the item: the target `trade/proof/ProofCapture.tsx` uploads under. */
const PROOF = { category: 'PROOF_OF_DELIVERY', visibility: 'PRIVATE_CASE', contentType: 'image/png' };
/** Ten trades is the most the per-trade cap allows inside the per-day one; eleven would be a bug. */
const CEILING = 12;
/**
 * How much of the day to deliberately LEAVE: half of one trade at the cap.
 *
 * Spending the allowance to exactly zero would still refuse the walk's price, but it would refuse
 * it the way "you may sell nothing more today" refuses everything, and the screen would read "you
 * have ₦0 left today. Try a lower price" — advice that cannot be taken. Leaving a real remainder
 * makes the walk prove the rule it is about: this price is over WHAT IS LEFT, and a smaller one
 * would have gone through.
 */
const LEAVE = (perTradeMinor) => perTradeMinor / 2n;

// Only ever read from, and only for one thing: whether an upload the platform owns has finished.
// There is no consumer route that reports it, and inventing one for a script would be the tail
// wagging the dog — the same call the seeder makes, for the same reason.
const db = new Client({ connectionString: directUrl });
await db.connect();

const made = [];
const token = await sessionFor(seller);
const addressId = await shipsFromAddress(token);

const before = await limitFor(token);
if (before === null) {
  die(
    `${seller.id} has no selling limit, which means it is holding merchant status. This script fills ` +
      'up a CASUAL seller’s day. Run `pnpm local-check:seed --only seller` to put it back, or point ' +
      'this at an account that is not a merchant.',
  );
}
say(
  `${seller.id} may sell ${naira(before.perDayMinor)} today and has ${naira(before.remainingTodayMinor)} left.`,
);

for (let n = 0; n < CEILING; n += 1) {
  const limit = await limitFor(token);
  if (limit === null) die('The seller gained merchant status mid-run. Nothing more was sent.');
  const room = BigInt(limit.remainingTodayMinor);
  const cap = BigInt(limit.perTradeMinor);
  const leave = LEAVE(cap);
  if (room <= leave) {
    say(`${naira(room.toString())} left today, which is the remainder this script aims to leave.`);
    break;
  }
  // At the cap while there is plenty of room, then one smaller trade to land on the remainder.
  const price = room - leave < cap ? room - leave : cap;
  const trade = await sendOne(token, price, addressId, n + 1);
  made.push(trade);
  say(`sent ${trade.code} for ${naira(price.toString())} (${String(made.length)} so far)`);
}

const after = await limitFor(token);
if (after === null) die('The seller gained merchant status mid-run.');
if (BigInt(after.remainingTodayMinor) >= BigInt(after.perTradeMinor)) {
  die(
    `Gave up after ${String(CEILING)} trades with ${naira(after.remainingTodayMinor)} still to spend. ` +
      'Either the limits in config/fees.yaml changed, or the trades are not counting — check ' +
      '`sellingTodayMinor` and whether they were really SENT.',
  );
}

say('');
say(`${seller.id} has ${naira(after.remainingTodayMinor)} of today’s allowance left.`);
say(
  `A trade priced at the per-trade cap, ${naira(after.perTradeMinor)}, is now over what is left — ` +
    'which is the state F-082’s per-day half needs, and the platform’s own arithmetic says so.',
);
say(`${String(made.length)} trade(s) sent this run, all between the two consumer personas.`);

await db.end();

// --- the platform, asked -------------------------------------------------------------------------

/** The registry row, by id, refusing an id the registry does not hold. */
function personaFor(id) {
  const found = PERSONAS.find((persona) => persona.id === id);
  if (found === undefined) die(`There is no "${id}" persona in tools/staging-check/src/personas.ts.`);
  return found;
}

/** A signed-in session, through the real login route. */
async function sessionFor(persona) {
  const response = await api('POST', '/v1/auth/login', {
    identifier: persona.username,
    password,
  });
  if (response.mfaRequired === true) {
    throw new Error(`${persona.id}: login wants a second factor, which this script does not present.`);
  }
  return response.accessToken;
}

async function api(method, pathname, body, token) {
  const response = await fetch(`${API}${pathname}`, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(token === undefined ? {} : { authorization: `Bearer ${token}` }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  const parsed = text === '' ? {} : JSON.parse(text);
  if (!response.ok) {
    throw new Error(
      `${method} ${pathname} answered ${String(response.status)}: ${parsed.title ?? ''} ${parsed.detail ?? text.slice(0, 200)}`.trim(),
    );
  }
  return parsed;
}

/**
 * The seller's own limit, as the Sell screen reads it: `null` for a certified merchant.
 *
 * Asked again before every trade rather than worked out from the last answer, because the number
 * that matters is the PLATFORM's, and the only way to be sure of it is to be told.
 */
async function limitFor(token) {
  const preview = await api(
    'POST',
    '/v1/trades/preview',
    { role: 'SELLER', categoryCode: CATEGORY, itemAmountMinor: '100000' },
    token,
  );
  return preview.sellLimit ?? null;
}

/** Where the seller ships from. F-024's walk saved one; this refuses rather than inventing another. */
async function shipsFromAddress(token) {
  const page = await api('GET', '/v1/me/addresses', undefined, token);
  const first = (page.items ?? page.data ?? [])[0];
  if (first === undefined) {
    die(
      `${seller.id} has no saved address, so it cannot say where an item ships from. Run the F-024 ` +
        'walk first (`pnpm local-check --feature F-024`), which saves one.',
    );
  }
  return first.id;
}

/** One trade: the proof the standard asks for, the seller's terms, and the send that commits them. */
async function sendOne(token, priceMinor, addressId, ordinal) {
  const proofFileIds = [];
  for (const photo of PHOTOS) proofFileIds.push(await uploadProof(token, photo));
  const trade = await api(
    'POST',
    '/v1/trades',
    {
      role: 'SELLER',
      categoryCode: CATEGORY,
      itemAmountMinor: priceMinor.toString(),
      itemSpec: { ...SPEC, colour: `Local check ${String(ordinal)}` },
      addressId,
      proofFileIds,
    },
    token,
  );
  // Until it is sent it is a DRAFT, and a draft never counts towards the day
  // (`sellingTodayMinor`: `status NOT IN ('DRAFT', …)`). Sending it is the commitment.
  const sent = await api('POST', `/v1/trades/${trade.id}/send`, { username: buyer.username }, token);
  if (sent.status === 'DRAFT') {
    throw new Error(`${trade.tradeCode} is still a draft after being sent; it will not count today.`);
  }
  return { id: trade.id, code: trade.tradeCode, status: sent.status };
}

/** One photo through M20, exactly as a client does it: ticket, direct upload, finalize. */
async function uploadProof(token, name) {
  const bytes = readFileSync(path.join(HERE, '../fixtures', name));
  const ticket = await api('POST', '/v1/files/upload-url', PROOF, token);
  const form = new FormData();
  for (const [key, value] of Object.entries(ticket.params)) form.append(key, value);
  form.append('file', new Blob([bytes], { type: 'image/png' }), name);
  const uploaded = await fetch(ticket.uploadUrl, { method: 'POST', body: form });
  if (!uploaded.ok) {
    throw new Error(
      `The storage provider refused ${name} (${String(uploaded.status)}). ${(await uploaded.text()).slice(0, 200)}`,
    );
  }
  await api('POST', `/v1/files/${ticket.fileId}/finalize`, undefined, token);
  // `assertSellerProof` takes only FINISHED uploads, and finishing is the worker's job: it asks the
  // storage provider whether the bytes landed and moves the row to READY. Without this wait the
  // create answers 422 "Proof must be your own finished uploads", which is the platform being
  // right and this script being early.
  await waitFor(
    async () =>
      (await db.query('select upload_state from files.file_records where id = $1', [ticket.fileId])).rows[0]
        ?.upload_state === 'READY',
    `${name} never reconciled to READY. Is the worker running (\`dev:worker\`), and did the upload land?`,
  );
  return ticket.fileId;
}

/** Polls until the predicate is true, or says what did not happen. */
async function waitFor(predicate, message, timeoutMs = 60_000) {
  const until = Date.now() + timeoutMs;
  for (;;) {
    if (await predicate()) return;
    if (Date.now() > until) throw new Error(message);
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
}

// --- saying what happened -------------------------------------------------------------------------

/** Kobo as the screens write it, so the numbers here and the numbers in the record are comparable. */
function naira(minor) {
  const kobo = BigInt(minor);
  const whole = kobo / 100n;
  return `₦${whole.toLocaleString('en-NG')}`;
}

function say(line) {
  process.stdout.write(`${line}\n`);
}

function die(message) {
  process.stderr.write(`commit-sell-day: ${message}\n`);
  process.exit(1);
}
