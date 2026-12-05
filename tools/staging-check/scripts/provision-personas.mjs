// Creates or refreshes the staging-check personas ON THE STAGING HOST. Nothing here runs locally.
//
//   { password, totp, personas } on stdin; see docs/runbooks/staging-check.md for the exact ssh line.
//
// Why it writes rows rather than registering through the API: registration ends in an OTP, the OTP is
// stored hashed, and staging sends real email (MAILJET_SANDBOX=false). Driving the real sign-up would
// mean either a real inbox for every persona or reading a secret out of the database anyway — so the
// honest, cheapest path is to say plainly that the personas are fixtures, written with the backend's own
// code: the same argon2 parameters, the same username skeleton, the same email and phone normalisation,
// imported from the deployed `dist`. What the harness then proves is the login and everything after it.
//
// Three things beyond the account itself, each named by the registry row rather than by this script,
// because a fixture nobody can see in `--list` is a fixture nobody will remember to clean up:
//
//   NOTE (2026-12-05): the personas moved from `komtru.invalid` to unguessable Mailinator inboxes,
//   so this script MUST be re-run on the staging host before any walk will work there — the portal
//   and the Park app sign a persona in by its EMAIL, and those accounts still hold the old one. It
//   migrates an existing account rather than making a second: the new address becomes the primary
//   and the old one is deleted.
//
//   `authenticator` — a TOTP factor, sealed with the backend's own envelope encryption. The seed is
//     the HARNESS's, handed over on stdin beside the password, not generated here and read back: the
//     console demands a second factor of every staff session (§S13, `IDENTITY_STAFF_REQUIRE_MFA`), so
//     the walk has to be able to compute a code, and the only honest way is for both sides to hold
//     the same seed. Nothing is bypassed — the account genuinely has an authenticator.
//   `staffRoles` — an `admin_role_assignments` row per role. A fixture grant, labelled as one in the
//     `reason` column, because staging has never had a staff account and a real one is an invitation
//     nobody is standing by to accept — a persona's inbox belongs to no person.
//   `logisticsCompany` — a company and an INVITED membership. The portal has no sign-up; an operator
//     exists because a company admin added them. INVITED rather than ACTIVE so the persona's first
//     sign-in performs the real acceptance.
//
// Refusals, in order: it will not run unless the host's IDENTITY_TOKEN_ISSUER is the staging API, it
// will not touch a user whose handle is not in the registry it was handed, it will not attach anyone
// to the default (Park) company, and it will not grant a role that needs a second approver.
import { createRequire } from 'node:module';
import { readFileSync, existsSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

const APP = '/srv/komtru/app';
const BACKEND = `${APP}/apps/backend-api`;
const ENV_FILE = process.env.KOMTRU_BACKEND_ENV ?? '/srv/komtru/.env.backend';
const STAGING_ISSUER = 'https://staging-api.komtru.com';

const require = createRequire(`${BACKEND}/package.json`);
const { Client } = require('pg');
const { hashPassword } = await import(`${BACKEND}/dist/modules/identity/domain/credential/hashing.js`);
const { skeleton } = await import(`${BACKEND}/dist/modules/identity/domain/username/skeleton.js`);
const { normaliseEmail, normalisePhone, generatePublicId } = await import(
  `${BACKEND}/dist/platform/identifiers.js`
);
// The same AES-256-GCM the service seals a TOTP seed with, and the same blob shape the login path
// parses. Imported rather than reimplemented: a hand-rolled payload that the backend then refused
// would look exactly like a wrong password at the sign-in form.
const { encrypt, parseEncryptionKey } = await import(`${BACKEND}/dist/platform/crypto/encryption.js`);
const { buildTotpBlob, base32Decode } = await import(`${BACKEND}/dist/modules/identity/domain/mfa/totp.js`);

const env = {};
for (const line of readFileSync(ENV_FILE, 'utf8').split('\n')) {
  const match = /^([A-Z0-9_]+)=(.*)$/.exec(line);
  if (match) env[match[1]] = match[2].replace(/^["']|["']$/g, '');
}

if (env.IDENTITY_TOKEN_ISSUER !== STAGING_ISSUER) {
  console.error(
    `Refusing to provision: this host issues tokens as ${env.IDENTITY_TOKEN_ISSUER ?? '(unset)'}, not ${STAGING_ISSUER}.`,
  );
  process.exit(2);
}

// The whole input arrives on stdin, so the password is never an argument and never an exported
// variable: both are readable in `ps` by anyone else on the host.
//
//   { "password": "…", "totp": { "<persona id>": "<base32>" }, "personas": [ … ] }
//                                                               ^ pnpm staging-check --personas-json
// File descriptor 0, not '/dev/stdin': this runs under `sudo -u komtru`, and the path form opens
// /proc/self/fd/0, which still belongs to the ssh user and is refused.
const input = JSON.parse(readFileSync(process.argv[2] ?? 0, 'utf8'));
const password = input.password ?? process.env.KOMTRU_STAGING_CHECK_PASSWORD;
const personas = Array.isArray(input) ? input : input.personas;
const seeds = input.totp ?? {};

if (!password || password.length < 16) {
  console.error('The password is missing, or shorter than 16 characters. Pass it as `password` on stdin.');
  process.exit(2);
}
if (!Array.isArray(personas) || personas.length === 0) {
  console.error('Pass the persona registry as `personas` on stdin (pnpm staging-check --personas-json).');
  process.exit(2);
}
/**
 * The domains a persona may be on, repeated here rather than imported.
 *
 * This script runs on the staging HOST from the deployed checkout and is handed the registry as
 * JSON, so it cannot import `personas.ts`; the list is restated so a hand-edited payload still
 * cannot put a real person's address on a staging account. Keep it in step with
 * `SAFE_EMAIL_DOMAINS`. `mailinator.com` reaches nobody — the inbox belongs to no person — and
 * `komtru.invalid` resolves nowhere at all.
 */
const SAFE_EMAIL_DOMAINS = ['mailinator.com', 'komtru.invalid'];

for (const persona of personas) {
  const domain = String(persona.email).toLowerCase().split('@')[1];
  if (!SAFE_EMAIL_DOMAINS.includes(domain) || !persona.phone.startsWith('+442079460')) {
    console.error(
      `Refusing ${persona.id}: a persona must use a ${SAFE_EMAIL_DOMAINS.join(' or ')} address and a ` +
        '+442079460 number. Staging sends real email; nothing else is safe to write on an account.',
    );
    process.exit(2);
  }
  if (persona.authenticator) {
    const seed = seeds[persona.id];
    if (!seed || base32Decode(seed) === null) {
      console.error(
        `Refusing ${persona.id}: it signs in where a second factor is mandatory, so pass its ` +
          `authenticator seed as totp["${persona.id}"] on stdin. Without it the account cannot sign in at all.`,
      );
      process.exit(2);
    }
  }
}

const encryptionKey = (() => {
  if (!env.ENCRYPTION_KEY) return null;
  try {
    return parseEncryptionKey(env.ENCRYPTION_KEY);
  } catch (error) {
    console.error(`ENCRYPTION_KEY on this host is unusable: ${error.message}`);
    process.exit(2);
  }
})();
if (personas.some((persona) => persona.authenticator) && encryptionKey === null) {
  console.error('ENCRYPTION_KEY is not set on this host, so a TOTP seed cannot be sealed.');
  process.exit(2);
}

const terms = await fetch(`http://127.0.0.1:${env.PORT ?? '7813'}/v1/auth/terms`)
  .then((response) => response.json())
  .catch(() => ({}));
const termsVersion = terms.termsVersion ?? null;
const privacyVersion = terms.privacyVersion ?? null;

const ca =
  env.POSTGRES_CA_CERT && existsSync(env.POSTGRES_CA_CERT)
    ? readFileSync(env.POSTGRES_CA_CERT, 'utf8')
    : undefined;
const client = new Client({
  connectionString: env.POSTGRES_DIRECT_URL || env.POSTGRES_URL,
  ssl: ca ? { ca } : undefined,
});

const hash = await hashPassword(password);
/** persona id -> user id, filled as the first pass goes, read by the role pass. */
const ids = new Map();

await client.connect();
try {
  for (const persona of personas) {
    const email = normaliseEmail(persona.email);
    const phone = normalisePhone(persona.phone, 'GB');
    if (!phone) throw new Error(`${persona.id}: ${persona.phone} is not a valid number.`);
    const handle = persona.username.toLowerCase();

    await client.query('begin');
    const existing = await client.query('select id, public_id from identity.users where username = $1', [
      handle,
    ]);
    const userId = existing.rows[0]?.id ?? randomUUID();
    // The `KMT-U-…` the console asks a reviewer for. Printed below because no consumer screen shows
    // it, so a walk that has to name a persona to staff can only learn it from here.
    const publicId = existing.rows[0]?.public_id ?? generatePublicId();
    if (existing.rowCount === 0) {
      await client.query(
        `insert into identity.users (id, public_id, username, username_skeleton, username_set_at, status,
                                     verification_level, discoverable_by_username, terms_version, privacy_version,
                                     consent_recorded_at, registered_via)
         values ($1,$2,$3,$4, now(), 'ACTIVE', 'CONTACT_VERIFIED', true, $5, $6, now(), 'staging-check')`,
        [userId, publicId, handle, skeleton(handle), termsVersion, privacyVersion],
      );
    } else {
      await client.query(
        `update identity.users
            set status = 'ACTIVE', verification_level = 'CONTACT_VERIFIED', discoverable_by_username = true,
                terms_version = $2, privacy_version = $3, consent_recorded_at = now(), updated_at = now()
          where id = $1`,
        [userId, termsVersion, privacyVersion],
      );
    }

    await client.query(
      `insert into identity.user_profiles (user_id, display_name)
       values ($1,$2)
       on conflict (user_id) do update set display_name = excluded.display_name, updated_at = now()`,
      [userId, persona.displayName],
    );

    const emailId = await upsertContact(client, {
      table: 'identity.user_emails',
      where: 'user_id = $1 and email = $2',
      values: [userId, email.email],
      insert: `insert into identity.user_emails (id, user_id, email, email_normal, is_primary, verified_at, verification_source)
               values ($1,$2,$3,$4,true, now(), 'staging-check') returning id`,
      insertValues: (id) => [id, userId, email.email, email.emailNormal],
    });
    const phoneId = await upsertContact(client, {
      table: 'identity.user_phones',
      where: 'user_id = $1 and phone_e164 = $2',
      values: [userId, phone.phoneE164],
      insert: `insert into identity.user_phones (id, user_id, phone_e164, country_code, is_primary, verified_at)
               values ($1,$2,$3,$4,true, now()) returning id`,
      insertValues: (id) => [id, userId, phone.phoneE164, phone.countryCode ?? 'GB'],
    });

    await client.query(
      'update identity.users set primary_email_id = $2, primary_phone_id = $3 where id = $1',
      [userId, emailId, phoneId],
    );

    // Every other address this account holds, removed. The personas changed domain on 2026-12-05,
    // so a staging account provisioned before that still carries its old `@komtru.invalid` address,
    // verified. Leaving it would mean the account answers to an address no walk can read, and the
    // claim that a persona has ONE address would be false on the deployment it matters most on.
    // `identity.users.primary_email_id` is the only foreign key into the table and has just been
    // repointed at the row being kept.
    const retired = await client.query('delete from identity.user_emails where user_id = $1 and id <> $2', [
      userId,
      emailId,
    ]);

    await client.query(
      `insert into identity.user_credentials (user_id, password_hash, algorithm, password_set_at)
       values ($1,$2,'argon2id', now())
       on conflict (user_id) do update set password_hash = excluded.password_hash, failed_attempts = 0,
                                           locked_until = null, must_change = false, updated_at = now()`,
      [userId, hash],
    );

    await client.query(
      `insert into reputation.reputation_profiles (user_id) values ($1) on conflict (user_id) do nothing`,
      [userId],
    );

    const extras = [];
    if (persona.authenticator) extras.push(await sealAuthenticator(client, persona, userId));
    if (persona.logisticsCompany) extras.push(await attachToCompany(client, persona, userId));

    await client.query('commit');
    ids.set(persona.id, userId);
    console.log(
      `${persona.id}: @${handle} ready (${existing.rowCount === 0 ? 'created' : 'refreshed'})` +
        `; reference ${publicId}` +
        ((retired.rowCount ?? 0) === 0 ? '' : `; ${retired.rowCount} old address(es) removed`) +
        (extras.length === 0 ? '' : `; ${extras.join('; ')}`),
    );
  }

  // Roles last and in a pass of their own: `granted_by` must be a real user that is NOT the grantee,
  // so every id has to exist before any grant is written.
  for (const persona of personas.filter((candidate) => candidate.staffRoles?.length)) {
    const userId = ids.get(persona.id);
    const grantedBy = [...ids.entries()].find(([id]) => id !== persona.id)?.[1];
    if (!grantedBy) {
      console.error(`${persona.id}: no other persona to record as the grantor, so no role was granted.`);
      process.exitCode = 1;
      continue;
    }
    await client.query('begin');
    for (const roleCode of persona.staffRoles) {
      await grantRole(client, { userId, roleCode, grantedBy, personaId: persona.id });
    }
    await client.query('commit');
    console.log(`${persona.id}: roles ${persona.staffRoles.join(', ')} in force`);
  }
} catch (error) {
  await client.query('rollback').catch(() => undefined);
  console.error(`Provisioning failed: ${error.message}`);
  process.exitCode = 1;
} finally {
  await client.end();
}

/**
 * The persona's authenticator: one ACTIVE TOTP factor holding the seed the harness also has.
 *
 * Re-sealed on every run, which is deliberate. The blob carries `lastStep`, the replay guard the
 * login path advances each time a code is accepted; re-sealing resets it to null, so a persona that
 * signed in two minutes ago can sign in again without presenting a step the server has already spent.
 */
async function sealAuthenticator(client, persona, userId) {
  const sealed = Buffer.from(encrypt(encryptionKey, JSON.stringify(buildTotpBlob(seeds[persona.id]))));
  const found = await client.query(
    `select id from identity.mfa_factors
      where user_id = $1 and factor_type = 'TOTP' and revoked_at is null`,
    [userId],
  );
  if (found.rowCount > 0) {
    await client.query(
      `update identity.mfa_factors
          set secret_enc = $2, status = 'ACTIVE', is_default = true, verified_at = now(), last_used_at = null
        where id = $1`,
      [found.rows[0].id, sealed],
    );
    return 'authenticator refreshed';
  }
  await client.query(
    `insert into identity.mfa_factors (id, user_id, factor_type, status, label, secret_enc, is_default, verified_at)
     values ($1,$2,'TOTP','ACTIVE','staging-check',$3,true, now())`,
    [randomUUID(), userId, sealed],
  );
  return 'authenticator enrolled';
}

/**
 * A company of the persona's own, and an INVITED membership in it.
 *
 * Never the default company. `logistics_companies.is_default` marks Komtru Park, and a member of
 * Park is refused every team call with PARK_TEAM_MANAGED_BY_STAFF and bounced out of the portal to
 * park.komtru.com — so a persona attached there proves nothing and leaves the app under check.
 */
async function attachToCompany(client, persona, userId) {
  const { name, role } = persona.logisticsCompany;
  const existing = await client.query(
    'select id, is_default from logistics.logistics_companies where name = $1',
    [name],
  );
  if (existing.rows[0]?.is_default) {
    throw new Error(`${persona.id}: "${name}" is the default company and no persona may join it.`);
  }
  const companyId = existing.rows[0]?.id ?? randomUUID();
  if (existing.rowCount === 0) {
    await client.query(
      `insert into logistics.logistics_companies (id, name, status, is_default, created_by_user_id)
       values ($1,$2,'ENABLED',false,$3)`,
      [companyId, name, userId],
    );
  } else {
    await client.query(
      `update logistics.logistics_companies set status = 'ENABLED', updated_at = now() where id = $1`,
      [companyId],
    );
  }

  // One live membership per user per company, and one ACTIVE membership per user anywhere: a second
  // run must refresh the row it already made rather than trip either partial unique index.
  const member = await client.query(
    `select id, status from logistics.logistics_company_members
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
    return `invited to "${name}" as ${role}`;
  }
  await client.query('update logistics.logistics_company_members set role = $2 where id = $1', [
    member.rows[0].id,
    role,
  ]);
  return `already ${member.rows[0].status.toLowerCase()} at "${name}" as ${role}`;
}

/**
 * A staff role, as a fixture grant that says so in its own audit column.
 *
 * Staging has never held a staff account: the real path is an invitation to an address, and every
 * persona address is on a TLD that resolves nowhere. So the grant is written, with the same
 * four-eyes columns the trigger checks — and refused outright for a role that needs a second
 * approver, because inventing an approver is where a fixture would stop being honest.
 */
async function grantRole(client, { userId, roleCode, grantedBy, personaId }) {
  const role = await client.query('select code, requires_dual_approval from identity.roles where code = $1', [
    roleCode,
  ]);
  if (role.rowCount === 0) {
    throw new Error(`${personaId}: there is no role "${roleCode}" on this host. Has db:migrate run?`);
  }
  if (role.rows[0].requires_dual_approval) {
    throw new Error(
      `${personaId}: "${roleCode}" needs a second approver, and a fixture cannot invent one. ` +
        'Pick a role that does not, or have the owner grant it by hand.',
    );
  }
  await client.query(
    `insert into identity.admin_role_assignments (id, user_id, role_code, granted_by, reason)
     values ($1,$2,$3,$4,$5)
     on conflict do nothing`,
    [
      randomUUID(),
      userId,
      roleCode,
      grantedBy,
      'staging-check fixture: the persona a staging check signs in as. ' +
        'Written by tools/staging-check/scripts/provision-personas.mjs, not granted by a person.',
    ],
  );
}

async function upsertContact(client, spec) {
  // Stand every other row on this channel down first. A persona whose address changed — which every
  // persona's did on 2026-12-05 — would otherwise leave two rows both claiming to be primary, and
  // `user_emails_one_primary` would fail the run with a constraint name instead of a sentence.
  await client.query(`update ${spec.table} set is_primary = false where user_id = $1`, [spec.values[0]]);
  const found = await client.query(`select id from ${spec.table} where ${spec.where}`, spec.values);
  if (found.rowCount > 0) {
    await client.query(`update ${spec.table} set is_primary = true, verified_at = now() where id = $1`, [
      found.rows[0].id,
    ]);
    return found.rows[0].id;
  }
  const id = randomUUID();
  const inserted = await client.query(spec.insert, spec.insertValues(id));
  return inserted.rows[0].id;
}
