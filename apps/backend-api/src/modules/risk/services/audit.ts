// Every staff write is one transaction holding the change, its audit row (identity's admin action log) and its
// outbox event, so a decision that cannot be explained afterwards does not happen.
import { writeAudit } from '../../identity/index.js';
import type { Tx } from '../../../platform/events/publish.js';
import type { StaffActor } from './ports.js';

export const RISK_AUDIT = {
  CASE_TAKEN: 'ADMIN_RISK_CASE_TAKEN',
  CASE_OPENED: 'ADMIN_RISK_CASE_OPENED',
  CASE_RESOLVED: 'ADMIN_RISK_CASE_RESOLVED',
  RESTRICTION_REQUESTED: 'ADMIN_RISK_RESTRICTION_REQUESTED',
  RESTRICTION_APPROVED: 'ADMIN_RISK_RESTRICTION_APPROVED',
  RESTRICTION_REJECTED: 'ADMIN_RISK_RESTRICTION_REJECTED',
  RESTRICTION_LIFTED: 'ADMIN_RISK_RESTRICTION_LIFTED',
  WATCHLIST_ADDED: 'ADMIN_WATCHLIST_ADDED',
  WATCHLIST_APPROVED: 'ADMIN_WATCHLIST_APPROVED',
  WATCHLIST_REJECTED: 'ADMIN_WATCHLIST_REJECTED',
  WATCHLIST_REMOVED: 'ADMIN_WATCHLIST_REMOVED',
} as const;

export const auditRisk = (
  tx: Tx,
  actor: StaffActor,
  action: (typeof RISK_AUDIT)[keyof typeof RISK_AUDIT],
  input: { subjectUserId?: string | null; reason: string; metadata?: Record<string, unknown> },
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
    metadata: { reason: input.reason, ...input.metadata },
  });
