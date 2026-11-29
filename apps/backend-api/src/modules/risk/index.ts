// The risk module's public surface (M13). Other modules get the schema, the events, the gate they ask before a
// restricted step (`isTradeRestricted`, `activeRestrictions`) and `recordSignal` for a fact their own events do not
// carry yet (a PIN-mismatch pattern, a flagged IMEI). A signal and a restriction are written only here.
//
// The score is internal (D4): nothing exported here returns it to a member.
import { createRiskModule, type RiskModuleOptions } from './module.js';

export * from './infrastructure/postgres/schema/index.js';
export * from './domain/events.js';
export {
  RESTRICTION_TYPES,
  stopsPayouts,
  stopsTrading,
  type RestrictionType,
} from './domain/restrictions.js';
export {
  SIGNAL_CATALOGUE,
  SIGNAL_CATEGORIES,
  type SignalCategory,
  type SignalType,
} from './domain/signals.js';
export {
  activeRestrictions,
  isPayoutRestricted,
  isTradeRestricted,
} from './services/restrictions.service.js';
export { recordSignal, type RecordSignalInput } from './services/signals.service.js';
export type { PayoutHoldPort, RiskPorts } from './services/ports.js';
export { createRiskModule, type RiskModuleOptions };
