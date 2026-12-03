// What the park module publishes, through the transactional outbox, in the transaction that made it true
// (design §7.5). Nothing here carries a document, a phone number, or the staff-only policy citation.
import { defineEvent } from '@komtru/shared-types';
import { z } from 'zod';
import { PARK_APPLICATION_STATUSES } from './status.js';

export const parkApplicationSubmitted = defineEvent(
  'park.application.submitted',
  1,
  z.object({
    applicationId: z.uuid(),
    userId: z.uuid(),
    caseId: z.uuid(),
    submission: z.number().int().min(1),
  }),
);

/** Consumed by Notifications: the applicant is told, in staff's words. */
export const parkApplicationDecided = defineEvent(
  'park.application.decided',
  1,
  z.object({
    applicationId: z.uuid(),
    userId: z.uuid(),
    outcome: z.enum(['APPROVED', 'CHANGES_REQUESTED', 'REJECTED']),
    status: z.enum(PARK_APPLICATION_STATUSES),
    reason: z.string().min(1),
    requested: z.array(z.object({ kind: z.enum(['DOCUMENT', 'FIELD']), key: z.string() })),
    decidedByUserId: z.uuid(),
  }),
);

export const parkHubCreated = defineEvent(
  'park.hub.created',
  1,
  z.object({ hubId: z.uuid(), code: z.string(), cityId: z.uuid(), applicationId: z.uuid().nullable() }),
);

export const parkHubActivated = defineEvent(
  'park.hub.activated',
  1,
  z.object({
    hubId: z.uuid(),
    code: z.string(),
    cityId: z.uuid(),
    primaryAgentUserId: z.uuid(),
    activatedByUserId: z.uuid(),
  }),
);

/** Consumed by coverage (cache invalidation) and, later, by in-flight parcels' custody cases. */
export const parkHubSuspended = defineEvent(
  'park.hub.suspended',
  1,
  z.object({ hubId: z.uuid(), code: z.string(), cityId: z.uuid(), reason: z.string().min(1) }),
);

export const parkHubLifecycleChanged = defineEvent(
  'park.hub.lifecycle_changed',
  1,
  z.object({
    hubId: z.uuid(),
    code: z.string(),
    cityId: z.uuid(),
    action: z.enum(['REINSTATED', 'REVERIFICATION_REQUESTED', 'PRIMARY_AGENT_CHANGED', 'CLOSED', 'REOPENED']),
    reason: z.string().min(1),
  }),
);
