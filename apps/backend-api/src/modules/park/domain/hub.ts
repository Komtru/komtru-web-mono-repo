// A hub's own lifecycle (T-091, TO-PA4). Pure. Status is who may act at the hub at all; operating state
// is whether it is taking parcels right now. Activation is the only way a hub leaves PENDING.
export const HUB_STATUSES = ['PENDING', 'ACTIVE', 'SUSPENDED'] as const;
export type HubStatus = (typeof HUB_STATUSES)[number];

export const OPERATING_STATES = ['OPEN', 'CLOSED', 'FULL', 'UNABLE_TO_RECEIVE'] as const;
export type OperatingState = (typeof OPERATING_STATES)[number];

const NEXT: Record<HubStatus, readonly HubStatus[]> = {
  PENDING: ['ACTIVE'],
  ACTIVE: ['SUSPENDED'],
  SUSPENDED: ['ACTIVE'],
};

export const canTransitionHub = (from: HubStatus, to: HubStatus): boolean => NEXT[from].includes(to);

/** What a lifecycle action did, in the history kept for every hub. */
export const LIFECYCLE_ACTIONS = [
  'ACTIVATED',
  'SUSPENDED',
  'REINSTATED',
  'REVERIFICATION_REQUESTED',
  'PRIMARY_AGENT_CHANGED',
  'CLOSED',
  'REOPENED',
] as const;
export type LifecycleAction = (typeof LIFECYCLE_ACTIONS)[number];

/** Park serves a city only from a hub that is ACTIVE and OPEN (design §7.8). */
export const isServing = (hub: { status: HubStatus; operatingState: OperatingState }): boolean =>
  hub.status === 'ACTIVE' && hub.operatingState === 'OPEN';

/**
 * `H-JIB-004`: three letters from the terminal's name, then a sequence number. The letters are for the
 * eye (an agent reads a code out loud); the sequence is what makes it unique.
 */
export function hubCode(branchName: string, sequence: number): string {
  const letters = branchName
    .normalize('NFKD')
    .replace(/[^A-Za-z]/g, '')
    .toUpperCase()
    .slice(0, 3)
    .padEnd(3, 'X');
  return `H-${letters}-${String(sequence).padStart(3, '0')}`;
}

/** Re-verification falls due this many days after authorization is confirmed. */
export const REVIEW_INTERVAL_DAYS = 180;
