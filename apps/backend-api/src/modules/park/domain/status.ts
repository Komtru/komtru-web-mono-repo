// The Park hub application's status machine (T-091). Pure, so the transition table is tested without a
// database and the services have one place that answers "may it move from here to there". Same shape as
// the merchant application's: the applicant's side (DRAFT, SUBMITTED, CHANGES_REQUESTED) and staff's side
// (IN_REVIEW, APPROVED, REJECTED) meet at SUBMITTED.
export const PARK_APPLICATION_STATUSES = [
  'DRAFT',
  'SUBMITTED',
  'IN_REVIEW',
  'CHANGES_REQUESTED',
  'APPROVED',
  'REJECTED',
] as const;
export type ParkApplicationStatus = (typeof PARK_APPLICATION_STATUSES)[number];

/** Still has work in it. A person may hold at most one (the partial unique index is built from this list). */
export const LIVE_STATUSES = ['DRAFT', 'SUBMITTED', 'IN_REVIEW', 'CHANGES_REQUESTED'] as const;

export const isLive = (status: ParkApplicationStatus): boolean =>
  (LIVE_STATUSES as readonly string[]).includes(status);

const NEXT: Record<ParkApplicationStatus, readonly ParkApplicationStatus[]> = {
  DRAFT: ['SUBMITTED'],
  SUBMITTED: ['IN_REVIEW', 'CHANGES_REQUESTED', 'APPROVED', 'REJECTED'],
  IN_REVIEW: ['CHANGES_REQUESTED', 'APPROVED', 'REJECTED'],
  CHANGES_REQUESTED: ['SUBMITTED'],
  APPROVED: [],
  REJECTED: [],
};

export const canTransition = (from: ParkApplicationStatus, to: ParkApplicationStatus): boolean =>
  NEXT[from].includes(to);
