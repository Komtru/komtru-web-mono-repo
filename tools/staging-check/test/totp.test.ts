import { describe, expect, it } from 'vitest';

import {
  BadSecret,
  base32Decode,
  base32Encode,
  msUntilNextStep,
  totpCodeAt,
  totpNow,
  totpSecretFor,
  totpStep,
} from '../src/totp.ts';

// RFC 6238 Appendix B, the SHA-1 rows. The published vectors are eight digits; the six-digit code
// a Komtru factor uses is the low six of the same truncation, which is what these assert.
const RFC_SECRET = base32Encode(Buffer.from('12345678901234567890', 'ascii'));

describe('TOTP, against the published vectors', () => {
  it('agrees with RFC 6238 at every SHA-1 test time', () => {
    const vectors: [number, string][] = [
      [59, '94287082'],
      [1_111_111_109, '07081804'],
      [1_111_111_111, '14050471'],
      [1_234_567_890, '89005924'],
      [2_000_000_000, '69279037'],
    ];
    for (const [seconds, eightDigits] of vectors) {
      expect(totpCodeAt(RFC_SECRET, totpStep(seconds * 1000))).toBe(eightDigits.slice(-6));
    }
  });

  it('holds the step for thirty seconds and then moves on', () => {
    expect(totpStep(0)).toBe(0);
    expect(totpStep(29_999)).toBe(0);
    expect(totpStep(30_000)).toBe(1);
    expect(msUntilNextStep(30_000)).toBe(30_000);
    expect(msUntilNextStep(45_000)).toBe(15_000);
  });

  it('computes the code for right now from the same arithmetic', () => {
    const at = 1_234_567_890_000;
    expect(totpNow(RFC_SECRET, at)).toBe(totpCodeAt(RFC_SECRET, totpStep(at)));
  });

  it('refuses a secret that is not base32 rather than returning a code that cannot work', () => {
    expect(() => totpCodeAt('not base 32!', 0)).toThrow(BadSecret);
  });
});

describe('base32', () => {
  it('round-trips, and tolerates the spacing a human would paste', () => {
    const bytes = Buffer.from('12345678901234567890', 'ascii');
    const encoded = base32Encode(bytes);
    expect(base32Decode(encoded)?.equals(bytes)).toBe(true);
    expect(base32Decode(`${encoded.slice(0, 4)} ${encoded.slice(4)}`.toLowerCase())?.equals(bytes)).toBe(
      true,
    );
  });

  it('returns null for a character outside the alphabet', () => {
    expect(base32Decode('ABC1')).toBeNull();
    expect(base32Decode('')).toBeNull();
  });
});

describe('the seed in the environment', () => {
  it('is per persona, with no shared fallback that two personas could burn between them', () => {
    expect(totpSecretFor('trustops', {})).toBeNull();
    expect(totpSecretFor('trustops', { KOMTRU_STAGING_CHECK_TOTP_TRUSTOPS: RFC_SECRET })).toBe(RFC_SECRET);
    // A seed for one persona is not a seed for another.
    expect(totpSecretFor('buyer', { KOMTRU_STAGING_CHECK_TOTP_TRUSTOPS: RFC_SECRET })).toBeNull();
  });

  it('refuses a seed that is set but unusable, rather than failing at the code field', () => {
    expect(() => totpSecretFor('trustops', { KOMTRU_STAGING_CHECK_TOTP_TRUSTOPS: 'nope!' })).toThrow(
      BadSecret,
    );
  });

  it('holds no seed of its own', async () => {
    const source = await import('node:fs/promises').then((fs) =>
      fs.readFile(new URL('../src/totp.ts', import.meta.url), 'utf8'),
    );
    expect(source).not.toMatch(/KOMTRU_STAGING_CHECK_TOTP_[A-Z]+\s*=\s*['"]/);
  });
});
