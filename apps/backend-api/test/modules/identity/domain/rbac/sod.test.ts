// T-037: separation of duties at the permission layer. Pure functions, so the whole of M1 C5 and
// section 12.3's footnotes are exercised without a database.
import { describe, expect, it } from 'vitest';
import {
  DUAL_APPROVAL_ROLES,
  approvalSatisfies,
  MAX_ROLE_GRANT_DAYS,
  MAX_SUPER_ADMINS,
  TWO_STEP_ACTIONS,
  authorizeAdminAction,
  needsApproval,
  twoStepActionFor,
  validateRoleGrant,
  type ApprovalProof,
} from '../../../../../src/modules/identity/domain/rbac/sod.js';
import { PERMISSION_CODES, ROLES } from '../../../../../src/modules/identity/domain/rbac/catalog.js';

const trade = {
  tradePartyUserIds: ['buyer-user', 'seller-user'],
  sharesDeviceWithActor: false,
  sharesPayoutInstrumentWithActor: false,
};

const approval = (overrides: Partial<ApprovalProof> = {}): ApprovalProof => ({
  approvedByUserId: 'approver-user',
  approvedByRoles: ['OPERATIONS_ADMIN'],
  identityChallengeConfirmed: true,
  ...overrides,
});

describe('authorizeAdminAction: permission', () => {
  it('denies a role without the permission and an unknown permission', () => {
    expect(
      authorizeAdminAction({ actorUserId: 'staff', roles: ['READ_ONLY'], permission: 'user.suspend' }),
    ).toEqual({ allowed: false, reason: 'PERMISSION_DENIED' });
    expect(
      authorizeAdminAction({ actorUserId: 'staff', roles: ['SUPER_ADMIN'], permission: 'trade.refund' }),
    ).toEqual({ allowed: false, reason: 'PERMISSION_DENIED' });
    expect(authorizeAdminAction({ actorUserId: 'staff', roles: [], permission: 'user.view' })).toEqual({
      allowed: false,
      reason: 'PERMISSION_DENIED',
    });
  });

  it('allows a plain grant, and unions every role the actor holds', () => {
    expect(
      authorizeAdminAction({
        actorUserId: 'staff',
        roles: ['READ_ONLY', 'FRAUD_ANALYST'],
        permission: 'user.restrict',
        subjectUserId: 'someone',
      }),
    ).toEqual({ allowed: true });
  });
});

describe('authorizeAdminAction: self-action', () => {
  it('blocks a destructive action on the actor’s own account', () => {
    expect(
      authorizeAdminAction({
        actorUserId: 'staff',
        roles: ['OPERATIONS_ADMIN'],
        permission: 'user.suspend',
        subjectUserId: 'staff',
      }),
    ).toEqual({ allowed: false, reason: 'SELF_ACTION' });
  });

  it.each(['user.reinstate', 'capability.grant', 'mfa.reset', 'user.view_pii', 'role.grant'])(
    'blocks %s on the actor’s own account, destructive or not',
    (permission) => {
      expect(
        authorizeAdminAction({
          actorUserId: 'staff',
          roles: ['SUPER_ADMIN', 'OPERATIONS_ADMIN'],
          permission,
          subjectUserId: 'staff',
        }),
      ).toEqual({ allowed: false, reason: 'SELF_ACTION' });
    },
  );

  it.each(['user.view', 'user.search', 'session.view', 'audit.view', 'role.view'])(
    'allows the read %s on the actor’s own account',
    (permission) => {
      expect(
        authorizeAdminAction({
          actorUserId: 'staff',
          roles: ['SUPER_ADMIN'],
          permission,
          subjectUserId: 'staff',
        }),
      ).toEqual({ allowed: true });
    },
  );

  it('does not block a read on the actor’s own account', () => {
    expect(
      authorizeAdminAction({
        actorUserId: 'staff',
        roles: ['OPERATIONS_ADMIN'],
        permission: 'user.view',
        subjectUserId: 'staff',
      }),
    ).toEqual({ allowed: true });
  });
});

describe('authorizeAdminAction: self-dealing on a trade (M1 C5)', () => {
  it.each([
    { ...trade, tradePartyUserIds: ['staff-user', 'seller-user'] },
    { ...trade, sharesDeviceWithActor: true },
    { ...trade, sharesPayoutInstrumentWithActor: true },
  ])('denies a permitted action when the actor is connected to the trade: %o', (context) => {
    expect(
      authorizeAdminAction({
        actorUserId: 'staff-user',
        roles: ['OPERATIONS_ADMIN'],
        permission: 'trade.dispute_escalate',
        trade: context,
      }),
    ).toEqual({ allowed: false, reason: 'SELF_DEALING' });
  });

  it('allows it when no conflict exists', () => {
    expect(
      authorizeAdminAction({
        actorUserId: 'staff-user',
        roles: ['OPERATIONS_ADMIN'],
        permission: 'trade.dispute_escalate',
        trade,
      }),
    ).toEqual({ allowed: true });
  });

  it('still blocks it for an actor holding a role that would otherwise approve', () => {
    expect(
      authorizeAdminAction({
        actorUserId: 'staff-user',
        roles: ['DISPUTE_REVIEWER'],
        permission: 'dispute.decide',
        trade: { ...trade, tradePartyUserIds: ['staff-user'] },
      }),
    ).toEqual({ allowed: false, reason: 'SELF_DEALING' });
  });
});

describe('authorizeAdminAction: two-step actions', () => {
  const request = {
    actorUserId: 'staff-user',
    roles: ['OPERATIONS_ADMIN'],
    permission: 'mfa.reset',
    subjectUserId: 'subject-user',
  };

  it('refuses without an approval', () => {
    expect(authorizeAdminAction(request)).toEqual({ allowed: false, reason: 'APPROVAL_REQUIRED' });
  });

  it.each([
    ['the requester approving their own request', approval({ approvedByUserId: 'staff-user' })],
    ['the subject approving their own reset', approval({ approvedByUserId: 'subject-user' })],
    ['no identity challenge', approval({ identityChallengeConfirmed: false })],
    ['an approver who does not hold the permission', approval({ approvedByRoles: ['READ_ONLY'] })],
    ['an approver with no roles', approval({ approvedByRoles: [] })],
  ])('refuses %s', (_name, proof) => {
    expect(authorizeAdminAction({ ...request, approval: proof })).toEqual({
      allowed: false,
      reason: 'APPROVAL_REQUIRED',
    });
  });

  it('accepts a distinct, challenged approver who holds the permission', () => {
    expect(authorizeAdminAction({ ...request, approval: approval() })).toEqual({ allowed: true });
    expect(
      authorizeAdminAction({ ...request, approval: approval({ approvedByRoles: ['SUPPORT_LEAD'] }) }),
    ).toEqual({ allowed: true });
  });

  it('treats a forced username change as two-step although its grant is unconditional', () => {
    const forced = { ...request, roles: ['FRAUD_ANALYST'], permission: 'username.force_change' };
    expect(authorizeAdminAction(forced)).toEqual({ allowed: false, reason: 'APPROVAL_REQUIRED' });
    expect(
      authorizeAdminAction({ ...forced, approval: approval({ approvedByRoles: ['OPERATIONS_ADMIN'] }) }),
    ).toEqual({ allowed: true });
  });

  it('asks for the identity challenge only where the registry does (MFA reset, note 3)', () => {
    const unchallenged = approval({ identityChallengeConfirmed: false });
    expect(authorizeAdminAction({ ...request, approval: unchallenged })).toEqual({
      allowed: false,
      reason: 'APPROVAL_REQUIRED',
    });
    expect(
      authorizeAdminAction({
        ...request,
        roles: ['FRAUD_ANALYST'],
        permission: 'username.force_change',
        approval: unchallenged,
      }),
    ).toEqual({ allowed: true });
    expect(TWO_STEP_ACTIONS.MFA_RESET.identityChallenge).toBe(true);
  });

  it('checks self-dealing even when the approval is valid', () => {
    expect(
      authorizeAdminAction({
        ...request,
        permission: 'trade.cancel_override',
        approval: approval(),
        trade: { ...trade, tradePartyUserIds: ['staff-user'] },
      }),
    ).toEqual({ allowed: false, reason: 'SELF_DEALING' });
  });
});

describe('authorizeAdminAction: the section 12.3 footnote conditions', () => {
  const base = { actorUserId: 'agent', subjectUserId: 'customer' };

  it('footnote 1: unmasking PII needs an open ticket on that user', () => {
    const pii = { ...base, roles: ['SUPPORT_AGENT'], permission: 'user.view_pii' };
    expect(authorizeAdminAction(pii)).toEqual({ allowed: false, reason: 'CONDITION_NOT_MET' });
    expect(authorizeAdminAction({ ...pii, ticket: { open: false, referencesSubject: true } })).toEqual({
      allowed: false,
      reason: 'CONDITION_NOT_MET',
    });
    expect(authorizeAdminAction({ ...pii, ticket: { open: true, referencesSubject: false } })).toEqual({
      allowed: false,
      reason: 'CONDITION_NOT_MET',
    });
    expect(authorizeAdminAction({ ...pii, ticket: { open: true, referencesSubject: true } })).toEqual({
      allowed: true,
    });
  });

  it('footnote 1 does not apply to a role that holds the permission outright', () => {
    expect(
      authorizeAdminAction({
        ...base,
        roles: ['SUPPORT_AGENT', 'FRAUD_ANALYST'],
        permission: 'user.view_pii',
      }),
    ).toEqual({ allowed: true });
  });

  it('footnote 4: SUPPORT_LEAD closes only on a documented user request', () => {
    const close = { ...base, roles: ['SUPPORT_LEAD'], permission: 'user.close' };
    expect(authorizeAdminAction(close)).toEqual({ allowed: false, reason: 'CONDITION_NOT_MET' });
    expect(authorizeAdminAction({ ...close, ticket: { open: true, referencesSubject: true } })).toEqual({
      allowed: false,
      reason: 'CONDITION_NOT_MET',
    });
    expect(
      authorizeAdminAction({
        ...close,
        ticket: { open: true, referencesSubject: true, documentedUserRequest: true },
      }),
    ).toEqual({ allowed: true });
  });

  it('footnote 2: impersonation is allowed only inside a read-only, time-boxed session', () => {
    const view = { ...base, roles: ['SUPER_ADMIN'], permission: 'user.impersonate' };
    expect(authorizeAdminAction(view)).toEqual({ allowed: false, reason: 'CONDITION_NOT_MET' });
    expect(authorizeAdminAction({ ...view, readOnlyTimeBoxed: true })).toEqual({ allowed: true });
  });
});

describe('staff targets', () => {
  const base = { actorUserId: 'ops', subjectUserId: 'admin', subjectIsStaff: true };

  it.each(['user.suspend', 'user.reinstate', 'session.revoke', 'mfa.reset', 'username.force_change'])(
    'refuses %s on a staff subject unless the actor is SUPER_ADMIN',
    (permission) => {
      expect(authorizeAdminAction({ ...base, roles: ['OPERATIONS_ADMIN'], permission })).toEqual({
        allowed: false,
        reason: 'STAFF_TARGET',
      });
      expect(
        authorizeAdminAction({
          ...base,
          roles: ['OPERATIONS_ADMIN', 'SUPER_ADMIN'],
          permission,
          approval: approval(),
        }),
      ).toEqual({ allowed: true });
    },
  );

  it('still lets COMPLIANCE_OFFICER revoke a staff role (the offboarding path)', () => {
    expect(
      authorizeAdminAction({ ...base, roles: ['COMPLIANCE_OFFICER'], permission: 'role.revoke' }),
    ).toEqual({ allowed: true });
  });

  it('does not apply to a subject who is not staff', () => {
    expect(
      authorizeAdminAction({
        ...base,
        subjectIsStaff: false,
        roles: ['OPERATIONS_ADMIN'],
        permission: 'user.suspend',
      }),
    ).toEqual({ allowed: true });
  });
});

describe('the two-step registry', () => {
  it('names the actions the ticket lists plus the finance ones, each with a catalogued permission', () => {
    expect(Object.keys(TWO_STEP_ACTIONS).sort()).toEqual([
      'LARGE_REFUND',
      'MFA_RESET',
      'PAYOUT_RETRY',
      'RECONCILIATION_RESOLVE',
      'USERNAME_FORCE_CHANGE',
      'VERIFICATION_OVERRIDE',
    ]);
    for (const { permission } of Object.values(TWO_STEP_ACTIONS))
      expect(PERMISSION_CODES as readonly string[]).toContain(permission);
    expect(twoStepActionFor('mfa.reset')).toBe('MFA_RESET');
    expect(twoStepActionFor('user.view')).toBeUndefined();
  });

  it('marks every approval-conditional grant as needing approval', () => {
    for (const permission of [
      'mfa.reset',
      'payment.refund',
      'verification.override',
      'trade.cancel_override',
    ])
      expect(needsApproval(permission)).toBe(true);
    expect(needsApproval('username.force_change')).toBe(true);
    expect(needsApproval('user.view')).toBe(false);
  });
});

describe('approvalSatisfies', () => {
  it('is what the approval service asks, apart from the permission check on the requester', () => {
    const input = { permission: 'mfa.reset' as const, requesterUserId: 'a', subjectUserId: 's' };
    expect(approvalSatisfies({ ...input, proof: approval() })).toBe(true);
    expect(approvalSatisfies({ ...input })).toBe(false);
    expect(approvalSatisfies({ ...input, proof: approval({ approvedByUserId: 'a' }) })).toBe(false);
    expect(approvalSatisfies({ ...input, proof: approval({ approvedByUserId: 's' }) })).toBe(false);
  });

  // Self-approval is for role grants and nothing else. Resetting someone's second factor or
  // revealing their documents still takes two people, which is the whole point of those actions
  // being two-step in the first place.
  it('lets the requester sign their own role grant, and only that', () => {
    const grantInput = { permission: 'role.grant' as const, requesterUserId: 'a', subjectUserId: 's' };
    // `role.grant` is SUPER_ADMIN's alone, so the proof has to carry that role either way.
    const signed = (approvedByUserId: string) =>
      approval({ approvedByUserId, approvedByRoles: ['SUPER_ADMIN'] });
    expect(approvalSatisfies({ ...grantInput, proof: signed('a') })).toBe(true);
    // Not the subject, even here.
    expect(approvalSatisfies({ ...grantInput, proof: signed('s') })).toBe(false);

    for (const permission of ['mfa.reset', 'user.view_pii', 'credential.force_reset'] as const) {
      expect(
        approvalSatisfies({
          permission,
          requesterUserId: 'a',
          subjectUserId: 's',
          proof: approval({ approvedByUserId: 'a' }),
        }),
      ).toBe(false);
    }
  });
});

describe('role grants', () => {
  it('needs dual approval for exactly FINANCE_ADMIN, SUPER_ADMIN and COMPLIANCE_OFFICER', () => {
    expect([...DUAL_APPROVAL_ROLES].sort()).toEqual(['COMPLIANCE_OFFICER', 'FINANCE_ADMIN', 'SUPER_ADMIN']);
    expect(ROLES.filter((r) => r.requiresDualApproval).map((r) => r.code)).toEqual(
      ROLES.map((r) => r.code).filter((code) => DUAL_APPROVAL_ROLES.includes(code)),
    );
  });

  const now = new Date('2026-11-06T10:00:00Z');
  const day = 24 * 60 * 60 * 1000;
  const grant = {
    roleCode: 'KYC_ANALYST',
    userId: 'grantee',
    grantedBy: 'grantor',
    now,
  };

  it('never leaves a grant permanent: no expiry becomes the longest allowed (C6)', () => {
    expect(validateRoleGrant(grant)).toEqual({
      ok: true,
      needsSecondApprover: false,
      expiresAt: new Date(now.getTime() + MAX_ROLE_GRANT_DAYS * day),
    });
    const thirty = new Date(now.getTime() + 30 * day);
    expect(validateRoleGrant({ ...grant, expiresAt: thirty })).toEqual({
      ok: true,
      needsSecondApprover: false,
      expiresAt: thirty,
    });
  });

  it('caps SUPER_ADMIN at two holders', () => {
    expect(MAX_SUPER_ADMINS).toBe(2);
  });

  it('rejects an expiry in the past, at now, or beyond the horizon', () => {
    for (const expiresAt of [
      new Date(now.getTime() - day),
      now,
      new Date(now.getTime() + (MAX_ROLE_GRANT_DAYS + 1) * day),
    ])
      expect(validateRoleGrant({ ...grant, expiresAt })).toEqual({ ok: false, reason: 'INVALID_EXPIRY' });
  });

  it('rejects granting a role to oneself', () => {
    expect(validateRoleGrant({ ...grant, userId: 'grantor' })).toEqual({ ok: false, reason: 'SELF_GRANT' });
  });

  it('rejects an unknown role', () => {
    expect(validateRoleGrant({ ...grant, roleCode: 'GOD_MODE' })).toEqual({
      ok: false,
      reason: 'UNKNOWN_ROLE',
    });
  });

  it.each(['FINANCE_ADMIN', 'SUPER_ADMIN', 'COMPLIANCE_OFFICER'])(
    'flags %s as needing a second approver, who must be a third person',
    (roleCode) => {
      expect(validateRoleGrant({ ...grant, roleCode })).toMatchObject({
        ok: true,
        needsSecondApprover: true,
      });
      expect(validateRoleGrant({ ...grant, roleCode, approvedBy: 'approver' })).toMatchObject({
        ok: true,
        needsSecondApprover: false,
      });
      // Owner ruling 2026-12-15: the person who asks for a role grant may sign it themselves.
      // Staging has too few staff to find a second approver, and onboarding the people who would
      // be that second approver is itself a dual-approval grant.
      expect(validateRoleGrant({ ...grant, roleCode, approvedBy: 'grantor' })).toMatchObject({
        ok: true,
        needsSecondApprover: false,
      });
      // The one line that stays: nobody signs off the role being handed to them.
      expect(validateRoleGrant({ ...grant, roleCode, approvedBy: 'grantee' })).toEqual({
        ok: false,
        reason: 'APPROVER_NOT_DISTINCT',
      });
    },
  );
});
