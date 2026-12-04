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
 * One row of the parcel's custody history, timed by the server.
 *
 * `occurred_at` is written as `clock_timestamp()` and NOT left to the column's `now()` default.
 * `now()` is the TRANSACTION's start time, so the PIN attempt and the receipt that a single drop-off
 * writes would share it to the microsecond, and the only tiebreak left would be a random uuid — which
 * means the P0-05 accountability panel could show "released" above "PIN checked" on one page load and
 * below it on the next. `clock_timestamp()` advances inside a transaction, so the order rows were
 * written in is the order they read back in. The column default stays as it is; nothing here needs a
 * migration, but every custody row must be written through this function to inherit the guarantee.
 *
 * A client's idea of when it scanned a parcel never appears: that is the thing a custody dispute
 * turns on, and a park agent's device clock is not evidence.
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
      occurredAt: sql`clock_timestamp()`,
    })
    .returning();
  if (!row) throw new Error('park: a custody event insert returned no row');
  return row;
}

/**
 * The parcel's timeline, newest first.
 *
 * Ordered by `occurred_at` alone-plus-id: `recordCustody` writes a per-statement clock, so this is
 * the order the events were written in, including two written in one transaction.
 */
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
  input: { parcelId: string; pinId: string; idempotencyKey: string },
): Promise<ParkCustodyEvent | undefined> {
  const [row] = await tx
    .select()
    .from(parkCustodyEvents)
    .where(
      and(
        eq(parkCustodyEvents.parcelId, input.parcelId),
        eq(parkCustodyEvents.kind, 'PIN_ATTEMPT'),
        // Scoped to the PIN ROW, not to the leg: TrustOps re-issuing a PIN after an incident
        // (TO-PA5) supersedes the old row and starts a fresh count, and a key used against the old
        // one must not answer for the new one with a stale `attemptsCount`.
        sql`${parkCustodyEvents.detail}->>'pinId' = ${input.pinId}`,
        sql`${parkCustodyEvents.detail}->>'idempotencyKey' = ${input.idempotencyKey}`,
      ),
    )
    .orderBy(desc(parkCustodyEvents.occurredAt), desc(parkCustodyEvents.id))
    .limit(1);
  return row;
}

/**
 * The part of a custody event's `detail` a client may read.
 *
 * `idempotencyKey` and `pinId` are this module's own bookkeeping, not custody history. The key in
 * particular is a token the client chose: handing it back on a timeline every agent at the hub can
 * read would let one agent replay another's request.
 */
export const publicDetail = (detail: Record<string, unknown> | null): Record<string, unknown> => {
  const { idempotencyKey: _key, pinId: _pin, ...rest } = detail ?? {};
  return rest;
};

/** How many custody events a parcel has, for the timeline's page count. */
export async function countCustody(tx: Pick<Tx, 'select'>, parcelId: string): Promise<number> {
  const [row] = await tx
    .select({ count: sql<string>`count(*)` })
    .from(parkCustodyEvents)
    .where(eq(parkCustodyEvents.parcelId, parcelId));
  return Number(row?.count ?? 0);
}

/**
 * Opens the `CUSTODY` case TrustOps works (TO-PA5, P0-04), for a locked PIN or an exception.
 *
 * `registerCase` is idempotent on (type, subject), so a parcel normally has one custody case however
 * many times it is retried. A case that was already decided or closed is never silently reopened, so
 * a fresh incident after a closed one registers under `<parcelId>:<incidentId>` and becomes staff
 * work of its own — the same shape T-091 uses for a resubmitted application.
 */
export interface OpenedCase {
  caseId: string;
  /**
   * Whether this call created the case, as opposed to joining one the parcel already had.
   *
   * A sweep that runs hourly over the same parcel reports work it did, not work it found: `opened`
   * is what a count of "cases opened" may add up, and the caller's own total is what it found.
   */
  opened: boolean;
}

export async function openCustodyCase(
  tx: Tx,
  input: { parcelId: string; incidentId: string; title: string; facts: CaseFacts },
): Promise<OpenedCase> {
  const first = await registerCase(tx, {
    type: 'CUSTODY',
    subjectType: CUSTODY_CASE_SUBJECT_TYPE,
    subjectId: input.parcelId,
    title: input.title,
    priority: 'HIGH',
    facts: input.facts,
  });
  if (!first.reopenRequired) return { caseId: first.case.id, opened: first.created };

  const again = await registerCase(tx, {
    type: 'CUSTODY',
    subjectType: CUSTODY_CASE_SUBJECT_TYPE,
    subjectId: `${input.parcelId}:${input.incidentId}`,
    title: input.title,
    priority: 'HIGH',
    facts: input.facts,
  });
  return { caseId: again.case.id, opened: again.created };
}
