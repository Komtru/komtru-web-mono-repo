// Exceptions (design §7.4.7, U6, PA10). A damaged or tampered seal, or an agent's incident report,
// freezes the parcel: it moves to `EXCEPTION`, the state it came from is STORED on the row (never
// re-derived later, and never named by the caller), a custody case opens for TrustOps, and
// `park.parcel.exception` goes out — which T-093 turns into a `PARK_EXCEPTION` hold on the trade.
//
// Clearing one is TrustOps' (T-095): `canTransition` already refuses to leave `EXCEPTION` for
// anything but the stored prior state, so the way back is the row's own memory.
import { eq, sql } from 'drizzle-orm';
import { ApiError } from '../../../platform/errors.js';
import { publish, type Tx } from '../../../platform/events/publish.js';
import { canMove, custodyHubId, type ParcelFacts } from '../domain/custody.js';
import { parkParcelException } from '../domain/events.js';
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

export const alreadyFrozen = (): ApiError =>
  new ApiError(
    409,
    'CONFLICT',
    'This parcel is already on hold',
    'Komtru is already looking into this parcel. Add anything new to the open case.',
  );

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
