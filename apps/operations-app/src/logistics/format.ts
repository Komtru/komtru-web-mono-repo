// How a logistics company and a package are written on screen (T-149).
//
// The words are the platform's own — ENABLED is "Enabled", not "Approved" — because a TrustOps reader
// and a backend log have to be talking about the same thing during a support call. The one exception
// is REJECTED, which reads "Refused": a package is not rejected by Komtru, it is refused by the
// company, and "rejected" beside a verification queue means something else entirely.
import type { LogisticsCompany, LogisticsMember } from '@komtru/api-client';
import { type PackageStatus } from '@komtru/shared-types';
import type { ChipTone } from '@komtru/ui-kit';

export const COMPANY_STATUS_LABELS: Record<LogisticsCompany['status'], string> = {
  ENABLED: 'Enabled',
  DISABLED: 'Disabled',
};

export const companyStatusTone = (status: LogisticsCompany['status']): ChipTone =>
  status === 'ENABLED' ? 'protected' : 'awaiting';

/**
 * Which surface the company's people work in. Park is Komtru's own hub network: its agents are Park
 * Agents in the Park app and have no partner-portal account, so its roster here is always empty and
 * that is not a fault.
 */
export const surfaceLabel = (company: Pick<LogisticsCompany, 'isDefault'>): string =>
  company.isDefault ? 'Park app' : 'Partner portal';

export const MEMBER_ROLE_LABELS: Record<LogisticsMember['role'], string> = {
  ADMIN: 'Admin',
  OPERATOR: 'Operator',
};

export const MEMBER_STATUS_LABELS: Record<LogisticsMember['status'], string> = {
  INVITED: 'Not signed in yet',
  ACTIVE: 'Active',
  REMOVED: 'Removed',
};

export const PACKAGE_STATUS_LABELS: Record<PackageStatus, string> = {
  REQUESTED: 'Requested',
  ACCEPTED: 'Accepted',
  REJECTED: 'Refused',
  PICKED_UP: 'Picked up',
  PACKAGED: 'Packaged',
  SHIPPED: 'Shipped',
  DELIVERED: 'Delivered',
};

export function packageStatusTone(status: PackageStatus): ChipTone {
  switch (status) {
    case 'DELIVERED':
      return 'resolved';
    case 'REJECTED':
      return 'risk';
    case 'REQUESTED':
      return 'awaiting';
    default:
      return 'verifying';
  }
}

const DAY = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

/** A date with no time: a company's joining date, an invitation's expiry. */
export const dayLabel = (iso: string): string => DAY.format(new Date(iso));

/**
 * A `yyyy-mm-dd` from a date field as the instant the filter means. The platform takes ISO datetimes
 * and compares them to `requestedAt`, so "from the 17th" is the start of the 17th and "to the 18th"
 * is the last millisecond of the 18th — an inclusive day, which is what a person typing two dates
 * means. Built as text rather than through `Date`, so the window is the same wherever the reader is.
 */
export const dayStart = (day: string): string => `${day}T00:00:00.000Z`;
export const dayEnd = (day: string): string => `${day}T23:59:59.999Z`;
