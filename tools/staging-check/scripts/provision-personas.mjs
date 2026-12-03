// Creates or refreshes the staging-check personas ON THE STAGING HOST. Nothing here runs locally.
//
//   { password, personas } on stdin; see docs/runbooks/staging-check.md for the exact ssh line.
//
// Why it writes rows rather than registering through the API: registration ends in an OTP, the OTP is
// stored hashed, and staging sends real email (MAILJET_SANDBOX=false). Driving the real sign-up would
// mean either a real inbox for every persona or reading a secret out of the database anyway — so the
// honest, cheapest path is to say plainly that the personas are fixtures, written with the backend's own
// code: the same argon2 parameters, the same username skeleton, the same email and phone normalisation,
// imported from the deployed `dist`. What the harness then proves is the login and everything after it.
//
// Refusals, in order: it will not run unless the host's IDENTITY_TOKEN_ISSUER is the staging API, and it
// will not touch a user whose handle is not in the registry it was handed.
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
//   { "password": "…", "personas": [ … ] }   <- pnpm staging-check --personas-json supplies the second half
// File descriptor 0, not '/dev/stdin': this runs under `sudo -u komtru`, and the path form opens
// /proc/self/fd/0, which still belongs to the ssh user and is refused.
const input = JSON.parse(readFileSync(process.argv[2] ?? 0, 'utf8'));
const password = input.password ?? process.env.KOMTRU_STAGING_CHECK_PASSWORD;
const personas = Array.isArray(input) ? input : input.personas;

if (!password || password.length < 16) {
  console.error('The password is missing, or shorter than 16 characters. Pass it as `password` on stdin.');
  process.exit(2);
}
if (!Array.isArray(personas) || personas.length === 0) {
  console.error('Pass the persona registry as `personas` on stdin (pnpm staging-check --personas-json).');
  process.exit(2);
}
for (const persona of personas) {
  if (!persona.email.endsWith('@komtru.invalid') || !persona.phone.startsWith('+442079460')) {
    console.error(
      `Refusing ${persona.id}: a persona must use a komtru.invalid address and a +442079460 number.`,
    );
    process.exit(2);
  }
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

await client.connect();
try {
  for (const persona of personas) {
    const email = normaliseEmail(persona.email);
    const phone = normalisePhone(persona.phone, 'GB');
    if (!phone) throw new Error(`${persona.id}: ${persona.phone} is not a valid number.`);
    const handle = persona.username.toLowerCase();

    await client.query('begin');
    const existing = await client.query('select id from identity.users where username = $1', [handle]);
    const userId = existing.rows[0]?.id ?? randomUUID();
    if (existing.rowCount === 0) {
      await client.query(
        `insert into identity.users (id, public_id, username, username_skeleton, username_set_at, status,
                                     verification_level, discoverable_by_username, terms_version, privacy_version,
                                     consent_recorded_at, registered_via)
         values ($1,$2,$3,$4, now(), 'ACTIVE', 'CONTACT_VERIFIED', true, $5, $6, now(), 'staging-check')`,
        [userId, generatePublicId(), handle, skeleton(handle), termsVersion, privacyVersion],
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

    await client.query('commit');
    console.log(`${persona.id}: @${handle} ready (${existing.rowCount === 0 ? 'created' : 'refreshed'})`);
  }
} catch (error) {
  await client.query('rollback').catch(() => undefined);
  console.error(`Provisioning failed: ${error.message}`);
  process.exitCode = 1;
} finally {
  await client.end();
}

async function upsertContact(client, spec) {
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
