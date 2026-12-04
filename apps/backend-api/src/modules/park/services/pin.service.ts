// Handover PINs (design §7.2, §7.4.3, §7.4.6 and T-092's PIN criteria).
//
// Four digits, from the unbiased generator. Stored twice, for two different jobs: `pin_hash` is a
// domain-separated HMAC, which is how a presented PIN is CHECKED, and `pin_enc` is AES-GCM, which is
// how the rightful party is SHOWN theirs. Never plaintext in a column, a log or an event.
//
// The attempt is charged BEFORE the comparison, the same rule as `identity/services/otp.service.ts`:
// a caller who cuts the connection on a wrong PIN must not get a free guess. The consequence is that
// the caller's transaction has to COMMIT on a wrong PIN too, so `validatePin` RETURNS an outcome and
// never throws for one — the controller raises the 4xx after the commit.
import { and, eq, isNull, sql } from 'drizzle-orm';
import type { Encryption } from '../../../platform/crypto/encryption.js';
import type { HmacHasher } from '../../../platform/crypto/hmac.js';
import { randomNumericCode } from '../../../platform/crypto/random.js';
import type { Tx } from '../../../platform/events/publish.js';
import { PIN_DIGITS, PIN_MAX_ATTEMPTS } from '../domain/custody.js';
import { hashPin, matchesPin, type PinLeg } from '../domain/pin.js';
import { parkHandoverPins, type ParkHandoverPin } from '../infrastructure/postgres/schema/parcels.js';
import { openCustodyCase, priorPinAttempt, recordCustody } from './trail.js';

export interface PinDeps {
  hasher: HmacHasher;
  encryption: Encryption;
}

/**
 * Issues the leg's PIN, superseding any live one.
 *
 * The T-093 seam: the ship step issues `DROPOFF` and `PICKUP` when it creates the parcel, and
 * TrustOps re-issues one after clearing an incident (TO-PA5). The partial unique index
 * `park_handover_pins_one_live` is what makes "one live PIN per (parcel, leg)" true under two
 * concurrent issues, not the supersede below — that only keeps the index satisfied.
 *
 * Returns the plaintext ONCE, for a caller that has to hand it to the party there and then. Nothing
 * stores it; a later read goes through `revealPin`.
 */
export async function issuePin(
  tx: Tx,
  deps: PinDeps,
  input: { parcelId: string; leg: PinLeg },
): Promise<{ pinId: string; pin: string }> {
  await tx
    .update(parkHandoverPins)
    .set({ supersededAt: sql`now()` })
    .where(
      and(
        eq(parkHandoverPins.parcelId, input.parcelId),
        eq(parkHandoverPins.leg, input.leg),
        isNull(parkHandoverPins.supersededAt),
      ),
    );

  const pin = randomNumericCode(PIN_DIGITS);
  const [row] = await tx
    .insert(parkHandoverPins)
    .values({
      parcelId: input.parcelId,
      leg: input.leg,
      pinHash: hashPin(deps.hasher, { parcelId: input.parcelId, leg: input.leg, pin }),
      pinEnc: deps.encryption.encrypt(pin),
      maxAttempts: PIN_MAX_ATTEMPTS,
    })
    .returning({ id: parkHandoverPins.id });
  if (!row) throw new Error('park: a handover PIN insert returned no row');
  return { pinId: row.id, pin };
}

/** The live PIN row for a leg, or undefined. */
export async function livePin(
  tx: Pick<Tx, 'select'>,
  input: { parcelId: string; leg: PinLeg; forUpdate?: boolean },
): Promise<ParkHandoverPin | undefined> {
  const query = tx
    .select()
    .from(parkHandoverPins)
    .where(
      and(
        eq(parkHandoverPins.parcelId, input.parcelId),
        eq(parkHandoverPins.leg, input.leg),
        isNull(parkHandoverPins.supersededAt),
      ),
    )
    .limit(1);
  return (await (input.forUpdate === true ? query.for('update') : query))[0];
}

/**
 * What anyone outside this file may know about a live PIN: whether it works, never what it is.
 *
 * `livePin` returns the row, `pin_hash` and `pin_enc` included, because validating and revealing
 * need them. Nothing above the service layer does, and a caller that forwarded the row would ship
 * the sealed PIN to a client. This projection is what the agent surface reads, so that mistake
 * cannot be made by forgetting something.
 */
export interface PinFacts {
  id: string;
  parcelId: string;
  leg: PinLeg;
  attemptsCount: number;
  maxAttempts: number;
  lockedAt: Date | null;
  verifiedAt: Date | null;
}

export async function livePinFacts(
  tx: Pick<Tx, 'select'>,
  input: { parcelId: string; leg: PinLeg },
): Promise<PinFacts | undefined> {
  const pin = await livePin(tx, input);
  if (!pin) return undefined;
  return {
    id: pin.id,
    parcelId: pin.parcelId,
    leg: pin.leg,
    attemptsCount: pin.attemptsCount,
    maxAttempts: pin.maxAttempts,
    lockedAt: pin.lockedAt,
    verifiedAt: pin.verifiedAt,
  };
}

/**
 * The four digits, for the leg's rightful party ONLY.
 *
 * This function cannot tell who is asking, and deliberately does not try: the party check is the
 * caller's — the seller for `DROPOFF`, the buyer for `PICKUP` (AB2, T-093) — because only the trade
 * knows who those people are. Every caller must prove the party before calling it, and no HTTP route
 * in this module exposes it: an agent never needs to read a PIN, only to check one.
 */
export async function revealPin(
  tx: Pick<Tx, 'select'>,
  deps: PinDeps,
  input: { parcelId: string; leg: PinLeg },
): Promise<string | undefined> {
  const pin = await livePin(tx, input);
  return pin ? deps.encryption.decrypt(pin.pinEnc) : undefined;
}

export type PinOutcome =
  /** The PIN is right and this is the first time: the caller may act on it. */
  | { outcome: 'MATCHED'; pin: ParkHandoverPin }
  /**
   * The PIN is right and was already spent on a step that has already happened: a retry of a request
   * whose response the client never saw. Nothing is charged, nothing is written, and the caller must
   * NOT act again.
   */
  | { outcome: 'REPLAYED'; pin: ParkHandoverPin }
  | { outcome: 'WRONG'; attemptsRemaining: number; locked: boolean; caseId: string | null }
  /** Already locked when this attempt arrived. Not charged: the cap is spent and release is frozen. */
  | { outcome: 'LOCKED' }
  /** Spent on a step already taken, and the digits do not match it either. */
  | { outcome: 'SPENT' }
  | { outcome: 'MISSING' };

export interface ValidateInput {
  parcelId: string;
  leg: PinLeg;
  pin: string;
  hubId: string;
  actorAgentId: string;
  /** True when the step this PIN authorises has already happened — see `REPLAYED`. */
  alreadyDone: boolean;
  /**
   * The caller's `Idempotency-Key`, when it sent one. An attempt already charged under this key is
   * never charged again, whatever its verdict was — see `priorPinAttempt`.
   */
  idempotencyKey?: string | undefined;
}

/**
 * Spends one attempt and says whether the PIN matched.
 *
 * `FOR UPDATE` on the PIN row is the whole concurrency story, as it is for an OTP: two agents (or one
 * agent twice) presenting a PIN at the same moment both reach it, the second blocks, and under READ
 * COMMITTED re-reads the row once the first commits — so it sees the spent attempt or the lock,
 * rather than racing it. That is also what makes "three attempts" three and not six.
 */
export async function validatePin(tx: Tx, deps: PinDeps, input: ValidateInput): Promise<PinOutcome> {
  const pin = await livePin(tx, { parcelId: input.parcelId, leg: input.leg, forUpdate: true });
  if (!pin) return { outcome: 'MISSING' };

  // A retry under the key that already paid for this attempt, answered from the attempt itself
  // rather than from the gate's stored response — which a thrown refusal does not leave behind.
  // Checked before the lock, so the third attempt's own retry still answers "wrong", with zero
  // remaining, rather than the flat `LOCKED` of a fresh fourth guess.
  if (input.idempotencyKey !== undefined) {
    const prior = await priorPinAttempt(tx, {
      parcelId: input.parcelId,
      pinId: pin.id,
      idempotencyKey: input.idempotencyKey,
    });
    const detail = prior?.detail as { matched?: boolean; attemptsCount?: number } | undefined;
    if (detail) {
      if (detail.matched === true) return { outcome: 'REPLAYED', pin };
      return {
        outcome: 'WRONG',
        attemptsRemaining: Math.max(0, pin.maxAttempts - (detail.attemptsCount ?? pin.attemptsCount)),
        locked: pin.lockedAt !== null,
        caseId: null,
      };
    }
  }

  if (pin.lockedAt !== null) return { outcome: 'LOCKED' };

  const subject = { parcelId: input.parcelId, leg: input.leg, pin: input.pin };

  if (pin.verifiedAt !== null) {
    // A spent PIN charges nothing either way. There is nothing left to brute-force — the step it
    // authorised has happened — and charging would let a repeat lock a PIN after the fact, which is
    // the denial of service the attempt cap itself would then be.
    if (input.alreadyDone && matchesPin(deps.hasher, subject, pin.pinHash)) {
      return { outcome: 'REPLAYED', pin };
    }
    return { outcome: 'SPENT' };
  }

  const attemptsCount = pin.attemptsCount + 1;
  const matched = matchesPin(deps.hasher, subject, pin.pinHash);
  const exhausted = !matched && attemptsCount >= pin.maxAttempts;

  const [updated] = await tx
    .update(parkHandoverPins)
    .set({
      attemptsCount,
      ...(matched ? { verifiedAt: sql`now()` } : {}),
      ...(exhausted ? { lockedAt: sql`now()` } : {}),
    })
    .where(eq(parkHandoverPins.id, pin.id))
    .returning();
  if (!updated) throw new Error('park: a handover PIN update returned no row');

  // Every attempt is on the parcel's timeline, right or wrong: the accountability panel (P0-05) is
  // the reason the table is append-only, and "who tried the PIN three times" is what it is for.
  const attempt = await recordCustody(tx, {
    parcelId: input.parcelId,
    hubId: input.hubId,
    actorAgentId: input.actorAgentId,
    kind: 'PIN_ATTEMPT',
    detail: {
      leg: input.leg,
      matched,
      attemptsCount,
      locked: exhausted,
      pinId: pin.id,
      ...(input.idempotencyKey === undefined ? {} : { idempotencyKey: input.idempotencyKey }),
    },
  });

  if (matched) return { outcome: 'MATCHED', pin: updated };

  // Three strikes: the PIN locks (which freezes release — `LOCKED` above refuses every later
  // attempt), and TrustOps gets a custody case to decide (U5, TO-PA5).
  const caseId = exhausted
    ? (
        await openCustodyCase(tx, {
          parcelId: input.parcelId,
          incidentId: attempt.id,
          title: 'Handover PIN locked after three failed attempts',
          facts: { reason: 'PIN_LOCKED', leg: input.leg, hubId: input.hubId },
        })
      ).caseId
    : null;

  return {
    outcome: 'WRONG',
    attemptsRemaining: Math.max(0, pin.maxAttempts - attemptsCount),
    locked: exhausted,
    caseId,
  };
}
