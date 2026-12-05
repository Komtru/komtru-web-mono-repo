// The package and the trade, joined (T-087). Three moments of the pipeline mean something to the
// trade behind the package, and this file is the whole of each:
//
//   accepted / rejected  -> the trade's `fulfilment_substate`, and a line in its activity log
//   SHIPPED              -> BEGIN_CUSTODY, FUNDED -> SHIPPED
//   DELIVERED            -> a PARTNER_PORTAL delivery signal, weighed by M7 §6's one consumer
//
// The same three rules park's own trade link states apply here, for the same reasons:
//
//  1. **Logistics decides nothing about the trade.** `applyTransition` moves the state machine and
//     `applyDeliverySignalIn` weighs the signal. Whether a delivery starts the inspection clock is
//     the delivery-signal consumer's call and stays that way, so there is one place that answer is
//     made.
//  2. **Everything runs in the caller's transaction**, so the package row and the trade's change
//     commit or roll back together. There is no window in which a SHIPPED package sits against a
//     FUNDED trade.
//  3. **A repeat changes nothing twice.** The guards are real — the trade's own status in the
//     conditional UPDATE, the delivery signal's dedup on its reference — not a "have I seen this"
//     table.
//
// The direction of the dependency is why this file is in logistics: logistics may read the trades
// barrel, trades knows nothing of logistics, and nothing here imports an HTTP concern.
import { eq } from 'drizzle-orm';
import type { Tx } from '../../../platform/events/publish.js';
import { applyTransition, recordActivity, trades } from '../../trades/index.js';

export interface TradeFacts {
  id: string;
  tradeCode: string;
  sellerUserId: string | null;
  status: string;
}

/** The trade behind a package, under a row lock, or undefined if it is gone. */
export async function lockTradeForPackage(tx: Tx, tradeId: string): Promise<TradeFacts | undefined> {
  const [row] = await tx
    .select({
      id: trades.id,
      tradeCode: trades.tradeCode,
      sellerUserId: trades.sellerUserId,
      status: trades.status,
    })
    .from(trades)
    .where(eq(trades.id, tradeId))
    .for('update');
  return row;
}

/**
 * A company has the request and is working on it: the trade waits at `AWAITING_SHIPMENT`.
 *
 * Not a transition — the trade stays FUNDED, because nothing has moved yet; the seller still has
 * the item and a courier has only agreed to come for it. `fulfilment_substate` is the trade saying
 * "a shipment is arranged and I am waiting for it", which is exactly m2 §7a's dormant value and
 * what the Park branch uses for the identical wait. The status guard in the WHERE is what stops a
 * concurrent refund being overwritten by a late courier acceptance.
 */
export async function markAwaitingShipment(tx: Tx, tradeId: string): Promise<void> {
  await tx.update(trades).set({ fulfilmentSubstate: 'AWAITING_SHIPMENT' }).where(eq(trades.id, tradeId));
}

/**
 * The company refused: the trade stops waiting, and the seller is back at the ship step.
 *
 * Clearing the substate IS the "returns them to the ship-step choices" of the acceptance criteria —
 * the trade is FUNDED again with nothing arranged, which is the state `GET /trades/:id/ship-options`
 * answers, and the rejected package is terminal so `logistics_packages_trade_live_uidx` lets the
 * seller pick a different company. Self-arranged shipping was never taken away (m2 §10).
 */
export async function clearAwaitingShipment(tx: Tx, tradeId: string): Promise<void> {
  await tx.update(trades).set({ fulfilmentSubstate: null }).where(eq(trades.id, tradeId));
}

/**
 * A line in the trade's own lifecycle log, so the rejection is visible where a person looks for the
 * history of a trade rather than only in the courier's portal (m2 §6, conflict C6).
 *
 * `NOTE` with an `event` in the metadata, which is how every other courier-shaped activity row in
 * this codebase is written. The parties' feed shows only the `ACTIVITY_EVENT_KIND` allowlist, so
 * this row is for TrustOps and the trade's own record; what the seller is TOLD is the notification.
 */
export const recordPackageActivity = (
  tx: Tx,
  input: {
    tradeId: string;
    summary: string;
    event: string;
    actorUserId: string | null;
    metadata?: Record<string, unknown>;
  },
): Promise<void> =>
  recordActivity(tx, {
    tradeId: input.tradeId,
    type: 'NOTE',
    actorType: input.actorUserId === null ? 'SYSTEM' : 'LOGISTICS',
    ...(input.actorUserId === null ? {} : { actorId: input.actorUserId }),
    summary: input.summary,
    metadata: { event: input.event, method: 'COMPANY', ...input.metadata },
  });

export type ShipOutcome = 'SHIPPED' | 'ALREADY_SHIPPED' | 'NOT_FUNDED';

/**
 * The package is on its way: custody has begun and the trade ships.
 *
 * A trade that is not FUNDED is **reported, not refused**: the parcel really did leave with the
 * courier, so turning the portal call down would not un-ship it, and a trade that has moved on (or
 * been refunded under the seller's feet) is a case for a person. Park's parcel-received handler
 * takes the identical line, for the identical reason.
 */
export async function beginCustody(
  tx: Tx,
  input: { trade: TradeFacts; packageId: string; companyId: string; actorUserId: string },
): Promise<ShipOutcome> {
  if (input.trade.status !== 'FUNDED') {
    return input.trade.status === 'SHIPPED' ? 'ALREADY_SHIPPED' : 'NOT_FUNDED';
  }
  await applyTransition(tx, {
    tradeId: input.trade.id,
    action: 'BEGIN_CUSTODY',
    to: 'SHIPPED',
    actor: { type: 'LOGISTICS', id: input.actorUserId },
    context: { method: 'COMPANY', packageId: input.packageId, companyId: input.companyId },
    // The ship step parked the trade at AWAITING_SHIPMENT while the courier worked. However custody
    // begins, that wait is over (the same `set` the self-arranged and Park branches use).
    set: { fulfilmentSubstate: null },
  });
  return 'SHIPPED';
}
