import { describe, expect, it } from 'vitest';

import {
  assertSafeUrl,
  assertStagingUrl,
  LOCAL_TARGETS,
  PRODUCTION_HOSTS,
  TARGETS,
  UnsafeTarget,
  targetFor,
} from '../src/targets.ts';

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

/**
 * The local environment, and the one thing that must stay true about it: adding localhost widened
 * nothing. These are written as the inverse of the tests above — the same production hosts, asked
 * again with `--env local` — because "we added a second allowlist and forgot the refusal on it" is
 * the exact mistake this file exists to make impossible.
 */
describe('the local environment', () => {
  it.each(PRODUCTION_HOSTS)('still refuses https://%s with --env local', (host) => {
    expect(() => assertSafeUrl(`https://${host}/home`, 'local')).toThrow(UnsafeTarget);
    expect(() => assertSafeUrl(`https://${host}/home`, 'local')).toThrow(/that is production/);
  });

  it('refuses the staging hosts too, because a local run drives this machine', () => {
    for (const target of TARGETS) {
      expect(() => assertSafeUrl(target.app, 'local')).toThrow(/not a known local host/);
    }
  });

  it('allows each local app and the local API', () => {
    for (const target of LOCAL_TARGETS) {
      expect(assertSafeUrl(target.app, 'local').host).toBe(new URL(target.app).host);
      expect(assertSafeUrl(target.api, 'local').host).toBe(new URL(target.api).host);
    }
  });

  it('refuses a host that is not loopback, however it got into the table', () => {
    // Not reachable through LOCAL_TARGETS today; the check is the brace that keeps it unreachable.
    expect(() => assertSafeUrl('http://192.168.1.10:3001/', 'local')).toThrow(/not a known local host/);
  });

  it('refuses localhost on a port nobody allowlisted', () => {
    expect(() => assertSafeUrl('http://localhost:9999/', 'local')).toThrow(/not a known local host/);
  });

  it('keeps http out of a staging run and lets it into a local one', () => {
    expect(() => assertSafeUrl('http://localhost:3001/', 'staging')).toThrow(/not a known staging host/);
    expect(assertSafeUrl('http://localhost:3001/', 'local').protocol).toBe('http:');
  });

  it('holds no production host and no remote host in the local allowlist', () => {
    for (const target of LOCAL_TARGETS) {
      for (const url of [target.app, target.api]) {
        expect(PRODUCTION_HOSTS).not.toContain(new URL(url).host);
        expect(['localhost', '127.0.0.1']).toContain(new URL(url).hostname);
      }
    }
  });

  it('allows the alternate loopback ports a second worktree forces a run onto', () => {
    // The reason they exist: 3001 is often another checkout's branch, so a walk that must prove
    // THIS worktree's code serves it elsewhere and overrides the origin.
    expect(assertSafeUrl('http://localhost:3011/', 'local').host).toBe('localhost:3011');
    expect(assertSafeUrl('http://127.0.0.1:3015/', 'local').host).toBe('127.0.0.1:3015');
  });

  it('does not let the alternate ports into a staging run', () => {
    expect(() => assertSafeUrl('http://localhost:3011/', 'staging')).toThrow(/not a known staging host/);
    expect(() => assertSafeUrl('https://localhost:3011/', 'staging')).toThrow(/not a known staging host/);
  });

  it('still refuses an alternate port that is not on this machine', () => {
    expect(() => assertSafeUrl('http://192.168.1.10:3011/', 'local')).toThrow(/not a known local host/);
  });

  it('names the local targets when asked for one that is not there', () => {
    // `logistics` IS a local target since F-065's check; `web-site` has never been one, because no
    // walk drives the marketing site.
    expect(() => targetFor('web-site', 'local')).toThrow(/on the local stack/);
    expect(targetFor('app', 'local')).toMatchObject({ app: 'http://localhost:3001' });
    expect(targetFor('logistics', 'local')).toMatchObject({ app: 'http://localhost:3003' });
  });
});
