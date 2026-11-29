// The fraud review case (M13 §3.6): the same shape as M6's review queue. Its status moves one way, and an
// invalid jump is a 409 decided here, never by an `if` in a controller.
export const REVIEW_STATUSES = ['OPEN', 'IN_REVIEW', 'CLEARED', 'CONFIRMED_FRAUD', 'ESCALATED'] as const;
export type ReviewStatus = (typeof REVIEW_STATUSES)[number];

export const RESOLUTIONS = ['CLEARED', 'CONFIRMED_FRAUD', 'ESCALATED'] as const;
export type Resolution = (typeof RESOLUTIONS)[number];

export const isResolved = (status: ReviewStatus): boolean =>
  (RESOLUTIONS as readonly string[]).includes(status);

const NEXT: Record<ReviewStatus, readonly ReviewStatus[]> = {
  OPEN: ['IN_REVIEW'],
  IN_REVIEW: RESOLUTIONS,
  CLEARED: [],
  CONFIRMED_FRAUD: [],
  ESCALATED: [],
};

export const canTransition = (from: ReviewStatus, to: ReviewStatus): boolean => NEXT[from].includes(to);

/** `RSK-002210`: how OP-17 and OP-18 print a review case. */
export const reviewCode = (caseNumber: number): string => `RSK-${String(caseNumber).padStart(6, '0')}`;

/** What opened it besides a rule's code. */
export const MANUAL = 'MANUAL';
export const WATCHLIST_BLOCK = 'WATCHLIST_BLOCK';
export const WATCHLIST_REVIEW = 'WATCHLIST_REVIEW';

/** OP-17's tabs: everything live, each category of what is live, and what is finished. */
export const REVIEW_VIEWS = ['open', 'identity', 'payments', 'behaviour', 'resolved'] as const;
export type ReviewView = (typeof REVIEW_VIEWS)[number];
