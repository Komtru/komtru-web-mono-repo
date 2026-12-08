// Request and response shapes for T-064's routes. Responses are loose objects pinning only what
// clients branch on, as trade.validation.ts does: the services own the views.
import { z } from 'zod';
import { selfArrangedShipmentSchema } from '../domain/fulfilment.js';
import { DELIVERY_EXTENSION_REASONS } from '../domain/fulfilmentEvents.js';

export const extensionParamSchema = z.object({ id: z.uuid(), requestId: z.uuid() });

export const selfArrangedBodySchema = selfArrangedShipmentSchema;

export const extensionBodySchema = z.object({
  reason: z.enum(DELIVERY_EXTENSION_REASONS),
  requestedDueAt: z.iso.datetime().transform((value) => new Date(value)),
  note: z.string().trim().min(1).max(500).optional(),
});

/**
 * X2's Park branch (T-093). The destination hub is required and the origin optional: a seller who
 * will carry the parcel to the collection hub themselves names one hub, which the server stores as a
 * null origin — the same journey as origin = destination, and the one `canTransition` skips
 * `IN_TRANSIT` for.
 *
 * The carrier fields are optional here because on the Park route they are normally filled in by the
 * origin hub's agent at dispatch; a seller who already has a waybill from the lorry park may supply
 * one.
 */
export const parkShipmentBodySchema = z.strictObject({
  destinationHubId: z.uuid(),
  originHubId: z.uuid().optional(),
  waybill: z.string().trim().min(3).max(60).optional(),
  transitCarrier: z.string().trim().min(2).max(120).optional(),
  driverPhone: z.string().trim().min(7).max(24).optional(),
  vehiclePlate: z.string().trim().min(3).max(16).optional(),
});

/**
 * X2's company branch (T-087). Just the company: there is no price, no rate and no quote anywhere
 * in this module (m2 §11 — the delivery fee is agreed between seller and company outside Komtru),
 * and the pickup address is the trade's own ships-from address, which the server already holds.
 */
export const companyShipmentBodySchema = z.strictObject({ companyId: z.uuid() });

export const companyShipmentResponseSchema = z.looseObject({
  package: z.looseObject({
    id: z.uuid(),
    status: z.string(),
    companyId: z.uuid(),
    companyName: z.string(),
  }),
});

/** A hub exactly as the two Park responses carry it: where it is, when it is open, nothing else. */
const parkHubSchema = z.object({
  id: z.uuid(),
  code: z.string(),
  name: z.string(),
  branch: z.string(),
  cityId: z.uuid(),
  addressLine: z.string(),
  landmark: z.string().nullable(),
  operatingHours: z.string().nullable(),
});

/** No money: the seller's ship response carries no fee. The handover read below carries the display-only one. */
export const parkShipmentResponseSchema = z.looseObject({
  parcel: z.looseObject({
    id: z.uuid(),
    status: z.string(),
    dropoffPin: z.string(),
    dropoffHub: parkHubSchema,
    collectionHub: parkHubSchema,
  }),
});

export const parkHandoverResponseSchema = z.looseObject({
  tradeId: z.uuid(),
  parcelId: z.uuid(),
  status: z.string(),
  yourRole: z.string(),
  leg: z.enum(['DROPOFF', 'PICKUP']),
  /** Null once the PIN has been locked by three wrong attempts: there is nothing to show. */
  pin: z.string().nullable(),
  pinLocked: z.boolean(),
  pinVerified: z.boolean(),
  attemptsRemaining: z.number().int(),
  dropoffHub: parkHubSchema,
  collectionHub: parkHubSchema,
  sameHub: z.boolean(),
  /** Display only (C23, T-094): cash to the agent at pickup, not through Komtru. */
  cashHandlingFee: z.strictObject({
    currency: z.string(),
    minMinor: z.string(),
    maxMinor: z.string(),
    rangeLabel: z.string(),
    paidTo: z.literal('AGENT_IN_CASH'),
    throughKomtru: z.literal(false),
    notice: z.string(),
  }),
});

export const shipOptionsResponseSchema = z.looseObject({
  tradeId: z.uuid(),
  tradeCode: z.string(),
  options: z.array(
    z.looseObject({ kind: z.enum(['PARK', 'COMPANY', 'SELF_ARRANGED']), available: z.boolean() }),
  ),
  /**
   * The courier already asked, or null — pinned, not left to the loose object, because a screen
   * reloaded after the choice has no other way to tell. A requested package does not move the
   * trade (it stays FUNDED until a courier really has the item), so the dispatch guard still lets
   * this read through and the options above are still listed beside it.
   */
  requested: z.looseObject({ packageId: z.uuid(), companyId: z.uuid(), status: z.string() }).nullable(),
});

export const deliveryDeadlineResponseSchema = z.looseObject({
  deadline: z.looseObject({ id: z.uuid(), status: z.string(), dueAt: z.string() }).nullable(),
  extensionRequest: z.looseObject({ id: z.uuid(), status: z.string() }).nullable(),
});

export const extensionResponseSchema = z.looseObject({ id: z.uuid(), status: z.string() });
