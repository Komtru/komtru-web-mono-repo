// What PA9 and SP-M31 say about a hub and an agent, from the assignment `GET /park/agent/me` returns. Words only.
import type { ParkAgentAssignment } from '@komtru/api-client';

type Hub = ParkAgentAssignment['hub'];

export const HUB_STATUS: Record<Hub['status'], { label: string; tone: 'verified' | 'awaiting' | 'risk' }> = {
  ACTIVE: { label: 'Active', tone: 'verified' },
  PENDING: { label: 'Awaiting approval', tone: 'awaiting' },
  SUSPENDED: { label: 'Suspended', tone: 'risk' },
};

export const OPERATING_STATE: Record<
  Hub['operatingState'],
  { label: string; sub: string; tone: 'verified' | 'awaiting' | 'risk' }
> = {
  OPEN: { label: 'Open', sub: 'Buyers see that the hub is open.', tone: 'verified' },
  CLOSED: { label: 'Closed', sub: 'Buyers are told the hub is closed.', tone: 'risk' },
  FULL: { label: 'Full', sub: 'The hub is not taking more parcels.', tone: 'awaiting' },
  UNABLE_TO_RECEIVE: {
    label: 'Unable to receive',
    sub: 'The hub cannot take parcels right now.',
    tone: 'risk',
  },
};

export const ROLE_TITLE: Record<ParkAgentAssignment['roleLabel'], string> = {
  PRIMARY_AGENT: 'Primary Park Agent',
  STAFF: 'Park Agent (staff)',
};

/** "Receive, inspect and hand over", from the flags: the actions this agent has at the hub, in custody order. */
export function actionsLine(assignment: ParkAgentAssignment): string {
  const parts = [
    assignment.canReceive ? 'receive' : null,
    assignment.canInspect ? 'inspect' : null,
    assignment.canRelease ? 'hand over' : null,
  ].filter((part): part is string => part !== null);
  if (parts.length === 0) return 'No custody actions yet';
  const last = parts.pop();
  const head = parts.join(', ');
  const sentence = head === '' ? (last ?? '') : `${head} and ${last ?? ''}`;
  return sentence.charAt(0).toUpperCase() + sentence.slice(1);
}
