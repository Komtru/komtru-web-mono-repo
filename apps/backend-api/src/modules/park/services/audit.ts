// Every staff change to a hub is one transaction holding the row, its history row, identity's audit row
// and the outbox event: the logistics pattern. A change nobody can explain afterwards does not happen.
import type { Tx } from '../../../platform/events/publish.js';
import { writeAudit } from '../../identity/index.js';

export const PARK_AUDIT = {
  HUB_ACTIVATED: 'PARK_HUB_ACTIVATED',
  HUB_SUSPENDED: 'PARK_HUB_SUSPENDED',
  HUB_REINSTATED: 'PARK_HUB_REINSTATED',
  HUB_REVERIFICATION_REQUESTED: 'PARK_HUB_REVERIFICATION_REQUESTED',
  HUB_PRIMARY_AGENT_CHANGED: 'PARK_HUB_PRIMARY_AGENT_CHANGED',
  HUB_CLOSED: 'PARK_HUB_CLOSED',
  HUB_REOPENED: 'PARK_HUB_REOPENED',
  AUTHORITY_CONFIRMED: 'PARK_APPLICATION_AUTHORITY_CONFIRMED',
  APPLICATION_REGISTERED: 'PARK_APPLICATION_REGISTERED',
  PARCEL_EXCEPTION_CLEARED: 'PARK_PARCEL_EXCEPTION_CLEARED',
} as const;
export type ParkAuditAction = (typeof PARK_AUDIT)[keyof typeof PARK_AUDIT];

export interface StaffActor {
  userId: string;
  roles: readonly string[];
  sessionId?: string | undefined;
  /** Already checked with `net.isIP`: the audit column is `inet`. */
  ip?: string | null;
  userAgent?: string | null;
}

export const writeParkAudit = (
  tx: Tx,
  actor: StaffActor,
  action: ParkAuditAction,
  input: { subjectUserId?: string | null; metadata: Record<string, unknown> },
) =>
  writeAudit(tx, {
    action,
    outcome: 'SUCCESS',
    actorType: 'STAFF',
    actorUserId: actor.userId,
    subjectUserId: input.subjectUserId ?? null,
    sessionId: actor.sessionId ?? null,
    ip: actor.ip ?? null,
    userAgent: actor.userAgent ?? null,
    metadata: input.metadata,
  });
