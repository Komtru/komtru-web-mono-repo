// How a Park application and a hub are written on screen: the words a reviewer would use for the codes the
// platform gives, and the evidence rows the matrix draws. No money word appears anywhere here: a hub is never
// paid through Komtru (design C23).
import type {
  ParkApplicationDetail,
  ParkApplicationStatus,
  ParkChangeItem,
  ParkHubStatus,
  ParkOperatingState,
  ParkUnresolvedCheck,
} from '@komtru/api-client';
import type { ChipTone, EvidenceRow } from '@komtru/ui-kit';
import { humanise } from '../cases/format';

export const STATUS_LABELS: Record<ParkApplicationStatus, string> = {
  DRAFT: 'Draft',
  SUBMITTED: 'Awaiting review',
  IN_REVIEW: 'In review',
  CHANGES_REQUESTED: 'Waiting on the applicant',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
};
export const statusLabel = (status: ParkApplicationStatus): string => STATUS_LABELS[status];

export function statusTone(status: ParkApplicationStatus): ChipTone {
  switch (status) {
    case 'APPROVED':
      return 'resolved';
    case 'REJECTED':
      return 'risk';
    case 'SUBMITTED':
    case 'IN_REVIEW':
      return 'awaiting';
    default:
      return 'verified';
  }
}

export const DOCUMENT_CHOICES = [
  { key: 'IDENTITY_DOCUMENT', label: 'Identity document' },
  { key: 'AUTHORIZATION_EVIDENCE', label: 'Proof of park authorization' },
] as const;

export const FIELD_CHOICES = [
  { key: 'operatorName', label: 'Motor park' },
  { key: 'branchName', label: 'Terminal name' },
  { key: 'addressLine', label: 'Address' },
  { key: 'stateId', label: 'State' },
  { key: 'cityId', label: 'City' },
  { key: 'landmark', label: 'Landmark' },
  { key: 'contactPhone', label: 'Contact phone' },
  { key: 'applicantFullName', label: 'Applicant full name' },
  { key: 'operatingHours', label: 'Operating hours' },
] as const;

export const changeLabel = (item: Pick<ParkChangeItem, 'kind' | 'key'>): string =>
  [...DOCUMENT_CHOICES, ...FIELD_CHOICES].find((choice) => choice.key === item.key)?.label ??
  humanise(item.key);

export const originLabel = (origin: 'SELF_SERVE' | 'TRUSTOPS_REGISTERED'): string =>
  origin === 'TRUSTOPS_REGISTERED' ? 'Registered by TrustOps' : 'Applied by the agent';

export const parkLabel = (operator: string | null, branch: string | null): string =>
  [operator, branch].filter((part): part is string => part !== null && part !== '').join(' · ') ||
  'Unnamed hub';

export const placeLabel = (city: string | null, state: string | null): string =>
  [city, state].filter((part): part is string => part !== null && part !== '').join(', ') || '—';

const LEVELS: Record<string, string> = {
  UNVERIFIED: 'Not verified',
  CONTACT_VERIFIED: 'Contact verified',
  IDENTITY_VERIFIED: 'Identity verified',
  BUSINESS_VERIFIED: 'Business verified',
  ENHANCED: 'Enhanced due diligence',
};
export const levelLabel = (name: string, level: number): string =>
  `Level ${level} · ${LEVELS[name] ?? humanise(name)}`;

export const UNRESOLVED_LABELS: Record<ParkUnresolvedCheck, string> = {
  IDENTITY: 'the applicant’s identity is not verified',
  AUTHORITY: 'the proof of authorization is not confirmed',
  HUB_DETAILS: 'the hub details are incomplete or the city is not open for hubs',
  DUPLICATE_HUB: 'a hub already exists at this address',
};

export const HUB_STATUS_LABELS: Record<ParkHubStatus, string> = {
  PENDING: 'Pending',
  ACTIVE: 'Active',
  SUSPENDED: 'Suspended',
};
export const hubStatusTone = (status: ParkHubStatus): ChipTone =>
  status === 'ACTIVE' ? 'resolved' : status === 'SUSPENDED' ? 'risk' : 'awaiting';

export const OPERATING_LABELS: Record<ParkOperatingState, string> = {
  OPEN: 'Open',
  CLOSED: 'Closed',
  FULL: 'Full',
  UNABLE_TO_RECEIVE: 'Unable to receive',
};

export const ACTION_LABELS: Record<string, string> = {
  ACTIVATED: 'Activated',
  SUSPENDED: 'Suspended',
  REINSTATED: 'Reinstated',
  REVERIFICATION_REQUESTED: 'Re-verification requested',
  PRIMARY_AGENT_CHANGED: 'Primary agent changed',
  CLOSED: 'Closed',
  REOPENED: 'Reopened',
};

/**
 * The evidence matrix as the four rows the backend answers. `pass` is settled, `check` is present but
 * unconfirmed, `gap` is missing. None of them approves or rejects.
 */
export function evidenceRows(evidence: ParkApplicationDetail['evidence']): EvidenceRow[] {
  const { identity, authority, hubDetails } = evidence;
  return [
    {
      id: 'identity',
      label: 'Applicant identity',
      detail: identity.verified
        ? `Identity verified (level ${identity.level})`
        : `Verification level ${identity.level}: identity not yet verified${identity.documentSubmitted ? ' · ID uploaded' : ' · no ID uploaded'}`,
      state: identity.verified ? 'pass' : 'gap',
    },
    {
      id: 'authority',
      label: 'Park authority',
      detail: authority.confirmed
        ? 'Proof of authorization confirmed by a reviewer'
        : authority.evidenceSubmitted
          ? `${authority.evidenceCount} ${authority.evidenceCount === 1 ? 'file' : 'files'} submitted · not yet confirmed`
          : 'No proof of authorization submitted',
      state: authority.confirmed ? 'pass' : authority.evidenceSubmitted ? 'check' : 'gap',
    },
    {
      id: 'details',
      label: 'Hub details',
      detail: !hubDetails.complete
        ? 'Some details are missing'
        : !hubDetails.cityActive
          ? 'This city is not yet open for hubs'
          : 'Complete, in a city that is open',
      state: hubDetails.complete && hubDetails.cityActive ? 'pass' : 'gap',
    },
    {
      id: 'duplicate',
      label: 'Duplicate check',
      detail:
        hubDetails.duplicateOf === null
          ? 'No hub at this address'
          : `A hub already exists at this address: ${hubDetails.duplicateOf}`,
      state: hubDetails.duplicateOf === null ? 'pass' : 'gap',
    },
  ];
}

export function submittedLabel(submittedAt: string | null, now: Date = new Date()): string {
  if (submittedAt === null) return '—';
  const minutes = Math.max(0, Math.floor((now.getTime() - new Date(submittedAt).getTime()) / 60_000));
  if (minutes >= 1440) return `${Math.floor(minutes / 1440)}d`;
  if (minutes >= 60) return `${Math.floor(minutes / 60)}h`;
  return `${minutes}m`;
}
