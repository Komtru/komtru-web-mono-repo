// The ship step (T-064, F-026): what the seller may choose and shipping with their own arrangement.
// Mirrors `apps/backend-api/src/modules/trades/http/fulfilment.routes.ts` field for field.
//
// Which options are offered is the platform's decision, computed from the trade's cities and the enabled
// companies: a screen renders the list it is given and never works out availability itself. Park is always
// listed, with the reason when it is not available.
import { z } from 'zod';
import { defineEndpoint } from './contracts.js';
import { tradeViewSchema } from './trades.js';

const tradeParams = z.object({ id: z.uuid() });

const parkReasonSchema = z.looseObject({ code: z.string(), message: z.string() });

export const shipOptionSchema = z.discriminatedUnion('kind', [
  z.looseObject({
    kind: z.literal('PARK'),
    label: z.string(),
    available: z.boolean(),
    reason: parkReasonSchema.nullable(),
  }),
  z.looseObject({
    kind: z.literal('COMPANY'),
    companyId: z.string(),
    name: z.string(),
    available: z.boolean(),
  }),
  z.looseObject({
    kind: z.literal('SELF_ARRANGED'),
    label: z.string(),
    available: z.boolean(),
    requiredFields: z.array(z.string()),
  }),
]);
export type ShipOption = z.infer<typeof shipOptionSchema>;

/**
 * The courier the seller already asked, or null.
 *
 * A requested package does not move the trade — it stays FUNDED until a courier really has the
 * item — so the dispatch guard still lets the ship step load, and the options below are still
 * computed. This field is the only thing telling a reloaded screen that the choice has been made.
 */
export const requestedPackageSchema = z.looseObject({
  packageId: z.uuid(),
  companyId: z.string(),
  status: z.string(),
});
export type RequestedPackage = z.infer<typeof requestedPackageSchema>;

export const shipOptionsSchema = z.looseObject({
  tradeId: z.uuid(),
  tradeCode: z.string(),
  options: z.array(shipOptionSchema),
  requested: requestedPackageSchema.nullable().default(null),
});
export type ShipOptions = z.infer<typeof shipOptionsSchema>;

/** X2: the ways this trade can be shipped. Seller only; 409 until the trade is `FUNDED` (the dispatch guard, X1). */
export const getShipOptions = defineEndpoint({
  method: 'get',
  path: '/trades/:id/ship-options',
  scope: 'CONSUMER',
  schema: { params: tradeParams, response: shipOptionsSchema },
});

/** What the seller must show to mark an item shipped with their own arrangement. All four are required. */
export const selfArrangedBodySchema = z.object({
  waybillNumber: z.string(),
  /** A finished PRIVATE_CASE image upload of the waybill receipt, the seller's own and used nowhere else. */
  receiptFileId: z.uuid(),
  driverPhone: z.string(),
  vehiclePlate: z.string(),
});
export type SelfArrangedBody = z.infer<typeof selfArrangedBodySchema>;

/** Marks the trade shipped and answers with it as it now stands. A replay by the same seller is harmless. */
export const shipSelfArranged = defineEndpoint({
  method: 'post',
  path: '/trades/:id/ship/self-arranged',
  scope: 'CONSUMER',
  retryable: true,
  schema: { params: tradeParams, body: selfArrangedBodySchema, response: tradeViewSchema },
});

// --- the Park branch (F-062, T-093) -------------------------------------------------------------
//
// No money anywhere (C23): the cash handling fee is settled between the buyer and the agent at the counter, and
// no field below carries an amount. A PIN travels only to the party whose leg it is — the seller's drop-off PIN
// on the ship answer, the buyer's pickup PIN on their own handover read — and the request can never name a leg.

/** A Park hub as both Park answers carry it: where it is, when it is open, and nothing else. */
export const parkHubSchema = z.object({
  id: z.uuid(),
  code: z.string(),
  name: z.string(),
  branch: z.string(),
  cityId: z.uuid(),
  addressLine: z.string(),
  landmark: z.string().nullable(),
  operatingHours: z.string().nullable(),
});
export type ParkHub = z.infer<typeof parkHubSchema>;

/**
 * X2's choice. `destinationHubId` is the hub the buyer will collect from; `originHubId` is the hub the seller
 * will drop the parcel at, and omitting it means they will carry it to the collection hub themselves.
 */
export const parkShipmentBodySchema = z.object({
  destinationHubId: z.uuid(),
  originHubId: z.uuid().optional(),
  waybill: z.string().optional(),
  transitCarrier: z.string().optional(),
  driverPhone: z.string().optional(),
  vehiclePlate: z.string().optional(),
});
export type ParkShipmentBody = z.infer<typeof parkShipmentBodySchema>;

/**
 * The parcel the choice created, with the seller's own drop-off PIN.
 *
 * The trade does not ship here: it stays funded and awaiting shipment until a hub agent logs the parcel in,
 * because until then the seller still has the item. Retrying answers with the same parcel and the same PIN.
 */
export const parkShipmentSchema = z.looseObject({
  parcel: z.looseObject({
    id: z.uuid(),
    status: z.string(),
    dropoffPin: z.string(),
    dropoffHub: parkHubSchema,
    collectionHub: parkHubSchema,
  }),
});
export type ParkShipment = z.infer<typeof parkShipmentSchema>;

export const shipViaPark = defineEndpoint({
  method: 'post',
  path: '/trades/:id/ship/park',
  scope: 'CONSUMER',
  retryable: true,
  schema: { params: tradeParams, body: parkShipmentBodySchema, response: parkShipmentSchema },
});

/**
 * X3 (T-087): the seller asks one of the listed companies to come for the item.
 *
 * `companyId` is one the `COMPANY` options above carried — no price, no rate and no quote, because
 * what a company charges is not part of this contract (m2 §11). The answer is the trade **still
 * FUNDED**, with the package the company now has to accept or refuse: asking is not shipping, and
 * the trade only moves when a courier really has the item. A refusal clears the wait and the ship
 * options are offered again.
 */
export const companyShipmentBodySchema = z.object({ companyId: z.uuid() }).strict();
export type CompanyShipmentBody = z.infer<typeof companyShipmentBodySchema>;

export const companyShipmentSchema = tradeViewSchema.extend({
  package: z.looseObject({
    id: z.uuid(),
    status: z.string(),
    companyId: z.uuid(),
    companyName: z.string(),
  }),
});
export type CompanyShipment = z.infer<typeof companyShipmentSchema>;

export const shipViaCompany = defineEndpoint({
  method: 'post',
  path: '/trades/:id/ship/company',
  scope: 'CONSUMER',
  retryable: true,
  schema: { params: tradeParams, body: companyShipmentBodySchema, response: companyShipmentSchema },
});

/**
 * AB1 and AB2: your hub and your own PIN on a trade going through Park.
 *
 * `leg` is the reader's role's — `DROPOFF` for the seller, `PICKUP` for the buyer — and `pin` is null once
 * three wrong attempts have locked it, because then there is nothing left to show. 404 on a trade that is not
 * going through Park.
 */
export const parkHandoverSchema = z.looseObject({
  tradeId: z.uuid(),
  parcelId: z.uuid(),
  status: z.string(),
  yourRole: z.string(),
  leg: z.enum(['DROPOFF', 'PICKUP']),
  pin: z.string().nullable(),
  pinLocked: z.boolean(),
  pinVerified: z.boolean(),
  attemptsRemaining: z.number().int(),
  dropoffHub: parkHubSchema,
  collectionHub: parkHubSchema,
  /** True when one hub is both ends of the journey, so the parcel never travels. */
  sameHub: z.boolean(),
});
export type ParkHandover = z.infer<typeof parkHandoverSchema>;

export const getParkHandover = defineEndpoint({
  method: 'get',
  path: '/trades/:id/park-handover',
  scope: 'CONSUMER',
  schema: { params: tradeParams, response: parkHandoverSchema },
});

/** The seller says the item arrived (SHIPPED only); the buyer is asked to confirm. Answers with the trade. */
export const reportDelivered = defineEndpoint({
  method: 'post',
  path: '/trades/:id/report-delivered',
  scope: 'CONSUMER',
  retryable: true,
  schema: { params: tradeParams, response: tradeViewSchema },
});

/** The buyer says they have it (SHIPPED or UNCONFIRMED_DELIVERY): inspection starts. Answers with the trade. */
export const confirmDelivery = defineEndpoint({
  method: 'post',
  path: '/trades/:id/confirm-delivery',
  scope: 'CONSUMER',
  retryable: true,
  schema: { params: tradeParams, response: tradeViewSchema },
});

/** DE1: why a seller is late. The platform's own list; a screen words each one. */
export const deliveryExtensionReasonSchema = z.enum([
  'COURIER_PICKUP_DELAYED',
  'RESTOCKING_ITEM',
  'ADDRESS_OR_LOGISTICS_ISSUE',
]);
export type DeliveryExtensionReason = z.infer<typeof deliveryExtensionReasonSchema>;

export const deliveryExtensionSchema = z.looseObject({
  id: z.uuid(),
  status: z.string(),
  reason: z.string().optional(),
  note: z.string().nullable().optional(),
  currentDueAt: z.string().optional(),
  requestedDueAt: z.string().optional(),
});
export type DeliveryExtension = z.infer<typeof deliveryExtensionSchema>;

/** DE1: the seller asks the buyer for more time before the deadline passes. Once per deadline. */
export const requestDeliveryExtension = defineEndpoint({
  method: 'post',
  path: '/trades/:id/delivery-extension',
  scope: 'CONSUMER',
  retryable: true,
  schema: {
    params: tradeParams,
    body: z.object({
      reason: deliveryExtensionReasonSchema,
      /** An ISO instant, later than the current deadline. */
      requestedDueAt: z.iso.datetime(),
      note: z.string().trim().min(1).max(500).optional(),
    }),
    response: deliveryExtensionSchema,
  },
});

const requestParams = z.object({ id: z.uuid(), requestId: z.uuid() });

/** DE2: the buyer agrees to the new date. */
export const acceptDeliveryExtension = defineEndpoint({
  method: 'post',
  path: '/trades/:id/delivery-extension/:requestId/accept',
  scope: 'CONSUMER',
  retryable: true,
  schema: { params: requestParams, response: deliveryExtensionSchema },
});

/** DE2: the buyer declines; the original date stands. */
export const declineDeliveryExtension = defineEndpoint({
  method: 'post',
  path: '/trades/:id/delivery-extension/:requestId/decline',
  scope: 'CONSUMER',
  retryable: true,
  schema: { params: requestParams, response: deliveryExtensionSchema },
});
