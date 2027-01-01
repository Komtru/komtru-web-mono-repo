import { MERCHANT_LISTING_STATUSES } from '@komtru/shared-types';

export const LISTING_STATUSES = MERCHANT_LISTING_STATUSES;
export type ListingStatus = (typeof LISTING_STATUSES)[number];
export type ListingStatusSource =
  'SELLER' | 'SYSTEM_RISK_CASCADE' | 'SYSTEM_VERIFICATION_CASCADE' | 'SYSTEM_STOCK_RESERVATION';

const transitions: Record<ListingStatus, readonly ListingStatus[]> = {
  DRAFT: ['ACTIVE', 'REMOVED'],
  ACTIVE: ['PAUSED', 'SOLD_OUT', 'REMOVED'],
  PAUSED: ['ACTIVE', 'SOLD_OUT', 'REMOVED'],
  SOLD_OUT: ['ACTIVE', 'PAUSED', 'REMOVED'],
  REMOVED: [],
};

export const canTransitionListing = (from: ListingStatus, to: ListingStatus): boolean =>
  transitions[from].includes(to);

export function assertListingTransition(from: ListingStatus, to: ListingStatus): void {
  if (!canTransitionListing(from, to)) {
    throw new Error(`Invalid listing transition: ${from} -> ${to}`);
  }
}
