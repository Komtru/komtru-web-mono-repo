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
export { decisionLine, type DecisionNotice } from './domain/notification.js';
export { createParkModule, parkModule } from './module.js';
