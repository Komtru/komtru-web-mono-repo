// The two pieces of bookkeeping every custody action shares: the append-only custody event, and the
// custody case a parcel in trouble opens. Separate from the services that call them so `pin`,
// `custody` and `exception` can each use them without importing one another.
import { and, desc, eq, sql } from 'drizzle-orm';
import { registerCase, type CaseFacts } from '../../cases/index.js';
import type { Tx } from '../../../platform/events/publish.js';
import type { SealState } from '../domain/seal.js';
import { parkCustodyEvents, type ParkCustodyEvent } from '../infrastructure/postgres/schema/parcels.js';
import type { CustodyEventKind } from '../infrastructure/postgres/schema/enums.js';

export const CUSTODY_CASE_SUBJECT_TYPE = 'park_parcel';

export interface CustodyEventInput {
  parcelId: string;
  hubId: string;
  /** The assignment that acted. Null for a system action (the ageing job, T-093). */
  actorAgentId: string | null;
  kind: CustodyEventKind;
  sealState?: SealState | null;
  photoFileId?: string | null;
  detail?: Record<string, unknown>;
}

/**
 * One row of the parcel's custody history. `occurred_at` is the column default, which is Postgres's
 * clock: design §7.2 asks for the server's time on every custody event, and a client's idea of when
 * it scanned a parcel is exactly the thing a custody dispute turns on.
 */
export async function recordCustody(tx: Tx, input: CustodyEventInput): Promise<ParkCustodyEvent> {
  const [row] = await tx
    .insert(parkCustodyEvents)
    .values({
      parcelId: input.parcelId,
      hubId: input.hubId,
      actorAgentId: input.actorAgentId,
      kind: input.kind,
      sealState: input.sealState ?? null,
      photoFileId: input.photoFileId ?? null,
      detail: input.detail ?? {},
    })
    .returning();
  if (!row) throw new Error('park: a custody event insert returned no row');
  return row;
}

/** The parcel's timeline, newest first. Paginated by the caller; this takes a limit and an offset. */
export async function custodyTimeline(
  tx: Pick<Tx, 'select'>,
  parcelId: string,
  page: { limit: number; offset: number },
): Promise<ParkCustodyEvent[]> {
  return tx
    .select()
    .from(parkCustodyEvents)
    .where(eq(parkCustodyEvents.parcelId, parcelId))
    .orderBy(desc(parkCustodyEvents.occurredAt), desc(parkCustodyEvents.id))
    .limit(page.limit)
    .offset(page.offset);
}

/**
 * A PIN attempt already recorded under this idempotency key, if any.
 *
 * The platform's idempotency gate stores a handler's RESPONSE, and releases its claim when a handler
 * throws — so a retried wrong PIN would run again and burn a second of the three attempts, which is
 * the field case the key exists to stop (a dropped response on a motor-park connection, not a second
 * guess). The attempt is charged in the same transaction as this row, so this row IS the record of
 * whether the key has been charged, and it survives the claim being released.
 */
export async function priorPinAttempt(
  tx: Pick<Tx, 'select'>,
  input: { parcelId: string; leg: string; idempotencyKey: string },
): Promise<ParkCustodyEvent | undefined> {
  const [row] = await tx
    .select()
    .from(parkCustodyEvents)
    .where(
      and(
        eq(parkCustodyEvents.parcelId, input.parcelId),
        eq(parkCustodyEvents.kind, 'PIN_ATTEMPT'),
        sql`${parkCustodyEvents.detail}->>'leg' = ${input.leg}`,
        sql`${parkCustodyEvents.detail}->>'idempotencyKey' = ${input.idempotencyKey}`,
      ),
    )
    .orderBy(desc(parkCustodyEvents.occurredAt), desc(parkCustodyEvents.id))
    .limit(1);
  return row;
}

/** How many custody events a parcel has, for the timeline's page count. */
export async function countCustody(tx: Pick<Tx, 'select'>, parcelId: string): Promise<number> {
  const [row] = await tx
    .select({ count: sql<string>`count(*)` })
    .from(parkCustodyEvents)
    .where(eq(parkCustodyEvents.parcelId, parcelId));
  return Number(row?.count ?? 0);
}

/** Whether this kind has already been recorded for the parcel — a cheap repeat guard for a retry. */
export async function hasCustodyEvent(
  tx: Pick<Tx, 'select'>,
  parcelId: string,
  kind: CustodyEventKind,
): Promise<boolean> {
  const [row] = await tx
    .select({ id: parkCustodyEvents.id })
    .from(parkCustodyEvents)
    .where(and(eq(parkCustodyEvents.parcelId, parcelId), eq(parkCustodyEvents.kind, kind)))
    .limit(1);
  return row !== undefined;
}

/**
 * Opens the `CUSTODY` case TrustOps works (TO-PA5, P0-04), for a locked PIN or an exception.
 *
 * `registerCase` is idempotent on (type, subject), so a parcel normally has one custody case however
 * many times it is retried. A case that was already decided or closed is never silently reopened, so
 * a fresh incident after a closed one registers under `<parcelId>:<incidentId>` and becomes staff
 * work of its own — the same shape T-091 uses for a resubmitted application.
 */
export async function openCustodyCase(
  tx: Tx,
  input: { parcelId: string; incidentId: string; title: string; facts: CaseFacts },
): Promise<string> {
  const first = await registerCase(tx, {
    type: 'CUSTODY',
    subjectType: CUSTODY_CASE_SUBJECT_TYPE,
    subjectId: input.parcelId,
    title: input.title,
    priority: 'HIGH',
    facts: input.facts,
  });
  if (!first.reopenRequired) return first.case.id;

  const again = await registerCase(tx, {
    type: 'CUSTODY',
    subjectType: CUSTODY_CASE_SUBJECT_TYPE,
    subjectId: `${input.parcelId}:${input.incidentId}`,
    title: input.title,
    priority: 'HIGH',
    facts: input.facts,
  });
  return again.case.id;
}
