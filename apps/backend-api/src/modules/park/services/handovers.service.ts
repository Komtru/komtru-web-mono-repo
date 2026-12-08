// The handover log (T-094, PE1): how many parcels an agent's hubs have handed over, and the most recent
// ones. There is NO money here, by design (C23): the cash handling fee is between buyer and agent, and the
// agent app shows counts and releases, never earnings. A release is the `RELEASED` custody event, which is
// written once per parcel inside the same transaction as the PIN match, so a count is a count of handovers.
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import type { Db } from '../../../db/index.js';
import { ApiError } from '../../../platform/errors.js';
import { parkCustodyEvents, parkParcels } from '../infrastructure/postgres/schema/parcels.js';
import { agentAssignments } from './custody.service.js';

export interface HandoverCounts {
  /** Since midnight Africa/Lagos, which is the day a hub counts its shift by. */
  today: number;
  last7Days: number;
  last30Days: number;
  allTime: number;
}

export interface HandoverLog {
  /** The hub asked for, or null when the log spans every hub the agent works at. */
  hub: { id: string; code: string; name: string } | null;
  counts: HandoverCounts;
  items: { parcelId: string; tradeId: string; hubId: string; releasedAt: Date }[];
  total: number;
}

const notYourHub = (): ApiError =>
  new ApiError(404, 'NOT_FOUND', 'That hub is not one of yours', 'Pick one of the hubs you work at.');

export async function handoverLog(
  db: Db,
  input: { userId: string; hubId?: string; now: Date; limit: number; offset: number },
): Promise<HandoverLog> {
  const assignments = await agentAssignments(db, input.userId);
  const mine = input.hubId === undefined ? assignments : assignments.filter((a) => a.hub.id === input.hubId);
  // The hub comes from the caller's own assignments, so a hub id they are not assigned to is a 404 and
  // never a read of someone else's log.
  if (input.hubId !== undefined && mine.length === 0) throw notYourHub();
  const hubIds = mine.map((a) => a.hub.id);
  const hub = input.hubId === undefined ? null : mine[0]?.hub;
  const scope = hub ? { id: hub.id, code: hub.code, name: hub.name } : null;
  if (hubIds.length === 0) {
    return { hub: scope, counts: { today: 0, last7Days: 0, last30Days: 0, allTime: 0 }, items: [], total: 0 };
  }

  const where = and(eq(parkCustodyEvents.kind, 'RELEASED'), inArray(parkCustodyEvents.hubId, hubIds));
  const at = sql`${input.now.toISOString()}::timestamptz`;
  const [counted] = await db
    .select({
      today: sql<string>`count(*) FILTER (WHERE ${parkCustodyEvents.occurredAt} >= date_trunc('day', ${at} AT TIME ZONE 'Africa/Lagos') AT TIME ZONE 'Africa/Lagos' AND ${parkCustodyEvents.occurredAt} <= ${at})`,
      last7Days: sql<string>`count(*) FILTER (WHERE ${parkCustodyEvents.occurredAt} > ${at} - interval '7 days' AND ${parkCustodyEvents.occurredAt} <= ${at})`,
      last30Days: sql<string>`count(*) FILTER (WHERE ${parkCustodyEvents.occurredAt} > ${at} - interval '30 days' AND ${parkCustodyEvents.occurredAt} <= ${at})`,
      allTime: sql<string>`count(*)`,
    })
    .from(parkCustodyEvents)
    .where(where);

  const rows = await db
    .select({
      parcelId: parkCustodyEvents.parcelId,
      tradeId: parkParcels.tradeId,
      hubId: parkCustodyEvents.hubId,
      releasedAt: parkCustodyEvents.occurredAt,
    })
    .from(parkCustodyEvents)
    .innerJoin(parkParcels, eq(parkParcels.id, parkCustodyEvents.parcelId))
    .where(where)
    .orderBy(desc(parkCustodyEvents.occurredAt), desc(parkCustodyEvents.id))
    .limit(input.limit)
    .offset(input.offset);

  const allTime = Number(counted?.allTime ?? 0);
  return {
    hub: scope,
    counts: {
      today: Number(counted?.today ?? 0),
      last7Days: Number(counted?.last7Days ?? 0),
      last30Days: Number(counted?.last30Days ?? 0),
      allTime,
    },
    items: rows,
    total: allTime,
  };
}
