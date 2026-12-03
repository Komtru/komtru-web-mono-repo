import { describe, expect, it } from 'vitest';

import { assertStagingUrl, PRODUCTION_HOSTS, TARGETS, UnsafeTarget, targetFor } from '../src/targets.ts';

describe('the production guard', () => {
  it.each(PRODUCTION_HOSTS)('refuses https://%s', (host) => {
    expect(() => assertStagingUrl(`https://${host}/passport/someone`)).toThrow(UnsafeTarget);
    expect(() => assertStagingUrl(`https://${host}/passport/someone`)).toThrow(/that is production/);
  });

  it('refuses a host nobody allowlisted, even one that reads like staging', () => {
    expect(() => assertStagingUrl('https://staging.komtru.com.evil.test/')).toThrow(
      /not a known staging host/,
    );
    expect(() => assertStagingUrl('https://new-staging.komtru.com/')).toThrow(/not a known staging host/);
  });

  it('refuses http, so a session is never sent in clear', () => {
    expect(() => assertStagingUrl('http://staging.komtru.com/')).toThrow(/https/);
  });

  it('refuses something that is not a URL', () => {
    expect(() => assertStagingUrl('staging.komtru.com')).toThrow(UnsafeTarget);
  });

  it('allows each staging app and its API', () => {
    for (const target of TARGETS) {
      expect(assertStagingUrl(target.app).host).toBe(new URL(target.app).host);
      expect(assertStagingUrl(target.api).host).toBe(new URL(target.api).host);
    }
  });

  it('is case-insensitive about the host', () => {
    expect(() => assertStagingUrl('https://APP.KOMTRU.COM/')).toThrow(/that is production/);
    expect(assertStagingUrl('https://STAGING.komtru.com/').host).toBe('staging.komtru.com');
  });
});

describe('targetFor', () => {
  it('names the known targets when asked for one that does not exist', () => {
    expect(() => targetFor('prod')).toThrow(/Known targets: app, ops, logistics/);
  });

  it('returns the app and the API for a known target', () => {
    expect(targetFor('app')).toMatchObject({
      app: 'https://staging.komtru.com',
      api: 'https://staging-api.komtru.com',
    });
  });

  it('holds no production host in the allowlist', () => {
    const hosts = TARGETS.flatMap((target) => [new URL(target.app).host, new URL(target.api).host]);
    for (const host of hosts) expect(PRODUCTION_HOSTS).not.toContain(host);
  });
});
