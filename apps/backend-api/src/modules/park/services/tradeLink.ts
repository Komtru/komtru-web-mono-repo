// Park and the trade, joined (T-093). Four subscribers, each the whole of what one custody event
// means to the trade behind the parcel:
//
//   park.parcel.received (leg SOURCE)  -> BEGIN_CUSTODY, FUNDED -> SHIPPED
//   park.parcel.released               -> a PARK_CUSTODY delivery signal, SHIPPED -> INSPECTION
//   park.parcel.exception              -> a PARK_EXCEPTION hold on the trade
//   park.parcel.exception_cleared      -> the hold lifted
//
// Three rules shape all four.
//
//  1. **Park decides nothing about the trade.** Every move here goes through the trades module's own
//     machinery — `applyTransition` for the state machine, `applyDeliverySignalIn` for M7 §6's
//     weighting, `placeHold`/`releaseHold` for the freeze. A release is a *signal*, not a transition
//     this module performs: whether it starts the inspection clock is the delivery-signal consumer's
//     call, and it stays that way so there is one place that answer is made.
//  2. **Everything runs in the event's own transaction**, so the trade's change and the claim on the
//     event commit together. A handler that threw after moving the trade would be retried and would
//     have to be safe twice; this way it either happened or it did not.
//  3. **A redelivered event changes nothing twice.** The guards are real ones — the trade's current
//     status, the delivery signal's own reference dedup, the `trade_holds_one_active` index — not a
//     "have I seen this event" table.
//
// The direction of the dependency is why this file is in park: park may read the trades barrel (it
// already does), trades knows nothing of park, and nothing here imports a park HTTP concern.
import { eq } from 'drizzle-orm';
import type { Tx } from '../../../platform/events/publish.js';
import {
  applyDeliverySignalIn,
  applyTransition,
  placeHold,
  releaseHold,
  trades,
} from '../../trades/index.js';
import type { CustodyLeg } from '../domain/custody.js';

export type ShipOutcome = 'SHIPPED' | 'ALREADY_SHIPPED' | 'NOT_FUNDED' | 'UNKNOWN_TRADE' | 'IGNORED';

/**
 * A parcel has reached a hub: if that is the *source* leg, custody has begun and the trade ships.
 *
 * Only the source leg. A `DESTINATION` receipt is the parcel arriving where the buyer collects it,
 * by which time the trade has been SHIPPED since the drop-off — that receipt's job is to tell the
 * buyer (T-094, which reads `finalHub`), not to move anything.
 *
 * A **one-hub parcel** (no origin hub, or origin = destination) has exactly one receipt, on the
 * SOURCE leg, and it is both the drop-off and the arrival. This handler therefore ships the trade on
 * it and T-094 notifies the buyer on the same event — which is precisely what `finalHub` on the
 * payload is for, and why neither of them reads the parcel's status to decide.
 *
 * A trade that is not FUNDED is reported and not retried: the parcel really is at the hub, so
 * refusing the event would not undo that, and a trade that has moved on (or been refunded under the
 * seller's feet) is a case for a person, not for a redelivery.
 */
export async function onParcelReceived(
  tx: Tx,
  payload: { tradeId: string; parcelId: string; hubId: string; leg: CustodyLeg; receivedByUserId: string },
): Promise<ShipOutcome> {
  if (payload.leg !== 'SOURCE') return 'IGNORED';

  const [trade] = await tx
    .select({ id: trades.id, status: trades.status })
    .from(trades)
    .where(eq(trades.id, payload.tradeId))
    .for('update');
  if (!trade) return 'UNKNOWN_TRADE';
  if (trade.status !== 'FUNDED') {
    // Already SHIPPED is the ordinary retry; anything else is worth a line in the log.
    return trade.status === 'SHIPPED' ? 'ALREADY_SHIPPED' : 'NOT_FUNDED';
  }

  await applyTransition(tx, {
    tradeId: trade.id,
    action: 'BEGIN_CUSTODY',
    to: 'SHIPPED',
    actor: { type: 'LOGISTICS', id: payload.receivedByUserId },
    context: { method: 'PARK', parcelId: payload.parcelId, hubId: payload.hubId },
    // The ship step parked the trade at AWAITING_SHIPMENT while it waited for the seller to carry the
    // parcel over. However custody begins, that wait is over (the same `set` the self-arranged
    // branch uses).
    set: { fulfilmentSubstate: null },
  });
  return 'SHIPPED';
}

/**
 * The buyer has the parcel: one `PARK_CUSTODY` delivery signal, and the consumer does the rest.
 *
 * `PARK_CUSTODY` is a trusted source (M7 §6), so the trade moves SHIPPED -> INSPECTION and the
 * inspection clock starts — but that is `decideDeliverySignal`'s judgement, taken from the trade's
 * own status, not an assumption made here. A release on a trade that is somewhere else is recorded
 * as evidence and moves nothing, which is the honest outcome.
 *
 * Repeating is safe without a guard of its own: the signal is deduplicated on its reference, so a
 * second `park.parcel.released` for the same parcel answers `DUPLICATE`.
 */
export async function onParcelReleased(
  tx: Tx,
  clock: () => Date,
  payload: {
    tradeId: string;
    parcelId: string;
    hubId: string;
    releasedByUserId: string;
    releasedAt: string;
  },
): Promise<ReturnType<typeof applyDeliverySignalIn>> {
  return applyDeliverySignalIn(tx, clock, {
    tradeId: payload.tradeId,
    source: 'PARK_CUSTODY',
    occurredAt: payload.releasedAt,
    // The agent who released it. Not a party to the trade, which is why `PARK_CUSTODY` is not one of
    // the sources the consumer checks an actor against.
    actorUserId: payload.releasedByUserId,
    reference: { kind: 'PARK_PARCEL', id: payload.parcelId },
    hubId: payload.hubId,
  });
}

/**
 * A frozen parcel freezes its trade: a `PARK_EXCEPTION` hold, which stops auto-release and the
 * ledger's payout without hiding where the trade is (design §6.2).
 *
 * The reason carried over is the agent's own note, because that is the sentence TrustOps and the
 * parties will read. The custody case is already open (the exception opened it) and is where the
 * decision is taken; this hold is what stops money moving in the meantime.
 *
 * The trade is read **FOR UPDATE**, which is the contract `lockTradeForRelease` states for anyone
 * writing `trade_holds`: the release path takes only `FOR SHARE`, so without this a hold inserted in
 * the same instant is invisible to a release already in flight and the escrow pays out to the seller
 * on a trade that is also held. `placeHold` takes the same lock for a caller that forgets.
 */
export async function onParcelException(
  tx: Tx,
  payload: {
    tradeId: string;
    parcelId: string;
    reason: 'SEAL' | 'INCIDENT';
    note: string;
    raisedByUserId: string | null;
  },
): Promise<'PLACED' | 'ALREADY_HELD' | 'UNKNOWN_TRADE'> {
  const [trade] = await tx
    .select({ id: trades.id })
    .from(trades)
    .where(eq(trades.id, payload.tradeId))
    .for('update');
  if (!trade) return 'UNKNOWN_TRADE';

  return placeHold(tx, {
    tradeId: payload.tradeId,
    source: 'PARK_EXCEPTION',
    reason:
      payload.reason === 'SEAL' ? `Park custody: ${payload.note}` : `Park custody incident: ${payload.note}`,
    placedByActorType: payload.raisedByUserId === null ? 'SYSTEM' : 'LOGISTICS',
    placedByActorId: payload.raisedByUserId,
  });
}

/**
 * Staff cleared the incident: the hold goes, and nothing else about the trade changes.
 *
 * Locks the trade the same way the hold above does, and for the same reason: lifting a hold is as
 * much a change to what the release path may do as placing one, and a release reading `trade_holds`
 * between this UPDATE and its COMMIT must wait rather than see a half-lifted freeze.
 */
export async function onParcelExceptionCleared(
  tx: Tx,
  payload: { tradeId: string; reason: string; clearedByUserId: string | null },
): Promise<'RELEASED' | 'NO_ACTIVE_HOLD' | 'UNKNOWN_TRADE'> {
  const [trade] = await tx
    .select({ id: trades.id })
    .from(trades)
    .where(eq(trades.id, payload.tradeId))
    .for('update');
  if (!trade) return 'UNKNOWN_TRADE';

  return releaseHold(tx, {
    tradeId: payload.tradeId,
    source: 'PARK_EXCEPTION',
    reason: payload.reason,
    releasedByActorType: payload.clearedByUserId === null ? 'SYSTEM' : 'STAFF',
    releasedByActorId: payload.clearedByUserId,
  });
}
