// Park custody and onboarding (design §7, T-090, T-091) — the ONLY public surface of this module.
//
// What other modules get: the schema they read, the events they react to, and the vocabularies. The hub
// lifecycle and onboarding services are reached through routes, not imported.
export * from './infrastructure/postgres/schema/index.js';
export * from './domain/events.js';
export {
  LIVE_STATUSES,
  PARK_APPLICATION_STATUSES,
  isLive,
  type ParkApplicationStatus,
} from './domain/status.js';
export { DOCUMENT_TYPES, FORM_FIELDS, type ChangeItem, type DocumentType } from './domain/application.js';
export {
  HUB_STATUSES,
  OPERATING_STATES,
  isServing,
  type HubStatus,
  type OperatingState,
} from './domain/hub.js';
export { PARCEL_STATUSES, canTransition as canTransitionParcel, type ParcelStatus } from './domain/parcel.js';
export { CUSTODY_LEGS, PIN_DIGITS, PIN_MAX_ATTEMPTS, isSameHub, type CustodyLeg } from './domain/custody.js';
export { PIN_LEGS, type PinLeg } from './domain/pin.js';
export { SEAL_STATES, type SealState } from './domain/seal.js';
/**
 * The T-092 seam T-093 builds on.
 *
 * The ship step issues both legs' PINs when it creates the parcel, and the parties' own endpoints
 * reveal `pin_enc` to the seller (`DROPOFF`) and the buyer (`PICKUP`) — `revealPin` cannot tell who
 * is asking and does not try, so the caller must prove the party first (AB1, AB2).
 */
export { issuePin, livePinFacts, revealPin, type PinDeps, type PinFacts } from './services/pin.service.js';
/**
 * T-093's seam into the trades module. `createModules` builds one of these and hands it to
 * `createTradesModule`, which is the only way trades can ask Park anything: park imports the trades
 * barrel, so the arrow cannot also point the other way.
 */
export { createParkFulfilmentPort, type ParkFulfilmentPortOptions } from './services/fulfilmentPort.js';
export { COVERAGE_TTL_SECONDS, isCovered, type CoverageHub } from './domain/coverage.js';
export {
  createCoverageCache,
  NO_COVERAGE_CACHE,
  type CoverageCache,
} from './infrastructure/redis/coverage-cache.js';
export { arrivalAudience, type ArrivalRecipient } from './services/arrivalNotice.js';
export { decisionLine, type DecisionNotice } from './domain/notification.js';
export { createParkModule, parkModule } from './module.js';
