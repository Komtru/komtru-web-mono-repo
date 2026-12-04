// What the park module publishes, through the transactional outbox, in the transaction that made it true
// (design §7.5). Nothing here carries a document, a phone number, or the staff-only policy citation.
import { defineEvent } from '@komtru/shared-types';
import { z } from 'zod';
import { CUSTODY_LEGS } from './custody.js';
import { PARCEL_STATUSES } from './parcel.js';
import { PARK_APPLICATION_STATUSES } from './status.js';
import { SEAL_STATES } from './seal.js';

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

// ---------------------------------------------------------------------------
// Custody (T-092, design §7.5)
//
// Four events, named exactly as §7.5 names them. None of them carries a price, a fee or a payout:
// C23 keeps money out of Park entirely, and an event is the easiest place for one to leak into the
// rest of the platform.
// ---------------------------------------------------------------------------

/**
 * The parcel is in a hub's hands. `leg` says which end: `SOURCE` is the seller's drop-off (the
 * trade moves to SHIPPED), `DESTINATION` is its arrival for collection (the buyer is told, with the
 * hub address and T-094's cash-fee notice).
 */
export const parkParcelReceived = defineEvent(
  'park.parcel.received',
  1,
  z.object({
    parcelId: z.uuid(),
    tradeId: z.uuid(),
    hubId: z.uuid(),
    leg: z.enum(CUSTODY_LEGS),
    /**
     * True when this is the hub the buyer collects from. A one-hub parcel never has a `DESTINATION`
     * leg, so without this a consumer would have to re-derive the route to know whether the parcel
     * is ready for collection — and T-094's cash-fee notice would never reach that buyer.
     */
    finalHub: z.boolean(),
    receivedByUserId: z.uuid(),
    sealState: z.enum(SEAL_STATES).nullable(),
    photoFileId: z.uuid().nullable(),
  }),
);

/** The agent has looked at the seal and photographed it (U3). An INTACT verdict; a bad one is below. */
export const parkParcelInspected = defineEvent(
  'park.parcel.inspected',
  1,
  z.object({
    parcelId: z.uuid(),
    tradeId: z.uuid(),
    hubId: z.uuid(),
    inspectedByUserId: z.uuid(),
    sealState: z.enum(SEAL_STATES),
    photoFileId: z.uuid().nullable(),
  }),
);

/**
 * A damaged or tampered seal, or an incident report (PA10, U6). Consumed by T-093, which places a
 * `PARK_EXCEPTION` hold on the trade; `statusBefore` is the state the parcel resumes to when staff
 * clear it.
 */
export const parkParcelException = defineEvent(
  'park.parcel.exception',
  1,
  z.object({
    parcelId: z.uuid(),
    tradeId: z.uuid(),
    hubId: z.uuid(),
    reason: z.enum(['SEAL', 'INCIDENT']),
    sealState: z.enum(SEAL_STATES).nullable(),
    statusBefore: z.enum(PARCEL_STATUSES),
    caseId: z.uuid().nullable(),
    note: z.string().min(1),
    /** Null when the system raised it rather than an agent (the ageing job, T-093). */
    raisedByUserId: z.uuid().nullable(),
  }),
);

/**
 * The hold is over: staff have looked at the incident and the parcel resumes the state it was frozen
 * in (TO-PA5). T-093's subscriber releases the trade's `PARK_EXCEPTION` hold on it — which is the
 * other half of "an exception holds the trade, clearing lifts it", and the reason this event exists
 * rather than the hold being lifted by whoever happens to touch the parcel next.
 */
export const parkParcelExceptionCleared = defineEvent(
  'park.parcel.exception_cleared',
  1,
  z.object({
    parcelId: z.uuid(),
    tradeId: z.uuid(),
    hubId: z.uuid(),
    /** The state the parcel has resumed: the one stored when the exception was raised. */
    resumedStatus: z.enum(PARCEL_STATUSES),
    reason: z.string().min(1),
    /** Null when the system cleared it rather than a staff member. */
    clearedByUserId: z.uuid().nullable(),
  }),
);

/**
 * The buyer has their parcel (U4). Park's equivalent of `logistics.package.delivered`: T-093 turns
 * this into the one `DeliverySignalPayload` with `source: 'PARK_CUSTODY'`, which is why every field
 * that payload needs is here. The agent collects the cash handling fee at this moment and Komtru
 * records nothing about it (C23).
 */
export const parkParcelReleased = defineEvent(
  'park.parcel.released',
  1,
  z.object({
    parcelId: z.uuid(),
    tradeId: z.uuid(),
    hubId: z.uuid(),
    releasedByUserId: z.uuid(),
    releasedAt: z.iso.datetime(),
  }),
);
