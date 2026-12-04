// The money guard. These are the tests that stand between a walk and somebody's card.
//
// They start no browser and touch no deployment, like every test here: what is checked is the rule
// and the interception, with a fake `Page` standing in for Playwright's. A fake rather than a real
// page on purpose — the thing worth proving is that the app is never handed a key the guard has
// refused, and that claim is about the ORDER of two calls, which a real browser would hide.
import { describe, expect, it, vi } from 'vitest';

import {
  INITIATE_PATH,
  LIVE_KEY_PREFIX,
  TEST_CARD,
  TEST_KEY_PREFIX,
  UnsafePaymentKey,
  assertTestPaymentKey,
  guardFunding,
  testCardExpiry,
} from '../src/payments.ts';
import { summariseFunding } from '../src/run.ts';

describe('which payment key a walk may open a checkout with', () => {
  it('accepts a test-mode key, which is the whole permission to pay', () => {
    expect(assertTestPaymentKey(`${TEST_KEY_PREFIX}abc123`)).toBe(`${TEST_KEY_PREFIX}abc123`);
    expect(assertTestPaymentKey(` ${TEST_KEY_PREFIX}abc123 `)).toBe(`${TEST_KEY_PREFIX}abc123`);
  });

  it('refuses a live key, and says what would happen next if it did not', () => {
    const live = `${LIVE_KEY_PREFIX}abc123`;
    expect(() => assertTestPaymentKey(live)).toThrow(UnsafePaymentKey);
    expect(() => assertTestPaymentKey(live)).toThrow(/LIVE Paystack key/);
    expect(() => assertTestPaymentKey(live)).toThrow(/real card being charged/);
  });

  it('refuses anything that is not a Paystack public key at all, as a different mistake', () => {
    expect(() => assertTestPaymentKey('sk_test_secret')).toThrow(/not a Paystack public key/);
    expect(() => assertTestPaymentKey('')).toThrow(/not a Paystack public key/);
    expect(() => assertTestPaymentKey('refused-by-staging-check')).toThrow(UnsafePaymentKey);
  });

  it('never puts the key it refused in the message', () => {
    // A public key is published to every browser that opens a checkout, so this is not a secret —
    // but a record does not need it, and a refusal that quotes it in full invites a copy-paste.
    const live = `${LIVE_KEY_PREFIX}0123456789abcdef`;
    const message = (() => {
      try {
        assertTestPaymentKey(live);
        return '';
      } catch (error) {
        return error instanceof Error ? error.message : '';
      }
    })();
    expect(message).not.toContain('0123456789abcdef');
  });
});

describe('the test card', () => {
  it('is the provider’s documented test card and nothing a person could own', () => {
    expect(TEST_CARD.number).toBe('4084084084084081');
    expect(TEST_CARD.cvv).toHaveLength(3);
  });

  it('expires in the future, so a walk never fails on a date nobody chose', () => {
    const expiry = testCardExpiry(new Date('2026-12-04T00:00:00Z'));
    expect(expiry).toEqual({ month: '12', year: '28' });
    expect(testCardExpiry(new Date('2098-01-01T00:00:00Z')).year).toBe('00');
  });
});

describe('which requests the guard watches', () => {
  it('matches the platform’s own initiate path, whatever trade is in it', () => {
    expect(INITIATE_PATH.test('/v1/trades/7a1f/payment/initiate')).toBe(true);
    expect(INITIATE_PATH.test('/v1/trades/KMT-9099538-NG/payment/initiate')).toBe(true);
  });

  it('leaves the reads and the confirm alone', () => {
    expect(INITIATE_PATH.test('/v1/trades/7a1f/payment/status')).toBe(false);
    expect(INITIATE_PATH.test('/v1/trades/7a1f/payment/confirm')).toBe(false);
    expect(INITIATE_PATH.test('/v1/trades/7a1f')).toBe(false);
  });
});

/** The two calls that matter, recorded in the order they were made. */
function fakePage(body: unknown, ok = true, status = ok ? 200 : 403) {
  const calls: string[] = [];
  let handler: ((route: unknown) => Promise<void>) | undefined;
  const page = {
    route: (_matcher: unknown, given: (route: unknown) => Promise<void>) => {
      handler = given;
      return Promise.resolve();
    },
  };
  const route = {
    fetch: () => {
      calls.push('fetch');
      return Promise.resolve({
        ok: () => ok,
        status: () => status,
        json: () => Promise.resolve(body),
      });
    },
    fulfill: (options: { json?: unknown }) => {
      calls.push(options.json === undefined ? 'fulfill:as-given' : 'fulfill:rewritten');
      return Promise.resolve();
    },
  };
  return {
    calls,
    report: guardFunding(page as unknown as Parameters<typeof guardFunding>[0]),
    run: async () => {
      await handler?.(route);
    },
    fulfilled: () => route,
  };
}

describe('the guard on a checkout the deployment issues', () => {
  it('hands a test-key checkout to the app untouched, and records the mode', async () => {
    const fake = fakePage({ inline: { key: `${TEST_KEY_PREFIX}abc`, amount: 5000 } });
    await fake.run();
    expect(fake.report).toEqual({ seen: true, mode: 'test' });
    expect(fake.calls).toEqual(['fetch', 'fulfill:as-given']);
  });

  it('rewrites a live-key checkout so Paystack can never open it, and says why', async () => {
    const fake = fakePage({ inline: { key: `${LIVE_KEY_PREFIX}abc`, amount: 5000 } });
    await fake.run();
    expect(fake.report.seen).toBe(true);
    expect(fake.report.mode).toBe('unknown');
    expect(fake.report.refusal).toMatch(/LIVE Paystack key/);
    // The app is answered — never aborted, which would read as a dropped connection — and what it is
    // answered WITH is not the key the deployment sent.
    expect(fake.calls).toEqual(['fetch', 'fulfill:rewritten']);
  });

  it('reads the key before the app is answered, which is the whole point of intercepting', async () => {
    const fake = fakePage({ inline: { key: `${LIVE_KEY_PREFIX}abc` } });
    await fake.run();
    expect(fake.calls.indexOf('fetch')).toBeLessThan(fake.calls.indexOf('fulfill:rewritten'));
  });

  it('passes the platform’s own refusal straight through, and records it in its own words', async () => {
    // The distinction this test exists for: the platform declining to issue a checkout is NOT the
    // harness refusing a key, and it is not "nobody asked" either. The first run of F-024 recorded
    // a 403 as "the deployment was never asked for a checkout", which was false about the one fact
    // the reader needed.
    const fake = fakePage(
      {
        title: 'The seller is not identity-verified yet',
        detail: 'A trade cannot be funded until the seller has completed identity verification.',
      },
      false,
      403,
    );
    await fake.run();
    expect(fake.report.seen).toBe(false);
    expect(fake.report.refusal).toBeUndefined();
    expect(fake.report.declined).toBe(
      '403 — The seller is not identity-verified yet: A trade cannot be funded until the seller has completed identity verification.',
    );
    expect(fake.calls).toEqual(['fetch', 'fulfill:as-given']);
  });

  it('records a refusal with no problem body as its status alone', async () => {
    const fake = fakePage('not json at all', false, 502);
    await fake.run();
    expect(fake.report.declined).toBe('502');
  });

  it('treats an answer with no key as no checkout rather than as a pass', async () => {
    const fake = fakePage({ inline: {} });
    await fake.run();
    expect(fake.report.seen).toBe(true);
    expect(fake.report.mode).toBe('unknown');
    expect(fake.report.refusal).toMatch(/not a Paystack public key/);
  });

  it('installs itself on the page it is given', () => {
    const route = vi.fn(() => Promise.resolve());
    guardFunding({ route } as unknown as Parameters<typeof guardFunding>[0]);
    expect(route).toHaveBeenCalledOnce();
  });
});

describe('what the record is told about the money', () => {
  it('says nothing was issued when no actor was ever asked for a checkout', () => {
    expect(summariseFunding([{ seen: false, mode: 'unknown' }])).toEqual({ seen: false, mode: 'unknown' });
  });

  it('carries the platform’s own decline, so the record cannot say nobody asked', () => {
    expect(
      summariseFunding([
        { seen: false, mode: 'unknown' },
        { seen: false, mode: 'unknown', declined: '403 — The seller is not identity-verified yet' },
      ]).declined,
    ).toBe('403 — The seller is not identity-verified yet');
  });

  it('reports test mode when any actor’s checkout was a test one', () => {
    expect(
      summariseFunding([
        { seen: false, mode: 'unknown' },
        { seen: true, mode: 'test' },
      ]),
    ).toEqual({ seen: true, mode: 'test' });
  });

  it('carries the refusal, which is what turns the whole run red', () => {
    expect(summariseFunding([{ seen: true, mode: 'unknown', refusal: 'a LIVE Paystack key' }]).refusal).toBe(
      'a LIVE Paystack key',
    );
  });
});
