// Fixtures for Team & access (T-150): a few people, an invitation or two and approvals in each state,
// and the staff the screens are drawn for.
import type { AdminUser, AdminUserSummary, Approval, StaffInvitation } from '@komtru/api-client';
import { id } from './cases';

/** Everything Team & access touches, for a viewer who may do all of it. */
export const ALL_TEAM = [
  'role.view',
  'role.grant',
  'role.revoke',
  'user.search',
  'user.view',
  'user.view_pii',
  'user.impersonate',
];
/** A viewer who may read roles and nothing else here. */
export const READ_ONLY_TEAM = ['role.view', 'user.view'];
/** A viewer with no key to the section at all. */
export const NO_TEAM = ['cases.view', 'user.search'];

export const ADA_ID = id(701);
export const BOLA_ID = id(702);

export const person = (over: Partial<AdminUserSummary> = {}): AdminUserSummary => ({
  id: ADA_ID,
  publicId: 'KMT-U-AAAA01',
  username: 'ada',
  status: 'ACTIVE',
  verificationLevel: 'IDENTITY_VERIFIED',
  createdAt: '2026-09-01T09:00:00.000Z',
  ...over,
});

export const ADA = person();
export const BOLA = person({
  id: BOLA_ID,
  publicId: 'KMT-U-BBBB02',
  username: null,
  status: 'SUSPENDED',
  verificationLevel: 'UNVERIFIED',
});

export const detail = (over: Partial<AdminUser> = {}): AdminUser => ({
  ...ADA,
  statusReason: null,
  statusChangedAt: '2026-09-01T09:00:00.000Z',
  mfaEnrolled: true,
  capabilities: [{ capability: 'MERCHANT', status: 'ACTIVE' }],
  ...over,
});

export const invitation = (n: number, over: Partial<StaffInvitation> = {}): StaffInvitation => ({
  id: id(720 + n),
  roleCode: 'ANALYST',
  maskedDestination: `n${n}•••@komtru.com`,
  status: 'PENDING',
  invitedBy: id(900),
  boundUserId: null,
  claimedByUserId: null,
  grantExpiresAt: null,
  expiresAt: '2026-12-20T09:00:00.000Z',
  createdAt: '2026-12-06T09:00:00.000Z',
  secured: null,
  ...over,
});

export const approval = (n: number, over: Partial<Approval> = {}): Approval => ({
  id: id(740 + n),
  action: 'ROLE_GRANT',
  state: 'PENDING',
  subjectUserId: ADA_ID,
  requestedBy: id(950),
  approvedBy: null,
  reason: 'Covering the settlement run',
  requestedAt: '2026-12-07T09:00:00.000Z',
  approvedAt: null,
  executedAt: null,
  expiresAt: '2026-12-08T09:00:00.000Z',
  rejectedAt: null,
  ...over,
});
