// Merchant applications, certification and listings (M5 §3.2–3.5).
//
// What other modules get: the schema they read, the events they react to, and the status vocabulary.
export * from './infrastructure/postgres/schema/index.js';
export * from './domain/events.js';
export { LISTING_STATUSES, type ListingStatus, type ListingStatusSource } from './domain/listing-status.js';
export {
  LIVE_STATUSES,
  MERCHANT_APPLICATION_STATUSES,
  isLive,
  type MerchantApplicationStatus,
} from './domain/status.js';
export {
  BUSINESS_TYPES,
  DOCUMENT_TYPES,
  FORM_FIELDS,
  type BusinessType,
  type ChangeItem,
  type DocumentType,
} from './domain/application.js';
export { decisionLine, type DecisionNotice } from './domain/notification.js';
export { endCertification, type EndKind } from './services/certification.service.js';
export {
  getListingForTrade,
  releaseListingStock,
  reserveListingStock,
  type ListingStockReservationOutcome,
  type ListingTradeFacts,
} from './services/listing.service.js';
export { createMerchantModule, merchantModule } from './module.js';
