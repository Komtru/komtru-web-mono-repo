// A TOTP code, computed locally, for a walk that has to get past a second factor.
//
// Why this exists at all. Staff sign-in on the console is two steps and the second one is not
// optional: `IDENTITY_STAFF_REQUIRE_MFA=true` on staging, and the form refuses a session that a
// password alone produced. A walk that drives the console therefore has to present a real code.
//
// The honest way to do that is the same shape as the password: the harness HOLDS the factor's seed,
// as a secret in the environment, and the provisioner seals that same seed into `mfa_factors` with
// the backend's own encryption. Nothing is read back out of the database and nothing is bypassed —
// the persona genuinely has an authenticator, and this file is it.
//
// RFC 6238 over RFC 4226, re-implemented rather than depended on, for the same reason the backend's
// `domain/mfa/totp.ts` is: the specification publishes test vectors, so forty lines of arithmetic
// over `node:crypto` can be PROVED, and the authentication path grows no dependency tree.
import crypto from 'node:crypto';

export const TOTP_STEP_SECONDS = 30;
export const TOTP_DIGITS = 6;

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export class BadSecret extends Error {}

/** RFC 4648 base32, tolerant of the spaces, hyphens, lower case and `=` a human would paste. */
export function base32Decode(value: string): Buffer | null {
  const cleaned = value.replace(/[\s-]/g, '').replace(/=+$/, '').toUpperCase();
  if (cleaned.length === 0) return null;

  const bytes: number[] = [];
  let bits = 0;
  let acc = 0;
  for (const character of cleaned) {
    const index = ALPHABET.indexOf(character);
    if (index === -1) return null;
    acc = (acc << 5) | index;
    bits += 5;
    if (bits >= 8) {
      bytes.push((acc >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  if (bits >= 5 || (acc & ((1 << bits) - 1)) !== 0) return null;
  return Buffer.from(bytes);
}

export const base32Encode = (bytes: Buffer): string => {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
};

export const totpStep = (atMs: number): number => Math.floor(atMs / 1000 / TOTP_STEP_SECONDS);

/** RFC 4226 §5.3: HMAC the counter, dynamic truncation, reduce to six digits. */
export function totpCodeAt(secretBase32: string, step: number): string {
  const key = base32Decode(secretBase32);
  if (key === null) throw new BadSecret('The TOTP secret is not base32.');

  const counter = Buffer.alloc(8);
  counter.writeUInt32BE(Math.floor(step / 2 ** 32), 0);
  counter.writeUInt32BE(step >>> 0, 4);

  const digest = crypto.createHmac('sha1', key).update(counter).digest();
  const offset = (digest[digest.length - 1] as number) & 0x0f;
  const binary =
    (((digest[offset] as number) & 0x7f) << 24) |
    ((digest[offset + 1] as number) << 16) |
    ((digest[offset + 2] as number) << 8) |
    (digest[offset + 3] as number);
  return (binary % 10 ** TOTP_DIGITS).toString().padStart(TOTP_DIGITS, '0');
}

export const totpNow = (secretBase32: string, atMs: number = Date.now()): string =>
  totpCodeAt(secretBase32, totpStep(atMs));

/**
 * Milliseconds until the current step rolls over.
 *
 * The backend spends a step when it accepts it and refuses that step and every earlier one
 * afterwards, so a walk that signs the same persona in twice inside thirty seconds would present a
 * code the server has already burnt. A caller that waits this out gets a fresh one.
 */
export const msUntilNextStep = (atMs: number = Date.now()): number =>
  (totpStep(atMs) + 1) * TOTP_STEP_SECONDS * 1000 - atMs;

/**
 * The persona's authenticator seed, from the environment. Read at the moment of use, never stored.
 *
 * Per-persona only: there is no shared fallback, because two personas sharing one seed would share
 * one replay guard and the second sign-in of a run would be refused for a reason nobody could see.
 */
export function totpSecretFor(personaId: string, env: NodeJS.ProcessEnv = process.env): string | null {
  const secret = env[`KOMTRU_STAGING_CHECK_TOTP_${personaId.toUpperCase()}`];
  if (secret === undefined || secret.trim() === '') return null;
  if (base32Decode(secret) === null) {
    throw new BadSecret(
      `KOMTRU_STAGING_CHECK_TOTP_${personaId.toUpperCase()} is set but is not base32. ` +
        'It is the authenticator seed the provisioner sealed; re-export it from docs/specs/backend-apis.env.',
    );
  }
  return secret.trim();
}
