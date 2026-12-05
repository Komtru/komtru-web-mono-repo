// What the logistics module publishes, through the transactional outbox, in the transaction that made
// it true (m2 §4 `events.ts`). No payload carries an email address or a phone number: an invitation is
// named by its id and channel, and the address stays sealed in its row.
import { defineEvent } from '@komtru/shared-types';
import { z } from 'zod';
// The delivery-signal payload is the trades module's, through its barrel: logistics publishes in
// design §7.5's shape rather than inventing a second one. The arrow points this way only — trades
// knows nothing of logistics — which is the same direction park's trade link takes.
import { deliverySignalPayloadSchema } from '../../trades/index.js';
import { COMPANY_STATUSES } from './company.js';
import { INVITATION_CHANNELS } from './contact.js';
import { MEMBER_ROLES } from './membership.js';
import { PACKAGE_STATUSES } from './package.js';

const role = z.enum(MEMBER_ROLES);

export const logisticsCompanyCreated = defineEvent(
  'logistics.company.created',
  1,
  z.object({ companyId: z.uuid(), name: z.string().min(1), createdByUserId: z.uuid() }),
);

export const logisticsCompanyUpdated = defineEvent(
  'logistics.company.updated',
  1,
  z.object({ companyId: z.uuid(), name: z.string().min(1), status: z.enum(COMPANY_STATUSES) }),
);

/**
 * A membership row now exists for a real account, at `INVITED`: either the invited address already
 * belonged to a verified account (`LINKED`), or a pending invitation just materialised because its
 * invitee verified that address (`INVITATION`). Notify tells the invitee (m2 §13.5).
 */
export const logisticsMemberInvited = defineEvent(
  'logistics.member.invited',
  1,
  z.object({
    memberId: z.uuid(),
    companyId: z.uuid(),
    companyName: z.string().min(1),
    userId: z.uuid(),
    role,
    via: z.enum(['LINKED', 'INVITATION']),
  }),
);

/** Login is acceptance (m2 §2): the first logistics sign-in moved the row to ACTIVE. */
export const logisticsMemberActivated = defineEvent(
  'logistics.member.activated',
  1,
  z.object({ memberId: z.uuid(), companyId: z.uuid(), userId: z.uuid() }),
);

export const logisticsMemberRoleChanged = defineEvent(
  'logistics.member.role_changed',
  1,
  z.object({ memberId: z.uuid(), companyId: z.uuid(), userId: z.uuid(), from: role, to: role }),
);

export const logisticsMemberRemoved = defineEvent(
  'logistics.member.removed',
  1,
  z.object({ memberId: z.uuid(), companyId: z.uuid(), userId: z.uuid() }),
);

/**
 * An invitation to an address no verified account holds yet. Notify sends the invitee a "sign up and
 * join" message from it (owner ruling, 2026-11-28), resolving the sealed address from the invitation
 * row itself: the payload names the company, never the address.
 */
export const logisticsInvitationCreated = defineEvent(
  'logistics.invitation.created',
  1,
  z.object({
    invitationId: z.uuid(),
    companyId: z.uuid(),
    companyName: z.string().min(1),
    role,
    channel: z.enum(INVITATION_CHANNELS),
  }),
);

export const logisticsInvitationCancelled = defineEvent(
  'logistics.invitation.cancelled',
  1,
  z.object({ invitationId: z.uuid(), companyId: z.uuid() }),
);

// ── Packages (T-087, m2 §6) ─────────────────────────────────────────────────────────────────────

const packageRef = {
  packageId: z.uuid(),
  companyId: z.uuid(),
  tradeId: z.uuid(),
};

/** A seller handed a trade to a company. The company's portal is what answers it (m2 §5b). */
export const logisticsPackageRequested = defineEvent(
  'logistics.package.requested',
  1,
  z.object({ ...packageRef, companyName: z.string().min(1), requestedByUserId: z.uuid() }),
);

/**
 * Every move of the pipeline, including the accept, the rejection and the delivery, so one
 * subscriber can push "refetch" into the company's room. Deliberately thin — a status and the ids,
 * no reason text and no tracking number: the room is a signal, the HTTP read is the disclosure.
 */
export const logisticsPackageStatusChanged = defineEvent(
  'logistics.package.status_changed',
  1,
  z.object({
    ...packageRef,
    from: z.enum(PACKAGE_STATUSES),
    to: z.enum(PACKAGE_STATUSES),
    actorUserId: z.uuid().nullable(),
  }),
);

/**
 * The company refused the request. The seller is told (notify binds this) and sent back to the ship
 * step to choose again — another company, or their own arrangement, which m2 §10 keeps permanent.
 */
export const logisticsPackageRejected = defineEvent(
  'logistics.package.rejected',
  1,
  z.object({
    ...packageRef,
    companyName: z.string().min(1),
    sellerUserId: z.uuid(),
    tradeCode: z.string().min(1),
    reason: z.string().min(1),
  }),
);

/**
 * The parcel reached the buyer — **in design §7.5's shared delivery-signal shape**, with
 * `source: 'PARTNER_PORTAL'`, so the trades module's one delivery-signal consumer weighs it exactly
 * as it weighs Park custody and the two human sources. This module decides nothing about the trade;
 * it says what happened and the consumer decides what that means (M7 §6).
 */
export const logisticsPackageDelivered = defineEvent(
  'logistics.package.delivered',
  1,
  deliverySignalPayloadSchema.extend({
    source: z.literal('PARTNER_PORTAL'),
    packageId: z.uuid(),
    companyId: z.uuid(),
  }),
);
