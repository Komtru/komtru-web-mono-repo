// Who is told when a parcel reaches the hub the buyer collects from, and with what (T-094, design §7.7).
//
// The notify module binds `park.parcel.received` to the `park.parcel.arrived` template and calls this for the
// audience, inside the event's transaction so the read agrees with the event. The notice carries the hub's
// address and the cash-fee notice. Park returns plain `{ userId, variables }` rather than notify's recipient
// type: notify imports park, so the other direction would be a cycle.
import { eq } from 'drizzle-orm';
import type { Tx } from '../../../platform/events/publish.js';
import { tradeDeepLink, trades } from '../../trades/index.js';
import { parkHubs } from '../infrastructure/postgres/schema/hubs.js';
import { cashHandlingFeeView } from '../../config/index.js';

export interface ArrivalRecipient {
  userId: string;
  variables: Record<string, string>;
}

/** One line a person can walk to: street, then the landmark and the branch when the hub has them. */
const addressOf = (hub: { addressLine: string; landmark: string | null; branch: string }): string =>
  [hub.addressLine, hub.landmark, hub.branch]
    .filter((part): part is string => !!part && part !== '')
    .join(', ');

export async function arrivalAudience(
  tx: Tx,
  payload: { tradeId: string; hubId: string; finalHub: boolean },
  links: { appUrl: string },
): Promise<ArrivalRecipient[]> {
  // The first hub of a two-hub parcel is the seller's drop-off, not something the buyer can collect.
  if (!payload.finalHub) return [];
  const [trade] = await tx
    .select({ buyerUserId: trades.buyerUserId, tradeCode: trades.tradeCode })
    .from(trades)
    .where(eq(trades.id, payload.tradeId));
  // A trade that is gone, or has no buyer yet, has no one to tell. A retry cannot bring either back.
  if (!trade?.buyerUserId) return [];
  const [hub] = await tx.select().from(parkHubs).where(eq(parkHubs.id, payload.hubId));
  if (!hub) return [];
  return [
    {
      userId: trade.buyerUserId,
      variables: {
        tradeCode: trade.tradeCode,
        hubName: hub.name,
        hubAddress: addressOf(hub),
        feeNotice: cashHandlingFeeView().notice,
        link: tradeDeepLink(trade.tradeCode, links.appUrl),
      },
    },
  ];
}
