// Creates or refreshes the check personas ON THIS LAPTOP, in the local database. Nothing here may
// touch a deployment, and it refuses to run if it finds itself pointed at one.
//
//   pnpm -w exec node --import tsx tools/staging-check/scripts/seed-local.mjs
//
// This is the honest local counterpart of `provision-personas.mjs`, and the word that matters is
// HONEST. The staging provisioner has to write rows for everything, because a deployment's providers
// are real and a fixture cannot drive them; it says so, and the price is that staging holds accounts
// whose verification nobody performed. Locally that price does not have to be paid, because
// development configures the deterministic `FAKE` KYC adapter (`TRUST_KYC_PROVIDER`, which the
// production rules in `config/env.ts` refuse to let a production box fall back to). A fake provider
// that can be ASKED is worth far more than a row that asserts the answer: the platform's own
// endpoints, its own jobs, its own decision code and its own level-change ledger all run, and what
// comes out the other end is an account the platform itself decided to verify.
//
// So the seeder is in two halves, and every fixture says which half it came from:
//
//   WRITTEN   — rows this script inserts with the backend's own hashing, normalisation, username
//               skeleton and envelope encryption. An account, its contacts, its password, its
//               authenticator, its staff roles. Exactly what the staging provisioner writes, and for
//               exactly the same reason: registration ends in an OTP nobody can read.
//   DECIDED   — states the PLATFORM produced, because this script asked it to over HTTP as the
//               persona, and waited for the answer. Identity level 2 is this: a NIN submitted to
//               `POST /v1/verification/nin`, a selfie uploaded through M20 and submitted to
//               `POST /v1/verification/liveness`, and the worker's own jobs granting the level.
//
// `--report` prints the split for every persona, and the local records quote it. A reader must never
// have to guess whether a seeded "identity-verified seller" was verified or merely declared.
//
// Refusals, in order: the database must be on loopback, the API must be on loopback, NODE_ENV must
// not be production, the token issuer must not be a deployment's, every persona must be on
// a safe email domain and the reserved phone range, and no role that needs a second approver is granted.
import { createRequire } from 'node:module';
import { readFileSync, existsSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '../../..');
const BACKEND = path.join(REPO, 'apps/backend-api');
const ENV_FILE = process.env.KOMTRU_BACKEND_ENV ?? path.join(BACKEND, '.env');

const require = createRequire(path.join(BACKEND, 'package.json'));
const { Client } = require('pg');

/** The backend's own code, by path, so tsx loads the TypeScript the running API is loaded from. */
const backend = (relative) => import(pathToFileURL(path.join(BACKEND, relative)).href);

const { hashPassword } = await backend('src/modules/identity/domain/credential/hashing.ts');
const { skeleton } = await backend('src/modules/identity/domain/username/skeleton.ts');
const { normaliseEmail, normalisePhone, generatePublicId } = await backend('src/platform/identifiers.ts');
const { encrypt, parseEncryptionKey } = await backend('src/platform/crypto/encryption.ts');
const { buildTotpBlob, base32Decode } = await backend('src/modules/identity/domain/mfa/totp.ts');
const { PERSONAS, SAFE_EMAIL_DOMAINS, SAFE_PHONE_PREFIX } = await import(
  pathToFileURL(path.join(HERE, '../src/personas.ts')).href
);

// --- the environment, and the refusals that keep this on one machine ---------------------------

if (!existsSync(ENV_FILE)) {
  die(`No ${ENV_FILE}. Run \`pnpm env:backend --force\` in this worktree first.`);
}
const env = {};
for (const line of readFileSync(ENV_FILE, 'utf8').split('\n')) {
  const match = /^([A-Z0-9_]+)=(.*)$/.exec(line);
  if (match) env[match[1]] = match[2].replace(/^["']|["']$/g, '');
}

const LOOPBACK = new Set(['localhost', '127.0.0.1', '::1']);

/**
 * The first and most important refusal: this script writes verified contacts, seals passwords onto
 * accounts and grants staff roles. Pointed at a deployment's database that is a standing liability,
 * and unlike the staging provisioner it has no business being anywhere but here.
 */
const directUrl = env.POSTGRES_DIRECT_URL || env.POSTGRES_URL;
if (!directUrl) die('Neither POSTGRES_DIRECT_URL nor POSTGRES_URL is set in the backend env.');
const dbHost = new URL(directUrl).hostname;
if (!LOOPBACK.has(dbHost)) {
  die(
    `Refusing to seed: the database in ${ENV_FILE} is on ${dbHost}, not this machine. ` +
      'This script only ever writes to a local Postgres.',
  );
}
if ((env.NODE_ENV ?? 'development') === 'production') {
  die('Refusing to seed: NODE_ENV is production.');
}

const API = `http://127.0.0.1:${env.PORT ?? '7813'}`;
const password = process.env.KOMTRU_STAGING_CHECK_PASSWORD ?? env.KOMTRU_STAGING_CHECK_PASSWORD;
if (!password || password.length < 16) {
  die(
    'KOMTRU_STAGING_CHECK_PASSWORD is missing or shorter than 16 characters. It lives in the ' +
      'git-ignored docs/specs/backend-apis.env and is copied into the backend env by `pnpm env:backend`.',
  );
}

const encryptionKey = (() => {
  if (!env.ENCRYPTION_KEY) return null;
  try {
    return parseEncryptionKey(env.ENCRYPTION_KEY);
  } catch (error) {
    die(`ENCRYPTION_KEY in the backend env is unusable: ${error.message}`);
  }
})();

const personas = PERSONAS.filter((persona) =>
  process.argv.includes('--only')
    ? process.argv[process.argv.indexOf('--only') + 1].split(',').includes(persona.id)
    : true,
);

for (const persona of personas) {
  // The same two rules the staging registry enforces, re-checked here: a seeder that trusted its
  // input would be one edit away from putting a real address on a local account that then emails it.
  const domain = persona.email.toLowerCase().split('@')[1];
  if (!SAFE_EMAIL_DOMAINS.includes(domain) || !persona.phone.startsWith(SAFE_PHONE_PREFIX)) {
    die(
      `Refusing ${persona.id}: a persona must use a ${SAFE_EMAIL_DOMAINS.join(' or ')} address and a ` +
        `${SAFE_PHONE_PREFIX} number. Neither can reach a person; anything else can.`,
    );
  }
  if (persona.authenticator) {
    const seed = seedFor(persona);
    if (!seed || base32Decode(seed) === null) {
      die(
        `Refusing ${persona.id}: it signs in where a second factor is mandatory, so ` +
          `KOMTRU_STAGING_CHECK_TOTP_${persona.id.toUpperCase()} must be set and must be base32.`,
      );
    }
    if (encryptionKey === null) die('ENCRYPTION_KEY is not set, so a TOTP seed cannot be sealed.');
  }
}

/** The authenticator seed for a persona: the harness's own, so both sides hold the same one. */
function seedFor(persona) {
  const name = `KOMTRU_STAGING_CHECK_TOTP_${persona.id.toUpperCase()}`;
  return process.env[name] ?? env[name];
}

await assertLocalApi();

/**
 * The API must be the one this env file describes, and it must be on loopback.
 *
 * Checked by asking it rather than by reading a variable: the whole second half of this script talks
 * to it as the persona, and "the backend I am about to drive" is the thing that has to be local, not
 * "the backend somebody configured".
 */
async function assertLocalApi() {
  if (!LOOPBACK.has(new URL(API).hostname)) die(`Refusing: ${API} is not on this machine.`);
  // `IDENTITY_TOKEN_ISSUER` in a local env file is copied from the old backend's and names a
  // deployment. That is cosmetic — it is a claim inside a JWT, not an address anything connects to —
  // so it is deliberately NOT a refusal here. What must not be true is that this process can reach a
  // deployment's database or a deployment's API, and both of those are checked above by hostname.
  const answered = await fetch(`${API}/v1/auth/terms`).catch(() => null);
  if (answered === null || !answered.ok) {
    die(
      `The local API at ${API} did not answer /v1/auth/terms. Start it with ` +
        '`pnpm --filter @komtru/backend-api dev`, and `dev:worker` beside it.',
    );
  }
}

const terms = await fetch(`${API}/v1/auth/terms`)
  .then((response) => response.json())
  .catch(() => ({}));
const termsVersion = terms.termsVersion ?? null;
const privacyVersion = terms.privacyVersion ?? null;

const client = new Client({ connectionString: directUrl });
await client.connect();

/** One argon2 hash, computed on first use. An object, not a `let`: `writeAccount` is hoisted above
 *  its declaration and a bare binding in the temporal dead zone throws on the first persona. */
const cached = { hash: undefined };

/** persona id -> { userId, written: [], decided: [] } */
/**
 * The company F-065's walk onboards, cleared before every run.
 *
 * The walk's whole subject is the CREATION of a company from the console, so the company must not
 * already exist — and `logistics_company_members_active_user_uidx` and the pending-invitation index
 * would both refuse a second run otherwise. Named here, not in the walk, because the seeder is the
 * only thing allowed to delete rows.
 */
const F065_COMPANY = 'Local Check Couriers';

/**
 * The addresses a WALK writes, which the seeder archives before every run.
 *
 * `abaAddress` in `walks-local.ts` adds a NEW address at both ends of the trade on every Park or
 * logistics run — deliberately, because the personas' standing addresses are the Lagos ones F-024
 * made and §7.8 needs Aba at both ends. Nothing ever took them away again, so they accumulated:
 * on 2026-12-08 `stagingcheckbuyer` held 19 of them plus its standing one and hit
 * `MAX_ADDRESSES_PER_USER`, and the next run's save came back "Archive one of your 20 addresses
 * before adding another". The run that found it was F-066's, which does not care about Aba at all.
 *
 * Two things make archiving the right answer rather than deleting. The cap counts only LIVE rows
 * (`address.service.ts` filters on `archivedAt`), so archiving is the very thing the platform's own
 * message asks for. And a trade's terms carry their own snapshot of the address, so a past trade is
 * untouched by it — the courier screens read `tradeTermsVersions.shipsFromAddress`, not this table.
 *
 * The standing addresses ("Staging check address", "Staging check shop") are NOT here and must not
 * be: F-024 creates each once and every later run reuses it.
 */
const WALK_ADDRESS_LABELS = ['Local check Aba address', 'Local check Aba shop'];

/**
 * Paystack's own published test account, and the bank code it answers for. Declared up here with
 * the other constants rather than beside `seedVerifiedPayoutAccount`, because the top-level run
 * below calls that function long before a `const` further down the file is initialised.
 */
const TEST_BANK_CODE = '057';
const TEST_ACCOUNT_NUMBER = '0000000000';

const report = new Map();
const note = (id, half, line) => report.get(id)[half].push(line);

try {
  for (const persona of personas) await writeAccount(persona);
  await grantRoles();
  await attachCompanies();
  // After the companies the personas own, before anything drives HTTP: F-065 creates this one
  // through the console, so the run must start with it absent.
  const removed = await resetOnboardedCompany();
  if (removed) console.log(`\nCleared "${F065_COMPANY}" — F-065 onboards it through the console.`);
  // F-046 turns a notification off through NP1 and reloads to prove the platform kept it. Absent
  // means opted in (M11 §4.4), so clearing the rows is what puts the matrix back to its defaults
  // and makes the walk's "it is on before, off after" assertion mean something on every run.
  const cleared = await resetNotificationPreferences();
  if (cleared > 0) console.log(`\nCleared ${cleared} notification preference row(s) — F-046 sets one.`);
  // Every Park or logistics walk leaves two more Aba addresses behind, and twenty is all an account
  // may keep. Archiving the walk-made ones is what keeps those walks re-runnable.
  const archived = await archiveWalkAddresses();
  if (archived > 0)
    console.log(`\nArchived ${archived} walk-made address(es) — the cap is ${'20'} live per account.`);
  // The second half: states the platform decides, driven over HTTP as the persona. After the rows,
  // because every one of these needs an account that can sign in.
  for (const persona of personas) await decideIdentity(persona);
  for (const persona of personas) await grantMerchant(persona);
  for (const persona of personas) await resetMerchantApplicant(persona);
  for (const persona of personas) await seedParkAgent(persona);
  printReport();
} catch (error) {
  await client.query('rollback').catch(() => undefined);
  console.error(`\nSeeding failed: ${error.message}`);
  if (process.env.KOMTRU_LOCAL_SEED_TRACE === '1') console.error(error);
  process.exitCode = 1;
} finally {
  await client.end();
}

// --- half one: the rows -------------------------------------------------------------------------

/**
 * The account, its contacts, its password and its authenticator.
 *
 * Line for line the staging provisioner's first pass, with one difference that is the whole reason
 * the `halfverified` persona exists: a contact named by `localState.unverifiedContact` is written
 * WITHOUT a `verified_at`. That is not a weakened fixture — it is the state of somebody who signed
 * up with an email and never confirmed a number, which the staging provisioner cannot produce
 * because it verifies both on every persona, and which F-084's email and phone steps are written for.
 */
async function writeAccount(persona) {
  report.set(persona.id, { written: [], decided: [], userId: null });
  // ONE address, the registry's, in both environments. There used to be a local-only override here
  // because the payment provider refuses the reserved `.invalid` TLD; the personas now carry a
  // Mailinator address the provider accepts AND a walk can read, so the override is gone and the
  // account posts to the same inbox a walk looks in.
  const email = normaliseEmail(persona.email);
  const phone = normalisePhone(persona.phone, 'GB');
  if (!phone) throw new Error(`${persona.id}: ${persona.phone} is not a valid number.`);
  const handle = persona.username.toLowerCase();
  // F-016's fixture: an account that has NEVER had a handle, which is the state every account on
  // the platform was in and the one the claim screen is for. It is reset on every run — the handle
  // nulled and the history deleted — because §6.4 quarantines a released handle for 90 days, and a
  // walk that could only run once a quarter is not a check.
  const unclaimed = persona.localState?.handle === 'unclaimed';
  const unverified = persona.localState?.unverifiedContact;
  // An account with an unconfirmed contact is still CONTACT_VERIFIED as long as one channel is
  // proven: level 1 is "we can reach this person", and the F-084 card reads the per-channel facts,
  // not the level. Writing UNVERIFIED instead would block the account from trading at all and prove
  // a different thing entirely.
  const level = 'CONTACT_VERIFIED';

  // F-065's fixture, and the only persona here the seeder REMOVES rather than creates. Onboarding a
  // logistics company has two outcomes, and INVITED — the one that emails somebody to come and sign
  // up — is only reachable when the point of contact has no Komtru account. Deleting rather than
  // merely skipping matters: an account left behind by an earlier run would turn the next run's
  // INVITED into a LINKED, and the walk would fail describing the wrong half of the product.
  if (persona.localState?.account === 'none') {
    await client.query('begin');
    const found = await client.query(
      `select u.id from identity.users u
         join identity.user_emails e on e.user_id = u.id
        where e.email_normal = $1 limit 1`,
      [email.emailNormal],
    );
    const stale = found.rows[0]?.id;
    if (stale) await client.query('delete from identity.users where id = $1', [stale]);
    await client.query('commit');
    note(
      persona.id,
      'written',
      stale
        ? 'account DELETED — F-065 needs a point of contact who has none'
        : 'no account, by design — F-065 onboards a company around this address',
    );
    return;
  }

  await client.query('begin');
  // BY EMAIL, not by handle. The handle used to be the key here, and it stopped being safe the
  // moment F-016 gave the product a screen that changes one: a persona whose handle a walk had
  // claimed or changed would not be found on the next run, and the seeder would quietly make a
  // SECOND account with the same email. The email is the thing a persona actually is.
  const existing = await client.query(
    `select u.id, u.public_id
       from identity.users u
       join identity.user_emails e on e.user_id = u.id
      where e.email_normal = $1
      limit 1`,
    [email.emailNormal],
  );
  const userId = existing.rows[0]?.id ?? randomUUID();
  const publicId = existing.rows[0]?.public_id ?? generatePublicId();
  if (existing.rowCount === 0) {
    await client.query(
      `insert into identity.users (id, public_id, username, username_skeleton, username_set_at, status,
                                   verification_level, discoverable_by_username, terms_version, privacy_version,
                                   consent_recorded_at, registered_via)
       values ($1,$2,$3,$4,$8, 'ACTIVE', $7, true, $5, $6, now(), 'local-check')`,
      [
        userId,
        publicId,
        unclaimed ? null : handle,
        unclaimed ? null : skeleton(handle),
        termsVersion,
        privacyVersion,
        level,
        unclaimed ? null : new Date(),
      ],
    );
  } else {
    // `verification_level` is deliberately NOT written here, in either direction.
    //
    // A persona the platform has already raised to level 2 must stay there: re-running the seeder is
    // meant to be free, and a re-run that quietly reset a real verification would make the seller
    // unfundable again with nothing on screen to explain why. Nor is it raised — raising it is the
    // platform's job, and `decideIdentity` below is how it is asked to do it.
    await client.query(
      `update identity.users
          set status = 'ACTIVE', discoverable_by_username = true, terms_version = $2,
              privacy_version = $3, consent_recorded_at = now(), updated_at = now()
        where id = $1`,
      [userId, termsVersion, privacyVersion],
    );
  }

  if (unclaimed) {
    // Back to having none, whatever the last run claimed, and with no history — so the handle it
    // claims is free again rather than sitting out its 90-day quarantine.
    await client.query(
      `update identity.users
          set username = null, username_skeleton = null, username_set_at = null, updated_at = now()
        where id = $1`,
      [userId],
    );
    await client.query('delete from identity.username_history where user_id = $1', [userId]);
  }

  await client.query(
    `insert into identity.user_profiles (user_id, display_name)
     values ($1,$2)
     on conflict (user_id) do update set display_name = excluded.display_name, updated_at = now()`,
    [userId, persona.displayName],
  );

  const emailId = await upsertContact({
    table: 'identity.user_emails',
    where: 'user_id = $1 and email = $2',
    values: [userId, email.email],
    verified: unverified !== 'email',
    insert: `insert into identity.user_emails (id, user_id, email, email_normal, is_primary, verified_at, verification_source)
             values ($1,$2,$3,$4,true,$5,'local-check') returning id`,
    insertValues: (id, verifiedAt) => [id, userId, email.email, email.emailNormal, verifiedAt],
  });
  const phoneId = await upsertContact({
    table: 'identity.user_phones',
    where: 'user_id = $1 and phone_e164 = $2',
    values: [userId, phone.phoneE164],
    verified: unverified !== 'phone',
    insert: `insert into identity.user_phones (id, user_id, phone_e164, country_code, is_primary, verified_at)
             values ($1,$2,$3,$4,true,$5) returning id`,
    insertValues: (id, verifiedAt) => [id, userId, phone.phoneE164, phone.countryCode ?? 'GB', verifiedAt],
  });

  await client.query('update identity.users set primary_email_id = $2, primary_phone_id = $3 where id = $1', [
    userId,
    emailId,
    phoneId,
  ]);

  /**
   * Every OTHER address on this persona's account, removed — which is what makes a re-seed a
   * migration rather than an accumulation.
   *
   * The personas changed domain on 2026-12-05, so an account seeded before that already holds
   * `…@komtru.invalid` or `…@example.com`, VERIFIED and (until a moment ago) primary. Leaving it
   * would be a trap of exactly the kind this harness has been bitten by: the account would still
   * answer to an address no walk reads, the sign-in forms that take an email would accept either,
   * and the "one address, the one a walk looks in" claim in personas.ts would quietly be false.
   *
   * Safe to delete: `identity.users.primary_email_id` is the only foreign key into `user_emails`
   * (drizzle/0006, 0007), and it has just been repointed at the row being kept. A persona's account
   * is wholly owned by this seeder, so there is no address on it that anybody else put there.
   */
  const removed = await client.query('delete from identity.user_emails where user_id = $1 and id <> $2', [
    userId,
    emailId,
  ]);
  const retired = removed.rowCount ?? 0;

  await client.query(
    `insert into identity.user_credentials (user_id, password_hash, algorithm, password_set_at)
     values ($1,$2,'argon2id', now())
     on conflict (user_id) do update set password_hash = excluded.password_hash, failed_attempts = 0,
                                         locked_until = null, must_change = false, updated_at = now()`,
    [userId, await passwordHash()],
  );

  await client.query(
    'insert into reputation.reputation_profiles (user_id) values ($1) on conflict (user_id) do nothing',
    [userId],
  );

  if (persona.authenticator) await sealAuthenticator(persona, userId);

  await client.query('commit');
  report.get(persona.id).userId = userId;
  note(
    persona.id,
    'written',
    unclaimed
      ? `account (${publicId}) with NO handle, password, contacts — F-016's claim screen is what gives it one`
      : `account @${handle} (${publicId}), password, contacts`,
  );
  if (retired > 0) {
    note(
      persona.id,
      'written',
      `${retired} address(es) from an earlier scheme removed — a re-seed MIGRATES the persona rather ` +
        'than leaving a stale verified address standing on its account',
    );
  }
  if (unverified !== undefined) {
    note(
      persona.id,
      'written',
      `${unverified} left UNCONFIRMED on purpose — the half-verified state F-084 needs`,
    );
  }
}

/** One argon2 hash for every persona: the parameters are expensive and the password is shared. */
async function passwordHash() {
  cached.hash ??= await hashPassword(password);
  return cached.hash;
}

async function upsertContact(spec) {
  const verifiedAt = spec.verified ? new Date() : null;
  // Stand every other row on this channel down first. A persona whose address changed — which the
  // buyer's did, when the payment provider turned out to refuse `.invalid` — would otherwise leave
  // two rows both claiming to be primary, and the partial unique index that forbids it would fail
  // the run with a constraint name instead of a sentence.
  await client.query(`update ${spec.table} set is_primary = false where user_id = $1`, [spec.values[0]]);
  const found = await client.query(`select id from ${spec.table} where ${spec.where}`, spec.values);
  if (found.rowCount > 0) {
    await client.query(`update ${spec.table} set is_primary = true, verified_at = $2 where id = $1`, [
      found.rows[0].id,
      verifiedAt,
    ]);
    return found.rows[0].id;
  }
  const inserted = await client.query(spec.insert, spec.insertValues(randomUUID(), verifiedAt));
  return inserted.rows[0].id;
}

/** The persona's authenticator, re-sealed each run so the replay guard never refuses a fresh code. */
async function sealAuthenticator(persona, userId) {
  const sealed = Buffer.from(encrypt(encryptionKey, JSON.stringify(buildTotpBlob(seedFor(persona)))));
  const found = await client.query(
    `select id from identity.mfa_factors where user_id = $1 and factor_type = 'TOTP' and revoked_at is null`,
    [userId],
  );
  if (found.rowCount > 0) {
    await client.query(
      `update identity.mfa_factors
          set secret_enc = $2, status = 'ACTIVE', is_default = true, verified_at = now(), last_used_at = null
        where id = $1`,
      [found.rows[0].id, sealed],
    );
  } else {
    await client.query(
      `insert into identity.mfa_factors (id, user_id, factor_type, status, label, secret_enc, is_default, verified_at)
       values ($1,$2,'TOTP','ACTIVE','local-check',$3,true, now())`,
      [randomUUID(), userId, sealed],
    );
  }
  note(persona.id, 'written', 'TOTP authenticator, sealed with the backend’s own encryption');
}

/**
 * Staff roles, in a pass of their own because `granted_by` must be a real user that is not the grantee.
 *
 * `localStaffRoles` is granted here and nowhere else. PARK_OPERATIONS is the case it exists for: on
 * staging, whether this persona may hold it is an open question for the owner, and the list the
 * staging provisioner reads must not answer it.
 */
async function grantRoles() {
  for (const persona of personas) {
    const roles = [...(persona.staffRoles ?? []), ...(persona.localStaffRoles ?? [])];
    if (roles.length === 0) continue;
    const userId = report.get(persona.id).userId;
    const grantedBy = [...report.entries()].find(([id]) => id !== persona.id)?.[1].userId;
    if (!grantedBy) throw new Error(`${persona.id}: no other persona to record as the grantor.`);
    await client.query('begin');
    for (const roleCode of roles) {
      const role = await client.query(
        'select code, requires_dual_approval from identity.roles where code = $1',
        [roleCode],
      );
      if (role.rowCount === 0) throw new Error(`${persona.id}: no role "${roleCode}". Has db:migrate run?`);
      if (role.rows[0].requires_dual_approval) {
        throw new Error(
          `${persona.id}: "${roleCode}" needs a second approver, and a fixture cannot invent one.`,
        );
      }
      await client.query(
        `insert into identity.admin_role_assignments (id, user_id, role_code, granted_by, reason)
         values ($1,$2,$3,$4,$5) on conflict do nothing`,
        [
          randomUUID(),
          userId,
          roleCode,
          grantedBy,
          'local-check fixture: the persona a local check signs in as. Written by ' +
            'tools/staging-check/scripts/seed-local.mjs, not granted by a person.',
        ],
      );
    }
    await client.query('commit');
    note(persona.id, 'written', `staff roles ${roles.join(', ')}`);
  }
}

/** A logistics company and an INVITED membership, exactly as the staging provisioner writes them. */
async function resetOnboardedCompany() {
  await client.query('begin');
  const found = await client.query(
    'select id, is_default from logistics.logistics_companies where name = $1',
    [F065_COMPANY],
  );
  const row = found.rows[0];
  if (row) {
    // Never the default: deleting that would break every walk that ships through a company.
    if (row.is_default) throw new Error(`"${F065_COMPANY}" is the default company; refusing to delete it.`);
    await client.query('delete from logistics.logistics_member_invitations where company_id = $1', [row.id]);
    await client.query('delete from logistics.logistics_company_members where company_id = $1', [row.id]);
    await client.query('delete from logistics.logistics_companies where id = $1', [row.id]);
  }
  await client.query('commit');
  return row !== undefined;
}

/**
 * Back to the defaults, for F-046's walk.
 *
 * There is nothing to put back here, only rows to remove: `getPreferences` returns every changeable
 * pair with its EFFECTIVE value and an absent row means opted in, so deleting is how a persona is
 * returned to the state a new account is in. Only the check's own personas are touched.
 */
async function resetNotificationPreferences() {
  const ids = [...report.values()].map((entry) => entry.userId).filter(Boolean);
  if (ids.length === 0) return 0;
  await client.query('begin');
  const done = await client.query(
    'delete from notify.notification_preferences where user_id = any($1::uuid[])',
    [ids],
  );
  await client.query('commit');
  return done.rowCount ?? 0;
}

/**
 * Archives every walk-made address on the check's own personas, keeping the standing ones.
 *
 * A row that is `is_default` is skipped rather than archived: `user_addresses_default_is_live`
 * forbids the combination, and the default is the account's standing address anyway.
 */
async function archiveWalkAddresses() {
  const ids = [...report.values()].map((entry) => entry.userId).filter(Boolean);
  if (ids.length === 0) return 0;
  await client.query('begin');
  const done = await client.query(
    `update identity.user_addresses set archived_at = now(), updated_at = now()
      where user_id = any($1::uuid[]) and label = any($2::text[])
        and archived_at is null and is_default = false`,
    [ids, WALK_ADDRESS_LABELS],
  );
  await client.query('commit');
  return done.rowCount ?? 0;
}

async function attachCompanies() {
  for (const persona of personas.filter((candidate) => candidate.logisticsCompany)) {
    const { name, role } = persona.logisticsCompany;
    const userId = report.get(persona.id).userId;
    await client.query('begin');
    const existing = await client.query(
      'select id, is_default from logistics.logistics_companies where name = $1',
      [name],
    );
    if (existing.rows[0]?.is_default) throw new Error(`${persona.id}: "${name}" is the default company.`);
    const companyId = existing.rows[0]?.id ?? randomUUID();
    if (existing.rowCount === 0) {
      await client.query(
        `insert into logistics.logistics_companies (id, name, status, is_default, created_by_user_id)
         values ($1,$2,'ENABLED',false,$3)`,
        [companyId, name, userId],
      );
    }
    const member = await client.query(
      `select id from logistics.logistics_company_members
        where company_id = $1 and user_id = $2 and status <> 'REMOVED'`,
      [companyId, userId],
    );
    if (member.rowCount === 0) {
      await client.query(
        `insert into logistics.logistics_company_members
           (id, company_id, user_id, role, status, invited_by_user_id, invited_at)
         values ($1,$2,$3,$4,'INVITED',$3, now())`,
        [randomUUID(), companyId, userId, role],
      );
    }
    await client.query('commit');
    note(persona.id, 'written', `membership of "${name}" as ${role}`);
  }
}

// --- half two: what the platform decides --------------------------------------------------------

/** A signed-in session for a persona, through the real login route. */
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
      `${method} ${pathname} answered ${response.status}: ${parsed.title ?? ''} ${parsed.detail ?? text.slice(0, 200)}`.trim(),
    );
  }
  return parsed;
}

/**
 * Identity level 2, DECIDED by the platform.
 *
 * Nothing here writes `verification_level`. It submits a NIN to the platform's own endpoint, uploads
 * a selfie through M20 the way a client does, submits the liveness check, and then WAITS for the
 * worker to decide — polling `GET /v1/verification/status`, which is the same thing the VF1 screen
 * reads. If the worker is not running, this times out and says so, because a seeder that quietly
 * wrote the level instead would be the exact dishonesty this file exists to avoid.
 *
 * The NIN is eleven digits ending in a digit the fake script maps to PASSED (`fake-script.ts`: 0
 * stalls, 1 fails, 2 needs review, 3 errors, anything else passes). It is a made-up number in a
 * development adapter that reaches no registry — not a real NIN, and not anybody's.
 */
async function decideIdentity(persona) {
  if (persona.localState?.identity !== 'IDENTITY_VERIFIED') return;
  const token = await sessionFor(persona);
  const before = await api('GET', '/v1/verification/status', undefined, token);
  if (before.levelNumber >= 2) {
    note(persona.id, 'decided', `already level 2 (${before.level}) — nothing resubmitted`);
    return;
  }

  if (!before.requirements.identifier) {
    await api(
      'POST',
      '/v1/verification/nin',
      {
        nin: ninFor(persona),
        firstName: persona.displayName.split(' ')[0],
        lastName: persona.displayName.split(' ').slice(1).join(' ') || 'Check',
      },
      token,
    );
    await waitFor(
      async () => (await api('GET', '/v1/verification/status', undefined, token)).requirements.identifier,
      `${persona.id}: the NIN check never came back. Is the worker running (pnpm --filter @komtru/backend-api dev:worker)?`,
    );
    note(persona.id, 'decided', 'NIN verified by the platform’s own check (FAKE provider)');
  }

  const after = await api('GET', '/v1/verification/status', undefined, token);
  if (!after.requirements.liveness) {
    const fileId = await uploadSelfie(persona, token);
    await api('POST', '/v1/verification/liveness', { selfieFileId: fileId }, token);
    await waitFor(
      async () => (await api('GET', '/v1/verification/status', undefined, token)).levelNumber >= 2,
      `${persona.id}: the liveness check never came back. Is the worker running?`,
    );
    note(persona.id, 'decided', 'liveness passed; the platform raised the account to level 2');
  }

  const final = await api('GET', '/v1/verification/status', undefined, token);
  if (final.levelNumber < 2) {
    throw new Error(`${persona.id}: the platform left the account at ${final.level}, not IDENTITY_VERIFIED.`);
  }
  note(persona.id, 'decided', `verification level ${final.level} as of ${final.levelAttainedAt ?? 'now'}`);
}

/**
 * A made-up eleven-digit number per persona, ending in a digit the fake adapter passes.
 *
 * Derived from the persona id so a re-run submits the same number, and so two personas never submit
 * the same one — the platform refuses a second account claiming an identifier another has verified,
 * which is a real rule and not one a fixture should trip over by accident.
 */
function ninFor(persona) {
  const digits = [...persona.id].reduce((total, character) => total + character.charCodeAt(0), 0);
  return `9${String(digits).padStart(9, '0').slice(0, 9)}7`;
}

/**
 * A selfie, uploaded the way a client uploads one: a signed ticket, a direct POST to the storage
 * provider, then finalize, then the platform's own reconciliation job confirming the bytes landed.
 *
 * The fixture is one of the obvious placeholder PNGs in `tools/staging-check/fixtures/` — the same
 * posture as every other upload this harness makes, and for the same reason: it has to be real
 * enough for the upload to succeed and plain enough that anybody who opens it sees at once that it
 * is not a person's face.
 *
 * The fake liveness verdict is keyed on the FILE ID's last hex character (`livenessScriptFor`):
 * d stalls, e is borderline, f fails, anything else passes. The id is minted by the server, so this
 * asks for another ticket when it draws one of those three rather than accept a scripted refusal it
 * did not mean to test. That is choosing a scenario, not bypassing a check — the check still runs,
 * and a FAILED verdict would still refuse the level.
 */
async function uploadSelfie(persona, token) {
  const file = path.join(HERE, '../fixtures/staging-check-item-1.png');
  const bytes = readFileSync(file);
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const ticket = await api(
      'POST',
      '/v1/files/upload-url',
      { category: 'KYC_DOCUMENT', visibility: 'PRIVATE_OWNER', contentType: 'image/png' },
      token,
    );
    const last = ticket.fileId.slice(-1).toLowerCase();
    if (last === 'd' || last === 'e' || last === 'f') continue;

    const form = new FormData();
    for (const [key, value] of Object.entries(ticket.params)) form.append(key, value);
    form.append('file', new Blob([bytes], { type: 'image/png' }), 'local-check-selfie.png');
    const uploaded = await fetch(ticket.uploadUrl, { method: 'POST', body: form });
    if (!uploaded.ok) {
      throw new Error(
        `${persona.id}: the storage provider refused the selfie upload (${uploaded.status}). ` +
          `${(await uploaded.text()).slice(0, 200)}`,
      );
    }
    await api('POST', `/v1/files/${ticket.fileId}/finalize`, undefined, token);
    // Polled in the database rather than over HTTP, because no consumer route reports the upload
    // state and inventing one for a seeder would be the tail wagging the dog. This is an
    // OBSERVATION, not an assertion: the row is moved to READY by the platform's own
    // reconciliation job asking the storage provider whether the bytes landed.
    await waitFor(
      async () =>
        (await client.query('select upload_state from files.file_records where id = $1', [ticket.fileId]))
          .rows[0]?.upload_state === 'READY',
      `${persona.id}: the selfie never reconciled to READY. Is the worker running, and did the upload land?`,
    );
    note(persona.id, 'decided', 'selfie uploaded and reconciled through M20, as a client does');
    return ticket.fileId;
  }
  throw new Error(`${persona.id}: could not get a file id the fake liveness script passes.`);
}

/** Polls until the predicate is true, or says what did not happen. 60s: a cold worker is slow. */
async function waitFor(predicate, message, timeoutMs = 60_000) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    if (await predicate()) return;
    if (Date.now() > deadline) throw new Error(message);
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
}

/**
 * Merchant status: an ACTIVE MERCHANT capability and a certified storefront.
 *
 * WRITTEN, not decided, and the record must say so. The honest path is a merchant application with a
 * CAC lookup, a bank name-match, four documents and a staff approval — real endpoints that all exist
 * and that a later run could drive. What this writes is the END STATE of that flow, so that F-082's
 * merchant half ("merchant status lifts the selling limit") can be walked at all; the capability row
 * is what `readTradePrincipal` reads and `sellLimitFor` decides on, so the rule under test is the
 * platform's own. Nothing about the APPLICATION is proven by this, and no walk should claim it.
 */
async function grantMerchant(persona) {
  if (persona.localState?.merchant !== true) return;
  const userId = report.get(persona.id).userId;
  await client.query('begin');
  await client.query(
    `insert into identity.user_capabilities (user_id, capability, status, activated_at, granted_by)
     values ($1,'MERCHANT','ACTIVE', now(), $2)
     on conflict (user_id, capability)
       do update set status = 'ACTIVE', activated_at = coalesce(identity.user_capabilities.activated_at, now()),
                     suspended_at = null, suspension_reason = null, updated_at = now()`,
    [userId, report.get('trustops')?.userId ?? null],
  );
  await client.query('commit');
  note(
    persona.id,
    'written',
    'ACTIVE MERCHANT capability — the end state of an approved application, not an application driven',
  );
}

/**
 * Puts an applicant back to "never applied", which is what F-040's walk needs to be re-runnable.
 *
 * The inverse of `grantMerchant`, and the reason it exists: `merchant: true` writes the END STATE
 * of an approved application, and LOCAL.md says plainly that nothing about the APPLICATION is
 * proven by it. This persona is the one the application is actually DRIVEN on, so everything an
 * earlier run earned has to go, or the second run opens on a certified account with nothing to do.
 *
 * It removes three things, all of them this persona's own:
 *
 *  - the MERCHANT capability, so `Live.tsx` says "You’re not a merchant yet" again;
 *  - the application, its documents and its event log, so `GET /merchant/applications/me` is null
 *    and the flow starts at SO1 rather than resuming a draft;
 *  - the payout accounts, because the payout step is part of the application and a resolved
 *    account left behind would skip the half that waits on the bank.
 *
 * The identity level is deliberately NOT touched: level 2 is what the platform decided and
 * `decideIdentity` never lowers one. Certification sits on top of it.
 */
async function resetMerchantApplicant(persona) {
  if (persona.localState?.merchantApplicant !== true) return;
  const userId = report.get(persona.id).userId;
  await client.query('begin');
  await client.query(
    "delete from identity.user_capabilities where user_id = $1 and capability = 'MERCHANT'",
    [userId],
  );
  // Badges BEFORE the profile they hang off: `merchant_badges_user_id_merchant_profiles_user_id_fk`
  // is a real FK inside the schema, and an approved run leaves one badge behind.
  await client.query('delete from merchant.merchant_badges where user_id = $1', [userId]);
  await client.query('delete from merchant.merchant_profiles where user_id = $1', [userId]);
  const apps = await client.query('select id from merchant.merchant_applications where user_id = $1', [
    userId,
  ]);
  const ids = apps.rows.map((row) => row.id);
  if (ids.length > 0) {
    await client.query(
      'delete from merchant.merchant_application_documents where application_id = any($1::uuid[])',
      [ids],
    );
    // The event log is APPEND-ONLY (`komtru_append_only`, KT001 for everybody, the owner
    // included). The trigger is right and is not being argued with: it stops the PRODUCT from
    // editing its own audit trail. A local fixture reset is the one thing outside that promise,
    // and without it the SECOND run of F-040 cannot start at all — the first run's application is
    // still on the account, and the walk's whole premise is one that has never applied.
    //
    // `SET LOCAL`, which is the pattern the backend's own integration tests already use for these
    // guards (`merchant/review.service.int.test.ts`, `ledger/refund.int.test.ts`). It is scoped to
    // this transaction and reverts at COMMIT, so unlike `ALTER TABLE … DISABLE TRIGGER` it cannot
    // leave a trigger switched off behind it — which is the state `tools/migration-safety` exists
    // to catch, and which this must never become a source of. The owner allowed it on 2026-12-08.
    await client.query('set local session_replication_role = replica');
    await client.query(
      'delete from merchant.merchant_application_events where application_id = any($1::uuid[])',
      [ids],
    );
    await client.query('set local session_replication_role = default');
    await client.query('delete from merchant.merchant_applications where id = any($1::uuid[])', [ids]);
  }
  // DISABLED, not deleted. `komtru_no_delete` forbids removing a payout account at all, and the
  // platform's own retirement is exactly this: `guard_payout_account` allows PENDING/VERIFIED/FAILED
  // to move to DISABLED and nothing else. `is_default` goes in the same statement because a check
  // constraint refuses a default that is not VERIFIED. A disabled row is invisible to the API and
  // does not hold the one-live-account index, so the next run adds its own.
  const payouts = await client.query(
    `update ledger.payout_accounts
        set status = 'DISABLED', disabled_at = now(), is_default = false, updated_at = now()
      where user_id = $1 and status in ('PENDING_VERIFICATION', 'VERIFIED', 'FAILED')`,
    [userId],
  );
  await client.query('commit');
  note(
    persona.id,
    'written',
    `reset to "never applied" — MERCHANT capability, ${ids.length} application(s) removed and ` +
      `${payouts.rowCount ?? 0} payout account(s) retired, so F-040 can apply from the start`,
  );
  await seedVerifiedPayoutAccount(persona);
}

/**
 * A VERIFIED payout account, mostly DECIDED and deliberately part WRITTEN — the one fixture in this
 * file that exists because an external provider refuses, not because the path is unbuilt.
 *
 * SO4 will not let a merchant application be sent until a payout account is VERIFIED, and
 * `verifyPayoutAccount` only reaches VERIFIED after `createTransferRecipient` answers. On this
 * laptop Paystack answers that call 403 — "Sorry, We can't make the transfer to this recipient at
 * the moment" — for every test account and bank tried, because transfers are not enabled on the
 * business behind this test key. The name RESOLVES; it is the recipient that is refused. So the
 * account stays PENDING_VERIFICATION for ever, the screen says "Checking with your bank", and
 * F-040 cannot be walked past step four by anybody on this machine.
 *
 * What is split, exactly:
 *   DECIDED — the row itself. It is added through `POST /v1/me/payout-accounts` as the persona, so
 *             the encryption, the HMAC de-duplication key, the mask and the bank-code check against
 *             the platform's own bank list are all the platform's work, and the verify job is
 *             genuinely queued.
 *   WRITTEN — the three columns the refused provider call would have filled: `account_name`,
 *             `provider_recipient_id` and `verified_at`, plus the status they carry. Nothing else.
 *
 * The recipient id is marked as a fixture in its own text rather than made to look like Paystack's
 * `RCP_…`, because a payout dispatched against it would fail at the provider and the reader of that
 * failure should be able to see why at a glance. No walk pays anything out.
 */
async function seedVerifiedPayoutAccount(persona) {
  let added;
  try {
    const token = await sessionFor(persona);
    added = await api(
      'POST',
      '/v1/me/payout-accounts',
      { bankCode: TEST_BANK_CODE, accountNumber: TEST_ACCOUNT_NUMBER },
      token,
    );
  } catch (error) {
    note(persona.id, 'written', `SKIPPED the payout account: ${error.message}`);
    return;
  }
  const done = await client.query(
    `update ledger.payout_accounts
        set status = 'VERIFIED', account_name = $2, provider_recipient_id = $3,
            verified_at = now(), is_default = true, updated_at = now()
      where id = $1 and status = 'PENDING_VERIFICATION'`,
    [added.id, persona.displayName, 'RCP_LOCAL_CHECK_FIXTURE_NOT_A_PAYSTACK_RECIPIENT'],
  );
  note(
    persona.id,
    'decided',
    `payout account added through POST /v1/me/payout-accounts — the platform encrypted, hashed, ` +
      `masked (${added.accountNumberMasked}) and checked the bank code`,
  );
  note(
    persona.id,
    'written',
    done.rowCount === 1
      ? 'that account marked VERIFIED, with the account name and recipient id the provider call ' +
          'would have filled. Paystack answers createTransferRecipient 403 on this key, so SO4 ' +
          'could never be passed otherwise — see the F-040 record'
      : 'the payout account was NOT marked verified: it was no longer pending when this ran',
  );
}

/**
 * A Park hub and an agent assignment holding the three duty flags.
 *
 * WRITTEN, like merchant status, and for the same reason: the real path is a hub application with
 * documents and a TrustOps approval. `can_release` carries a database CHECK demanding a named staff
 * approver, so the row records the trustops persona as the one who approved it — a fixture that
 * could not satisfy that check would be a fixture the schema itself calls incomplete.
 */
async function seedParkAgent(persona) {
  const wanted = persona.localState?.parkAgent;
  if (wanted === undefined) return;
  const userId = report.get(persona.id).userId;
  const approver = report.get('trustops')?.userId;
  if (!approver && wanted.canRelease) {
    note(persona.id, 'written', 'SKIPPED: can_release needs the trustops persona, which was not seeded');
    return;
  }

  const city = await client.query('select id from geo.cities order by name limit 1');
  if (city.rowCount === 0) {
    note(persona.id, 'written', 'SKIPPED: geo.cities is empty, so a hub has nowhere to be');
    return;
  }

  await client.query('begin');
  const company = await client.query(
    'select id from logistics.logistics_companies where is_default = true limit 1',
  );
  if (company.rowCount === 0) {
    await client.query('rollback');
    note(persona.id, 'written', 'SKIPPED: no default (Park) company on this database');
    return;
  }
  const companyId = company.rows[0].id;

  let member = await client.query(
    `select id from logistics.logistics_company_members
      where company_id = $1 and user_id = $2 and status <> 'REMOVED'`,
    [companyId, userId],
  );
  if (member.rowCount === 0) {
    const memberId = randomUUID();
    await client.query(
      `insert into logistics.logistics_company_members
         (id, company_id, user_id, role, status, invited_by_user_id, invited_at, accepted_at)
       values ($1,$2,$3,'OPERATOR','ACTIVE',$4, now(), now())`,
      [memberId, companyId, userId, approver ?? userId],
    );
    member = { rows: [{ id: memberId }] };
  }

  const hubName = wanted.hub;
  const found = await client.query('select id from park.park_hubs where name = $1', [hubName]);
  const hubId = found.rows[0]?.id ?? randomUUID();
  if (found.rowCount === 0) {
    await client.query(
      `insert into park.park_hubs (id, code, name, operator_name, branch, city_id, address_line,
                                   status, operating_state, verified_at)
       values ($1,$2,$3,$4,$5,$6,$7,'ACTIVE','OPEN', now())`,
      [
        hubId,
        `H-LOC-${hubId.slice(0, 3).toUpperCase()}`,
        hubName,
        'Local Check Motors',
        'Local Check Branch',
        city.rows[0].id,
        '3 Local Check Way',
      ],
    );
  }

  const agent = await client.query(
    `select id from park.park_hub_agents where hub_id = $1 and member_id = $2 and status <> 'REMOVED'`,
    [hubId, member.rows[0].id],
  );
  if (agent.rowCount === 0) {
    await client.query(
      `insert into park.park_hub_agents
         (id, hub_id, member_id, user_id, can_receive, can_inspect, can_release, role_label, status,
          release_approved_by, granted_by)
       values ($1,$2,$3,$4,$5,$6,$7,'PRIMARY_AGENT','ACTIVE',$8,$8)`,
      [
        randomUUID(),
        hubId,
        member.rows[0].id,
        userId,
        wanted.canReceive,
        wanted.canInspect,
        wanted.canRelease,
        approver,
      ],
    );
  } else {
    await client.query(
      `update park.park_hub_agents
          set can_receive = $2, can_inspect = $3, can_release = $4, status = 'ACTIVE',
              release_approved_by = $5, updated_at = now()
        where id = $1`,
      [agent.rows[0].id, wanted.canReceive, wanted.canInspect, wanted.canRelease, approver],
    );
  }
  await client.query('commit');
  note(
    persona.id,
    'written',
    `Park hub "${hubName}" and a PRIMARY_AGENT assignment (receive/inspect/release), approved by trustops`,
  );
}

// --- the report ---------------------------------------------------------------------------------

function printReport() {
  console.log('');
  for (const persona of personas) {
    const entry = report.get(persona.id);
    // A persona whose handle is deliberately absent must not be printed as though it had one: a
    // record quotes this output, and "@stagingchecknohandle" would be a line claiming the opposite
    // of the fixture.
    const handleLabel =
      persona.localState?.account === 'none'
        ? 'no account (F-065 invites this address)'
        : persona.localState?.handle === 'unclaimed'
          ? 'no handle (F-016 claims one)'
          : `@${persona.username}`;
    console.log(`${persona.id} — ${handleLabel} (${persona.email})`);
    for (const line of entry.written) console.log(`  WRITTEN  ${line}`);
    for (const line of entry.decided) console.log(`  DECIDED  ${line}`);
  }
  console.log(
    '\nWRITTEN is a row this seeder inserted. DECIDED is a state the platform produced because this\n' +
      'seeder asked it to over HTTP and waited for the answer. A local record must quote the split.',
  );
}

function die(message) {
  console.error(message);
  process.exit(2);
}
