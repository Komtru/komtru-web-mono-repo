// The coverage rule itself (T-093, design §7.8), pure. No database, no Redis.
import { describe, expect, it } from 'vitest';
import {
  COVERAGE_TTL_SECONDS,
  coverageKey,
  decodeCoverage,
  encodeCoverage,
  isCovered,
  type CoverageHub,
} from '../../../src/modules/park/domain/coverage.js';

const hub = (over: Partial<CoverageHub> = {}): CoverageHub => ({
  status: 'ACTIVE',
  operatingState: 'OPEN',
  hasReceivingAgent: true,
  hasReleasingAgent: true,
  ...over,
});

describe('park coverage rules (T-093)', () => {
  it('covers a city from an active, open hub with both kinds of agent', () => {
    expect(isCovered(hub())).toBe(true);
  });

  it('refuses a hub that is not ACTIVE, whatever its agents can do', () => {
    expect(isCovered(hub({ status: 'PENDING' }))).toBe(false);
    expect(isCovered(hub({ status: 'SUSPENDED' }))).toBe(false);
  });

  it('refuses a hub that is not taking parcels right now', () => {
    for (const operatingState of ['CLOSED', 'FULL', 'UNABLE_TO_RECEIVE'] as const) {
      expect(isCovered(hub({ operatingState }))).toBe(false);
    }
  });

  it('needs both flags: a hub nobody can release from is not coverage', () => {
    expect(isCovered(hub({ hasReleasingAgent: false }))).toBe(false);
    expect(isCovered(hub({ hasReceivingAgent: false }))).toBe(false);
  });

  it('round-trips a cached answer, and treats anything else as a miss', () => {
    expect(decodeCoverage(encodeCoverage(true))).toBe(true);
    expect(decodeCoverage(encodeCoverage(false))).toBe(false);
    expect(decodeCoverage(null)).toBeUndefined();
    expect(decodeCoverage('yes')).toBeUndefined();
  });

  it('keys a city under its own prefix, and expires in minutes rather than hours', () => {
    expect(coverageKey('park:coverage:city', 'abc')).toBe('park:coverage:city:abc');
    expect(COVERAGE_TTL_SECONDS).toBeLessThanOrEqual(600);
  });
});
