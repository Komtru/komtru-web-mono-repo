// The reputation module's public surface. Other modules get the schema, the events they consume, the pure
// score rules and the one read the registry hands to trades (is this person blocked by that one?).
// Counters and the score are written only here, by the services, from events (M12 D1).
import { createReputationModule } from './module.js';

export * from './infrastructure/postgres/schema/index.js';
export * from './domain/events.js';
export { computeScore, completionRate, ratingAverage, NEUTRAL_SCORE, type Counters } from './domain/score.js';
export { faultFor, type FaultInput, type FaultOutcome } from './domain/fault.js';
export { isBlockedBy } from './services/safety.service.js';
export { createReputationModule };

export const reputationModule = createReputationModule();
