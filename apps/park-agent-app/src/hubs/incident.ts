// PA10's reasons, in the reference's words. The API takes a note and no reason code, so the reason leads the
// note ("Parcel appears damaged: the corner is crushed"): TrustOps reads the same sentence the agent chose.
export const INCIDENT_REASONS = [
  { value: 'PIN_WRONG', label: 'Recipient says PIN is wrong' },
  { value: 'DAMAGED', label: 'Parcel appears damaged' },
  { value: 'MISSING', label: 'Parcel missing from expected arrival' },
  { value: 'RETURN_SWAPPED', label: 'Return parcel arrived unsealed or swapped' },
  { value: 'OTHER', label: 'Other custody issue' },
] as const;
export type IncidentReason = (typeof INCIDENT_REASONS)[number]['value'];

export const NOTE_MAX = 500;
/** Room left for the agent's own words after the reason and its separator. */
export const detailMax = (reason: IncidentReason): number => NOTE_MAX - labelOf(reason).length - ': '.length;

export const labelOf = (reason: IncidentReason): string =>
  INCIDENT_REASONS.find((r) => r.value === reason)?.label ?? '';

export function composeNote(reason: IncidentReason, detail: string): string {
  const text = detail.trim();
  return text === '' ? labelOf(reason) : `${labelOf(reason)}: ${text}`.slice(0, NOTE_MAX);
}

export const isIncidentReason = (value: string | null): value is IncidentReason =>
  INCIDENT_REASONS.some((r) => r.value === value);

export const EVENT_LABEL: Record<string, string> = {
  DROPOFF_RECEIVED: 'Dropped off and logged in',
  ARRIVAL_LOGGED: 'Arrival logged',
  INSPECTED: 'Inspected',
  PIN_ATTEMPT: 'PIN attempt',
  RELEASED: 'Handed over',
  EXCEPTION_RAISED: 'Put on hold',
  EXCEPTION_CLEARED: 'Cleared for pickup',
  DISPATCHED: 'Sent on to the next hub',
};
