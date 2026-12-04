// Trade holds (design §6.2): a freeze on a trade's auto-transitions and on its release, without
// hiding where the trade is. `trade_holds` has existed since T-021 and `hasActiveHold` has been read
// by inspection, auto-release and the ledger's last line of defence ever since; **F-062 is the first
// thing that writes one**, for `PARK_EXCEPTION`.
//
// Two rules, both carried by the partial unique index `trade_holds_one_active` rather than by a
// read-then-write here:
//
//  - **one active hold per (trade, source)**, so a redelivered `park.parcel.exception` — or two
//    agents reporting the same crushed box in the same second — is one hold, not two;
//  - **a released hold does not block the next one**, because the index only covers rows with
//    `released_at IS NULL`, so a parcel that is frozen, cleared and frozen again works.
//
// A hold is never placed or lifted by whoever happens to touch the trade next. It is placed by the
// event that made it true and lifted by the event that made it false, which is why both functions
// take the caller's transaction.
import { and, eq, isNull } from 'drizzle-orm';
import type { Tx } from '../../../platform/events/publish.js';
import { tradeHolds } from '../infrastructure/postgres/schema/escrow.js';
import type { tradeActorType, tradeHoldSource } from '../infrastructure/postgres/schema/enums.js';
import { recordActivity } from './trade.service.js';

type HoldSource = (typeof tradeHoldSource.enumValues)[number];
type ActorType = (typeof tradeActorType.enumValues)[number];

export interface PlaceHoldInput {
  tradeId: string;
  source: HoldSource;
  reason: string;
  placedByActorType: ActorType;
  /** The person behind it, when there is one. A system hold has none. */
  placedByActorId?: string | null;
}

export type HoldOutcome = 'PLACED' | 'ALREADY_HELD';

/**
 * Freezes a trade. Safe to repeat: the second call hits `trade_holds_one_active` and is reported as
 * `ALREADY_HELD` without writing a second activity row, so an event delivered twice reads as one
 * hold on the trade's timeline too.
 */
export async function placeHold(tx: Tx, input: PlaceHoldInput): Promise<HoldOutcome> {
  const [row] = await tx
    .insert(tradeHolds)
    .values({
      tradeId: input.tradeId,
      source: input.source,
      reason: input.reason,
      placedByActorType: input.placedByActorType,
      ...(input.placedByActorId ? { placedByActorId: input.placedByActorId } : {}),
    })
    .onConflictDoNothing()
    .returning({ id: tradeHolds.id });
  if (!row) return 'ALREADY_HELD';

  await recordActivity(tx, {
    tradeId: input.tradeId,
    type: 'NOTE',
    actorType: input.placedByActorType,
    ...(input.placedByActorId ? { actorId: input.placedByActorId } : {}),
    summary: `Trade held: ${input.reason}`,
    metadata: { event: 'HOLD_PLACED', source: input.source },
  });
  return 'PLACED';
}

export interface ReleaseHoldInput {
  tradeId: string;
  source: HoldSource;
  reason: string;
  releasedByActorType: ActorType;
  releasedByActorId?: string | null;
}

export type ReleaseOutcome = 'RELEASED' | 'NO_ACTIVE_HOLD';

/**
 * Lifts the active hold of one source, leaving every other source's hold exactly where it is: a
 * cleared custody incident must not release a RISK hold nobody has looked at. `NO_ACTIVE_HOLD` is not
 * an error — it is the honest answer to a clear arriving twice, or to one arriving for a trade that
 * was never held.
 */
export async function releaseHold(tx: Tx, input: ReleaseHoldInput): Promise<ReleaseOutcome> {
  const [row] = await tx
    .update(tradeHolds)
    .set({
      releasedAt: new Date(),
      releaseReason: input.reason,
      ...(input.releasedByActorId ? { releasedByActorId: input.releasedByActorId } : {}),
    })
    .where(
      and(
        eq(tradeHolds.tradeId, input.tradeId),
        eq(tradeHolds.source, input.source),
        isNull(tradeHolds.releasedAt),
      ),
    )
    .returning({ id: tradeHolds.id });
  if (!row) return 'NO_ACTIVE_HOLD';

  await recordActivity(tx, {
    tradeId: input.tradeId,
    type: 'NOTE',
    actorType: input.releasedByActorType,
    ...(input.releasedByActorId ? { actorId: input.releasedByActorId } : {}),
    summary: `Trade hold lifted: ${input.reason}`,
    metadata: { event: 'HOLD_RELEASED', source: input.source },
  });
  return 'RELEASED';
}

/** The sources currently holding a trade, for a read model that has to say why. */
export async function activeHoldSources(tx: Pick<Tx, 'select'>, tradeId: string): Promise<HoldSource[]> {
  const rows = await tx
    .select({ source: tradeHolds.source })
    .from(tradeHolds)
    .where(and(eq(tradeHolds.tradeId, tradeId), isNull(tradeHolds.releasedAt)));
  return rows.map((row) => row.source);
}
