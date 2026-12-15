// F-054: what the operations app reads to draw Team & access (OP-25, OP-26, OP-29), for the `staff`
// persona: a small directory, staff invitations in each state and approvals in each state, one of them
// asked for by the persona itself so the "you cannot approve your own request" line is drawn.
// The role screens (OP-27, OP-30, OP-31, OP-32) read no route: they are drawn from the role catalogue.
import {
  approvalSchema,
  getAdminUser,
  listApprovals,
  listStaffInvitations,
  searchStaffUsers,
  type Approval,
  type AdminUser,
  type AdminUserSummary,
  type StaffInvitation,
} from '@komtru/api-client';

import { PERSONAS } from './personas.ts';

type Check = (
  failures: string[],
  label: string,
  schema: { safeParse: (v: unknown) => { success: boolean } },
  value: unknown,
) => void;

const uuid = (n: number): string => `0190b0a0-0000-7000-8000-${String(n).padStart(12, '0')}`;
const STAFF_ID = PERSONAS.staff.userId;

const PEOPLE: readonly AdminUserSummary[] = [
  {
    id: uuid(0xf01),
    publicId: 'KMT-U-7Q2M4A',
    username: 'amina.yusuf',
    status: 'ACTIVE',
    verificationLevel: 'IDENTITY_VERIFIED',
    createdAt: '2026-08-12T09:00:00.000Z',
  },
  {
    id: uuid(0xf02),
    publicId: 'KMT-U-4T9K1B',
    username: 'femi.adeyemi',
    status: 'ACTIVE',
    verificationLevel: 'BUSINESS_VERIFIED',
    createdAt: '2026-08-20T09:00:00.000Z',
  },
  {
    id: uuid(0xf03),
    publicId: 'KMT-U-2H8P6C',
    username: null,
    status: 'SUSPENDED',
    verificationLevel: 'UNVERIFIED',
    createdAt: '2026-10-02T09:00:00.000Z',
  },
];

const INVITATIONS: readonly StaffInvitation[] = [
  {
    id: uuid(0xf11),
    roleCode: 'SUPPORT_AGENT',
    maskedDestination: 'c•••@komtru.com',
    status: 'PENDING',
    invitedBy: STAFF_ID,
    boundUserId: null,
    claimedByUserId: null,
    grantExpiresAt: null,
    expiresAt: '2026-11-24T09:00:00.000Z',
    createdAt: '2026-11-17T09:00:00.000Z',
    secured: null,
  },
  {
    id: uuid(0xf12),
    roleCode: 'FINANCE_ADMIN',
    maskedDestination: 'o•••@komtru.com',
    status: 'CLAIMED',
    invitedBy: STAFF_ID,
    boundUserId: uuid(0xf02),
    claimedByUserId: uuid(0xf02),
    grantExpiresAt: null,
    expiresAt: '2026-11-20T09:00:00.000Z',
    createdAt: '2026-11-13T09:00:00.000Z',
    secured: false,
  },
  {
    id: uuid(0xf13),
    roleCode: 'ANALYST',
    maskedDestination: 'y•••@komtru.com',
    status: 'EXPIRED',
    invitedBy: STAFF_ID,
    boundUserId: null,
    claimedByUserId: null,
    grantExpiresAt: null,
    expiresAt: '2026-11-10T09:00:00.000Z',
    createdAt: '2026-11-03T09:00:00.000Z',
    secured: null,
  },
];

const APPROVALS: readonly Approval[] = [
  {
    id: uuid(0xf21),
    action: 'ROLE_GRANT',
    state: 'PENDING',
    subjectUserId: uuid(0xf02),
    requestedBy: uuid(0xf01),
    approvedBy: null,
    reason: 'Covering the settlement run while the finance lead is away',
    requestedAt: '2026-11-18T14:00:00.000Z',
    approvedAt: null,
    executedAt: null,
    expiresAt: '2026-11-19T14:00:00.000Z',
    rejectedAt: null,
  },
  {
    id: uuid(0xf22),
    action: 'MFA_RESET',
    state: 'PENDING',
    subjectUserId: uuid(0xf01),
    requestedBy: STAFF_ID,
    approvedBy: null,
    reason: 'Lost their phone; identity checked on a call',
    requestedAt: '2026-11-18T16:30:00.000Z',
    approvedAt: null,
    executedAt: null,
    expiresAt: '2026-11-19T16:30:00.000Z',
    rejectedAt: null,
  },
];

const paged = <T>(items: readonly T[]) => ({ items, page: 1, limit: 50, total: items.length });

export const directoryFor = (q: string | null) =>
  paged(
    PEOPLE.filter(
      (person) =>
        q === null ||
        q === '' ||
        (person.username ?? '').includes(q.toLowerCase()) ||
        person.publicId.toLowerCase().includes(q.toLowerCase()),
    ),
  );

export const adminUserFor = (id: string): AdminUser | null => {
  const found = PEOPLE.find((person) => person.id === id);
  return found === undefined
    ? null
    : {
        ...found,
        statusReason: found.status === 'SUSPENDED' ? 'Chargeback pattern under review' : null,
        statusChangedAt: found.createdAt,
        mfaEnrolled: found.status === 'ACTIVE',
        capabilities:
          found.verificationLevel === 'BUSINESS_VERIFIED'
            ? [{ capability: 'MERCHANT', status: 'ACTIVE' }]
            : [],
      };
};

export const invitationsFor = (status: string | null) =>
  paged(INVITATIONS.filter((invitation) => status === null || invitation.status === status));

export const approvalsFor = (status: string | null) =>
  paged(APPROVALS.filter((approval) => approval.state === (status ?? 'PENDING')));

export function checkTeamOpsFixtures(failures: string[], check: Check): void {
  check(failures, 'team directory', searchStaffUsers.schema.response, directoryFor(null));
  for (const person of PEOPLE) {
    check(failures, `team person ${person.publicId}`, getAdminUser.schema.response, adminUserFor(person.id));
  }
  check(failures, 'team invitations', listStaffInvitations.schema.response, invitationsFor(null));
  check(failures, 'team approvals', listApprovals.schema.response, approvalsFor(null));
  for (const approval of APPROVALS) check(failures, `approval ${approval.action}`, approvalSchema, approval);
}
