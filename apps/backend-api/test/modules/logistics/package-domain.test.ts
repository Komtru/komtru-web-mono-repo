// T-087's pure pipeline rules (m2 §6). Every stage is named here, and every jump that is not the
// next one is refused here, so no controller ever decides a transition with an `if`.
import { describe, expect, it } from 'vitest';
import {
  PACKAGE_STATUSES,
  TERMINAL_PACKAGE_STATUSES,
  advanceTargets,
  canTransitionPackage,
  invalidPackageTransition,
  isLivePackage,
  nextPackageStatus,
  requiresTrackingNumber,
  type PackageStatus,
} from '../../../src/modules/logistics/domain/package.js';

const OTHERS = (status: PackageStatus): PackageStatus[] =>
  PACKAGE_STATUSES.filter((candidate) => candidate !== status);

describe('the package pipeline (m2 §6)', () => {
  it('walks REQUESTED to DELIVERED one stage at a time', () => {
    expect(nextPackageStatus('REQUESTED')).toBe('ACCEPTED');
    expect(nextPackageStatus('ACCEPTED')).toBe('PICKED_UP');
    expect(nextPackageStatus('PICKED_UP')).toBe('PACKAGED');
    expect(nextPackageStatus('PACKAGED')).toBe('SHIPPED');
    expect(nextPackageStatus('SHIPPED')).toBe('DELIVERED');
  });

  it('ends at DELIVERED and at REJECTED', () => {
    expect(nextPackageStatus('DELIVERED')).toBeNull();
    expect(nextPackageStatus('REJECTED')).toBeNull();
    expect([...TERMINAL_PACKAGE_STATUSES].sort()).toEqual(['DELIVERED', 'REJECTED']);
    for (const status of TERMINAL_PACKAGE_STATUSES) expect(isLivePackage(status)).toBe(false);
    for (const status of PACKAGE_STATUSES.filter((s) => !isLivePackage(s))) {
      expect(TERMINAL_PACKAGE_STATUSES).toContain(status);
    }
  });

  it('allows only the next stage from each status, and rejection only from REQUESTED', () => {
    const allowed: Record<PackageStatus, PackageStatus[]> = {
      REQUESTED: ['ACCEPTED', 'REJECTED'],
      ACCEPTED: ['PICKED_UP'],
      PICKED_UP: ['PACKAGED'],
      PACKAGED: ['SHIPPED'],
      SHIPPED: ['DELIVERED'],
      DELIVERED: [],
      REJECTED: [],
    };
    for (const from of PACKAGE_STATUSES) {
      for (const to of PACKAGE_STATUSES) {
        expect(canTransitionPackage(from, to), `${from} -> ${to}`).toBe(allowed[from].includes(to));
      }
    }
  });

  // The acceptance criterion, read literally: a jump out of EVERY stage is a 409.
  it.each(PACKAGE_STATUSES)('refuses every out-of-order jump out of %s with a 409', (from) => {
    const legal = OTHERS(from).filter((to) => canTransitionPackage(from, to));
    for (const to of OTHERS(from).filter((candidate) => !legal.includes(candidate))) {
      expect(canTransitionPackage(from, to), `${from} -> ${to}`).toBe(false);
      const error = invalidPackageTransition(from, to);
      expect(error.status).toBe(409);
      expect(error.code).toBe('INVALID_TRANSITION');
    }
  });

  it('never allows a package to move to the status it is already in', () => {
    for (const status of PACKAGE_STATUSES) expect(canTransitionPackage(status, status)).toBe(false);
  });

  it('offers only the three advance stages, never accept, reject or deliver', () => {
    expect([...advanceTargets]).toEqual(['PICKED_UP', 'PACKAGED', 'SHIPPED']);
  });

  it('requires a tracking number at SHIPPED and nowhere else', () => {
    expect(requiresTrackingNumber('SHIPPED')).toBe(true);
    for (const status of OTHERS('SHIPPED')) expect(requiresTrackingNumber(status)).toBe(false);
  });
});
