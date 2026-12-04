// The seal states a custody event records (design §7.2). In the domain rather than beside the Drizzle
// enum because the events and the pure rules both read them, and `infrastructure` may depend on
// `domain` but never the other way round.
export const SEAL_STATES = ['INTACT', 'DAMAGED', 'TAMPERED'] as const;
export type SealState = (typeof SEAL_STATES)[number];
