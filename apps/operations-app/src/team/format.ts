// What the Team & access screens say, as plain functions: how a permission domain is named, what a
// conditional grant means, how an invitation or an approval reads, and the slug a role has in a URL.
// None of this talks to the platform, so all of it is tested without a DOM.
import type { StaffInvitationStatus } from '@komtru/api-client';
import type { ChipTone } from '@komtru/ui-kit';
import type { PermissionCode } from '../shell/permissions';
import {
  GRANTS,
  PERMISSIONS,
  ROLES,
  type Grant,
  type GrantCondition,
  type RoleCode,
  type RoleDefinition,
} from './catalogue';

/** The part of a permission before the dot, which the catalogue calls its domain. */
export const domainOf = (code: string): string => code.slice(0, code.indexOf('.'));

/** The areas the console groups permissions under, in the words a person uses. */
const DOMAIN_LABELS: Record<string, string> = {
  user: 'People',
  username: 'Usernames',
  session: 'Sessions',
  mfa: 'Two-step sign-in',
  credential: 'Credentials',
  role: 'Roles',
  audit: 'Audit',
  capability: 'Capabilities',
  trade: 'Trades',
  payment: 'Payments',
  payout: 'Payouts',
  reconciliation: 'Reconciliation',
  dispute: 'Disputes',
  verification: 'Verification',
  duplicate_flag: 'Duplicate identities',
  provider_call: 'Provider calls',
  ticket: 'Support tickets',
  geo: 'Locations',
  merchant: 'Merchant applications',
  risk: 'Fraud & risk',
  logistics: 'Logistics',
  park: 'Park',
  cases: 'Cases',
  config: 'Configuration',
  compliance: 'Compliance',
  analytics: 'Analytics',
  growth: 'Growth',
  moderation: 'Moderation',
};

export const domainLabel = (domain: string): string => DOMAIN_LABELS[domain] ?? domain;

/** The domains in the order the catalogue first meets them, which is the order of M1 section 12. */
export const DOMAINS: readonly string[] = [
  ...new Set(PERMISSIONS.map((permission) => domainOf(permission.code))),
];

export const CONDITION_LABELS: Record<GrantCondition, string> = {
  TICKET_SCOPED_PII: 'Only with an open ticket on that person',
  READ_ONLY_TIME_BOXED: 'Read-only, for a short time, with a banner',
  ADMIN_ACTION_APPROVAL: 'Needs a second person’s approval',
  DOCUMENTED_USER_REQUEST: 'Only on a documented request from the person',
};

export const grantLabel = (grant: Grant): string => (grant === 'ALLOW' ? 'Allowed' : CONDITION_LABELS[grant]);

export const roleSlug = (code: RoleCode): string => code.toLowerCase().replaceAll('_', '-');

export const roleBySlug = (slug: string): RoleDefinition | undefined =>
  ROLES.find((role) => roleSlug(role.code) === slug);

export const roleName = (code: string): string => ROLES.find((role) => role.code === code)?.name ?? code;

export const grantsOf = (role: RoleCode): readonly { code: PermissionCode; grant: Grant }[] =>
  PERMISSIONS.flatMap((permission) => {
    const grant = GRANTS[role][permission.code];
    return grant === undefined ? [] : [{ code: permission.code, grant }];
  });

/** How many of a domain's permissions a role holds, and how many the domain has. */
export function coverage(role: RoleCode, domain: string): { held: number; total: number } {
  const inDomain = PERMISSIONS.filter((permission) => domainOf(permission.code) === domain);
  return {
    held: inDomain.filter((permission) => GRANTS[role][permission.code] !== undefined).length,
    total: inDomain.length,
  };
}

export const INVITATION_LABELS: Record<StaffInvitationStatus, string> = {
  PENDING: 'Waiting for them to accept',
  // The platform's word is CLAIMED; a person reading the console says accepted.
  CLAIMED: 'Accepted',
  CANCELLED: 'Cancelled',
  EXPIRED: 'Expired',
};

export const invitationTone = (status: StaffInvitationStatus): ChipTone =>
  status === 'CLAIMED'
    ? 'resolved'
    : status === 'PENDING'
      ? 'awaiting'
      : status === 'EXPIRED'
        ? 'risk'
        : 'protected';

/** The platform's action names, as a person would say them. */
const ACTION_LABELS: Record<string, string> = {
  ROLE_GRANT: 'Grant a staff role',
  MFA_RESET: 'Reset two-step sign-in',
  USERNAME_FORCE_CHANGE: 'Force a username change',
  VERIFICATION_OVERRIDE: 'Override a verification level',
  LARGE_REFUND: 'Release a refund',
  PAYOUT_RETRY: 'Retry a payout',
  RECONCILIATION_RESOLVE: 'Resolve a reconciliation break',
};

export const actionLabel = (action: string): string =>
  ACTION_LABELS[action] ??
  action
    .toLowerCase()
    .replaceAll('_', ' ')
    .replace(/^./, (c) => c.toUpperCase());

/** The platform wants a handle-like reference to the identity challenge before it lets a reset through. */
export const needsIdentityChallenge = (action: string): boolean => action === 'MFA_RESET';

export const shortId = (id: string): string => id.slice(-6);

export const dayLabel = (iso: string): string =>
  new Date(iso).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });

export const MIN_REASON = 10;
/** A reason that says nothing is the same as none: the platform trims, so the console does too. */
export const reasonOk = (reason: string): boolean => reason.trim().length >= MIN_REASON;

export const USER_STATUS_LABELS: Record<string, string> = {
  PENDING_VERIFICATION: 'Not yet verified',
  ACTIVE: 'Active',
  RESTRICTED: 'Restricted',
  SUSPENDED: 'Suspended',
  LOCKED: 'Locked for security',
  CLOSED: 'Closed',
  ANONYMISED: 'Erased',
};

export const userStatusLabel = (status: string): string => USER_STATUS_LABELS[status] ?? status;

export const userStatusTone = (status: string): ChipTone =>
  status === 'ACTIVE'
    ? 'resolved'
    : status === 'RESTRICTED' || status === 'SUSPENDED' || status === 'LOCKED'
      ? 'risk'
      : 'awaiting';

export const LEVEL_LABELS: Record<string, string> = {
  UNVERIFIED: 'Unverified',
  CONTACT_VERIFIED: 'Contact verified',
  IDENTITY_VERIFIED: 'Identity verified',
  BUSINESS_VERIFIED: 'Business verified',
  ENHANCED: 'Enhanced',
};

export const levelLabel = (level: string): string => LEVEL_LABELS[level] ?? level;

/** A moment, to the minute, in UTC — for a window of minutes, where a date alone says nothing. */
export const timeLabel = (iso: string): string =>
  `${new Date(iso).toISOString().slice(11, 16)} UTC on ${dayLabel(iso)}`;
