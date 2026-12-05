// What may be written to browser storage, and what may never be.
//
// The console caches one thing across a reload: who the signed-in staff member is and what they may
// see, so the rail can be drawn without waiting for `GET /admin/me`. EVERYTHING else the console
// reads is somebody's case: disputes, identity verifications, trades, Park applications, payments.
// None of it may be persisted, and the default of a cache persister is to persist all of it — so
// the filter is the whole safety story and is tested as a pure function rather than through a
// provider that would make a miss hard to see.
import { describe, expect, it } from 'vitest';
import { CACHE_MAX_AGE_MS, OPS_CACHE_KEY, shouldPersistQuery } from '../src/shell/persistence';

const query = (queryKey: readonly unknown[], status = 'success') =>
  ({ queryKey, state: { status } }) as never;

describe('what the ops console persists', () => {
  it('persists the signed-in staff member and their permissions', () => {
    expect(shouldPersistQuery(query(['staff', 'me']))).toBe(true);
  });

  it.each([
    [['disputes', 'list']],
    [['identity', 'verification', 'req-1']],
    [['trades', 'KMT-1']],
    [['park', 'applications']],
    [['park', 'application', 'app-1']],
    [['logistics', 'packages']],
    [['payments', 'list']],
    [['cases', 'mine']],
    [['risk', 'case-1']],
    [['merchant', 'awaiting']],
    [['audit', 'list']],
    // A key that merely starts the same way is not the one query allowed through.
    [['staff', 'me', 'sessions']],
    [['staff', 'list']],
    [['staff']],
  ])('never persists %j', (key) => {
    expect(shouldPersistQuery(query(key))).toBe(false);
  });

  it('does not persist a failed or still-loading answer as though it were one', () => {
    expect(shouldPersistQuery(query(['staff', 'me'], 'error'))).toBe(false);
    expect(shouldPersistQuery(query(['staff', 'me'], 'pending'))).toBe(false);
  });

  it('expires the stored copy, so a laptop left alone does not draw a rail from last week', () => {
    expect(CACHE_MAX_AGE_MS).toBeGreaterThan(0);
    expect(CACHE_MAX_AGE_MS).toBeLessThanOrEqual(60 * 60 * 1000);
  });

  it('names the store so sign-out can remove exactly it', () => {
    expect(OPS_CACHE_KEY).toMatch(/komtru/);
  });
});
