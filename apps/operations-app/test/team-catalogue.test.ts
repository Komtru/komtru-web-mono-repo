import { describe, expect, it } from 'vitest';
import { fileURLToPath } from 'node:url';
import { GRANTS, PERMISSIONS, ROLES, ROLE_CODES, type RoleCode } from '../src/team/catalogue';
import {
  DOMAINS,
  actionLabel,
  coverage,
  domainOf,
  grantLabel,
  grantsOf,
  invitationTone,
  reasonOk,
  roleBySlug,
  roleSlug,
} from '../src/team/format';

// The backend's catalogue, imported by path. It lives outside this app's `rootDir`, so a static import
// would break the typecheck; it imports nothing itself, so loading it here costs nothing.
interface Backend {
  ROLE_CODES: readonly string[];
  PERMISSION_CODES: readonly string[];
  ROLES: readonly { code: string; name: string; description: string; requiresDualApproval: boolean }[];
  PERMISSIONS: readonly {
    code: string;
    description: string;
    isFinancial: boolean;
    isDestructive: boolean;
  }[];
  grantFor: (role: string, permission: string) => 'DENY' | 'ALLOW' | { allow: true; condition: string };
  CATALOGUE_COUNTS: { grantsByRole: Record<string, number> };
}
const backend = (await import(
  fileURLToPath(new URL('../../backend-api/src/modules/identity/domain/rbac/catalog.ts', import.meta.url))
)) as Backend;

describe('the role catalogue copy', () => {
  it('is the backend’s roles, in order, with the dual-approval flag', () => {
    expect(ROLES.map((r) => [r.code, r.name, r.description, r.requiresDualApproval])).toEqual(
      backend.ROLES.map((r) => [r.code, r.name, r.description, r.requiresDualApproval]),
    );
    expect([...ROLE_CODES]).toEqual([...backend.ROLE_CODES]);
  });

  it('is the backend’s permissions, with what each one is', () => {
    expect(PERMISSIONS.map((p) => [p.code, p.description, p.isFinancial, p.isDestructive])).toEqual(
      backend.PERMISSIONS.map((p) => [p.code, p.description, p.isFinancial, p.isDestructive]),
    );
  });

  it('is the backend’s matrix, cell for cell', () => {
    for (const role of backend.ROLE_CODES) {
      for (const code of backend.PERMISSION_CODES) {
        const real = backend.grantFor(role, code);
        const copy = (GRANTS[role as RoleCode] as Record<string, string | undefined>)[code];
        if (real === 'DENY') expect(copy, `${role} ${code}`).toBeUndefined();
        else expect(copy, `${role} ${code}`).toBe(real === 'ALLOW' ? 'ALLOW' : real.condition);
      }
    }
  });

  it('holds as many grants per role as the backend counts', () => {
    for (const role of backend.ROLE_CODES) {
      expect(grantsOf(role as RoleCode).length).toBe(backend.CATALOGUE_COUNTS.grantsByRole[role]);
    }
  });
});

describe('the words around the catalogue', () => {
  it('names a role by a slug that finds it again', () => {
    expect(roleSlug('FINANCE_ADMIN')).toBe('finance-admin');
    expect(roleBySlug('finance-admin')?.name).toBe('Finance admin');
    expect(roleBySlug('nobody')).toBeUndefined();
    for (const role of ROLES) expect(roleBySlug(roleSlug(role.code))?.code).toBe(role.code);
  });

  it('groups every permission under a domain and counts what a role holds in it', () => {
    expect(DOMAINS).toContain('role');
    expect(domainOf('user.view_pii')).toBe('user');
    expect(coverage('FINANCE_ADMIN', 'payout').held).toBeGreaterThan(0);
    expect(coverage('READ_ONLY', 'role')).toEqual({ held: 1, total: 3 });
    const everything = DOMAINS.reduce((sum, domain) => sum + coverage('SUPER_ADMIN', domain).total, 0);
    expect(everything).toBe(PERMISSIONS.length);
  });

  it('says what a conditional grant needs', () => {
    expect(grantLabel('ALLOW')).toBe('Allowed');
    expect(grantLabel('ADMIN_ACTION_APPROVAL')).toBe('Needs a second person’s approval');
  });

  it('says an action in words, and falls back to a readable form of one it does not know', () => {
    expect(actionLabel('ROLE_GRANT')).toBe('Grant a staff role');
    expect(actionLabel('LARGE_REFUND')).toBe('Release a refund');
    expect(actionLabel('SOME_NEW_ACTION')).toBe('Some new action');
  });

  it('asks for ten characters of reason, trimmed', () => {
    expect(reasonOk('too short')).toBe(false);
    expect(reasonOk('          x')).toBe(false);
    expect(reasonOk('Covering the settlement run')).toBe(true);
  });

  it('colours an invitation by where it stands', () => {
    expect(invitationTone('ACCEPTED')).toBe('resolved');
    expect(invitationTone('PENDING')).toBe('awaiting');
    expect(invitationTone('EXPIRED')).toBe('risk');
  });
});
