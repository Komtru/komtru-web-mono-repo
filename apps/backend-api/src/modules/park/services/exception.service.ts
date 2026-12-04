// Exceptions (design §7.4.7, U6, PA10). A damaged or tampered seal, or an agent's incident report,
// freezes the parcel: it moves to `EXCEPTION`, the state it came from is STORED on the row (never
// re-derived later, and never named by the caller), a custody case opens for TrustOps, and
// `park.parcel.exception` goes out — which T-093 turns into a `PARK_EXCEPTION` hold on the trade.
//
// Clearing one (`clearException`, below) resumes the STORED prior state and publishes
// `park.parcel.exception_cleared`, which is what lifts the trade's hold. `canTransition` refuses to
// leave `EXCEPTION` for anything else, so the row's own memory is the only way back. The TrustOps
// decision screen that calls it is T-095's.
import { and, eq, sql } from 'drizzle-orm';
import { ApiError } from '../../../platform/errors.js';
import { publish, type Tx } from '../../../platform/events/publish.js';
import { canMove, custodyHubId, type ParcelFacts } from '../domain/custody.js';
import { parkParcelException, parkParcelExceptionCleared } from '../domain/events.js';
import type { ParcelStatus } from '../domain/parcel.js';
import type { SealState } from '../domain/seal.js';
import { parkParcels, type ParkParcel } from '../infrastructure/postgres/schema/parcels.js';
import { openCustodyCase, recordCustody } from './trail.js';

export type ExceptionReason = 'SEAL' | 'INCIDENT';

export interface RaiseExceptionInput {
  parcel: ParkParcel;
  reason: ExceptionReason;
  note: string;
  sealState?: SealState | null;
  photoFileId?: string | null;
  /** The assignment that reported it, and the person behind it. */
  actorAgentId: string;
  actorUserId: string;
}

export interface ExceptionResult {
  parcel: ParkParcel;
  caseId: string;
  /** False when the parcel was already frozen: the report is recorded, nothing moves twice. */
  moved: boolean;
}

/**
 * Freezes the parcel and opens the case, in the caller's transaction.
 *
 * A second report of an already-frozen parcel is recorded on the timeline and attached to the open
 * case, and moves nothing: `canTransition` refuses `EXCEPTION -> EXCEPTION`, and re-storing
 * `status_before_exception` would overwrite the state the parcel has to resume to, which is the one
 * fact a clear cannot be recovered without.
 */
export async function raiseException(tx: Tx, input: RaiseExceptionInput): Promise<ExceptionResult> {
  const facts: ParcelFacts = input.parcel;
  const hubId = custodyHubId(facts);
  const frozen = input.parcel.status === 'EXCEPTION';

  if (!frozen && !canMove(facts, 'EXCEPTION')) {
    // A released parcel is finished with: an exception on one is meaningless (domain/parcel.ts).
    throw new ApiError(
      409,
      'INVALID_TRANSITION',
      'This parcel cannot be put on hold',
      `A parcel that is ${input.parcel.status} cannot be moved to EXCEPTION.`,
    );
  }

  const event = await recordCustody(tx, {
    parcelId: input.parcel.id,
    hubId,
    actorAgentId: input.actorAgentId,
    kind: 'EXCEPTION_RAISED',
    sealState: input.sealState ?? null,
    photoFileId: input.photoFileId ?? null,
    detail: { reason: input.reason, note: input.note, statusBefore: input.parcel.status },
  });

  let parcel = input.parcel;
  if (!frozen) {
    const [updated] = await tx
      .update(parkParcels)
      .set({
        status: 'EXCEPTION',
        statusBeforeException: input.parcel.status,
        updatedAt: sql`now()`,
      })
      .where(eq(parkParcels.id, input.parcel.id))
      .returning();
    if (!updated) throw new Error('park: freezing a parcel returned no row');
    parcel = updated;
  }

  const statusBefore = parcel.statusBeforeException ?? input.parcel.status;
  const caseId = await openCustodyCase(tx, {
    parcelId: parcel.id,
    incidentId: event.id,
    title: input.reason === 'SEAL' ? 'Parcel seal damaged or tampered' : 'Parcel incident reported',
    facts: {
      reason: input.reason,
      hubId,
      sealState: input.sealState ?? null,
      statusBefore,
      tradeId: parcel.tradeId,
    },
  });

  if (!frozen) {
    await publish(tx, parkParcelException, {
      payload: {
        parcelId: parcel.id,
        tradeId: parcel.tradeId,
        hubId,
        reason: input.reason,
        sealState: input.sealState ?? null,
        statusBefore,
        caseId,
        note: input.note,
        raisedByUserId: input.actorUserId,
      },
      aggregateType: 'park.parcel',
      aggregateId: parcel.id,
      actor: { type: 'LOGISTICS', id: input.actorUserId },
    });
  }

  return { parcel, caseId, moved: !frozen };
}

export interface ClearExceptionInput {
  parcel: ParkParcel;
  reason: string;
  /** The assignment that cleared it, when a hub did. Null for a staff or system clear. */
  actorAgentId?: string | null;
  /** The staff member who decided. Null when the system cleared it. */
  actorUserId?: string | null;
}

export interface ClearExceptionResult {
  parcel: ParkParcel;
  resumedStatus: ParcelStatus;
  /** False when the parcel was not frozen: nothing to clear, nothing written. */
  cleared: boolean;
}

/**
 * Lifts a hold: the parcel resumes the state STORED when it was frozen, and
 * `park.parcel.exception_cleared` tells the trade to release its `PARK_EXCEPTION` hold.
 *
 * The state it resumes to is never named by the caller — `canTransition` refuses to leave
 * `EXCEPTION` for anything but `status_before_exception`, so the row's own memory is the only way
 * back, and a clear cannot be used to push a parcel forward a step.
 *
 * **The TrustOps decision screen and its route are T-095's** (TO-PA5: clear for another attempt,
 * keep held, escalate). F-062 ships the mechanism and the trade's side of it; nothing in the HTTP
 * surface calls this yet, which is recorded as a known gap rather than hidden behind a route no
 * screen reaches.
 */
export async function clearException(tx: Tx, input: ClearExceptionInput): Promise<ClearExceptionResult> {
  if (input.parcel.status !== 'EXCEPTION') {
    return { parcel: input.parcel, resumedStatus: input.parcel.status, cleared: false };
  }
  const resumedStatus = input.parcel.statusBeforeException;
  if (resumedStatus === null) {
    // The table's own check constraint makes this unreachable; if it ever happens, the parcel has
    // forgotten where it was and a guess would be worse than a refusal.
    throw new Error('park: a frozen parcel has no state to resume to');
  }
  if (!canMove(input.parcel, resumedStatus)) {
    throw new ApiError(
      409,
      'INVALID_TRANSITION',
      'This hold cannot be lifted',
      `A parcel frozen from ${resumedStatus} cannot resume it.`,
    );
  }

  const hubId = custodyHubId(input.parcel);
  const [updated] = await tx
    .update(parkParcels)
    .set({ status: resumedStatus, statusBeforeException: null, updatedAt: sql`now()` })
    .where(and(eq(parkParcels.id, input.parcel.id), eq(parkParcels.status, 'EXCEPTION')))
    .returning();
  if (!updated) throw new Error('park: clearing a hold returned no row');

  await recordCustody(tx, {
    parcelId: updated.id,
    hubId,
    actorAgentId: input.actorAgentId ?? null,
    kind: 'EXCEPTION_CLEARED',
    detail: { reason: input.reason, resumedStatus },
  });

  await publish(tx, parkParcelExceptionCleared, {
    payload: {
      parcelId: updated.id,
      tradeId: updated.tradeId,
      hubId,
      resumedStatus,
      reason: input.reason,
      clearedByUserId: input.actorUserId ?? null,
    },
    aggregateType: 'park.parcel',
    aggregateId: updated.id,
    actor: input.actorUserId ? { type: 'STAFF', id: input.actorUserId } : undefined,
  });

  return { parcel: updated, resumedStatus, cleared: true };
}
