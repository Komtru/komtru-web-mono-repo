// M13 §6: the events risk listens to. None of the modules that emit them decides what to do about a risk signal
// (§0): they publish a fact, and this turns it into a signal row. Each handler runs inside the bus's claim
// transaction, so a redelivery is a no-op and a handler that throws is retried whole.
import { eq, and, ne } from 'drizzle-orm';
import { isFundedTradeStatus } from '@komtru/shared-types';
import type { Tx } from '../../../platform/events/publish.js';
import { disputeCases } from '../../disputes/index.js';
import { devices } from '../../identity/index.js';
import { faultFor, type FaultOutcome } from '../../reputation/index.js';
import { trades } from '../../trades/index.js';
import type { RiskPorts } from './ports.js';
import { recordSignal, type RecordSignalInput } from './signals.service.js';
import { matchAndRecord } from './watchlist.service.js';

/** A handler returns nothing (the bus reads a returned function as work to run after the commit). */
const record = async (tx: Tx, ports: RiskPorts, input: RecordSignalInput): Promise<void> => {
  await recordSignal(tx, ports, input);
};

export const onSessionReuse = (
  tx: Tx,
  ports: RiskPorts,
  input: { userId: string; scope: string; revokedSessions: number; at: Date },
) =>
  record(tx, ports, {
    userId: input.userId,
    signalType: 'SESSION_REUSE',
    sourceEvent: 'identity.session.reuse_detected',
    detail: { scope: input.scope, revokedSessions: input.revokedSessions },
    now: input.at,
  });

export const onLevelRevoked = (
  tx: Tx,
  ports: RiskPorts,
  input: { userId: string; fromLevel: number; toLevel: number; at: Date },
) =>
  record(tx, ports, {
    userId: input.userId,
    signalType: 'KYC_REJECTED',
    sourceEvent: 'trust.verification.level_revoked',
    detail: { fromLevel: input.fromLevel, toLevel: input.toLevel },
    now: input.at,
  });

export const onRepeatedRejection = (
  tx: Tx,
  ports: RiskPorts,
  input: { userId: string; rejectionCount: number; at: Date },
) =>
  record(tx, ports, {
    userId: input.userId,
    signalType: 'KYC_REPEATED_REJECTION',
    sourceEvent: 'trust.verification.repeated_rejection',
    detail: { rejectionCount: input.rejectionCount },
    now: input.at,
  });

/** M6 D1: the conflicting account is the one a new identifier collided on; the first holder did nothing. */
export const onDuplicateIdentity = (
  tx: Tx,
  ports: RiskPorts,
  input: { conflictingUserId: string; identifierType: string; at: Date },
) =>
  record(tx, ports, {
    userId: input.conflictingUserId,
    signalType: 'DUPLICATE_IDENTITY',
    sourceEvent: 'trust.verification.duplicate_identity_detected',
    detail: { identifierType: input.identifierType },
    now: input.at,
  });

export const onUserReported = (
  tx: Tx,
  ports: RiskPorts,
  input: { subjectUserId: string; reason: string; at: Date },
) =>
  record(tx, ports, {
    userId: input.subjectUserId,
    signalType: 'USER_REPORTED',
    sourceEvent: 'reputation.user.reported',
    detail: { reason: input.reason },
    now: input.at,
  });

/**
 * A device was registered to an account. Two facts follow: if a live watchlist entry names the device it is a hit,
 * and if other accounts already use it, this one is on a shared device (M13 §3.2's own example).
 */
export async function onDeviceRegistered(
  tx: Tx,
  ports: RiskPorts,
  input: { userId: string; deviceId: string; fingerprintHash: string; at: Date },
): Promise<void> {
  await matchAndRecord(tx, ports, {
    kind: 'DEVICE',
    value: input.fingerprintHash.toLowerCase(),
    userId: input.userId,
    sourceEvent: 'identity.device.registered',
    now: input.at,
  });
  // The event carries the fingerprint's hash; the table keeps the raw value. Read it by the device's own id and
  // compare raw to raw (devices_fingerprint_idx).
  const [device] = await tx
    .select({ fingerprint: devices.deviceFingerprint })
    .from(devices)
    .where(eq(devices.id, input.deviceId));
  if (!device) return;
  const others = await tx
    .select({ userId: devices.userId })
    .from(devices)
    .where(and(eq(devices.deviceFingerprint, device.fingerprint), ne(devices.userId, input.userId)));
  const accounts = new Set(others.map((row) => row.userId)).size;
  if (accounts === 0) return;
  await recordSignal(tx, ports, {
    userId: input.userId,
    signalType: 'DEVICE_SHARED',
    sourceEvent: 'identity.device.registered',
    detail: { otherAccounts: accounts },
    now: input.at,
  });
}

/** A sign-in by an account that a live entry names. */
export async function onSignedIn(
  tx: Tx,
  ports: RiskPorts,
  input: { userId: string; at: Date },
): Promise<void> {
  await matchAndRecord(tx, ports, {
    kind: 'ACCOUNT',
    value: input.userId.toLowerCase(),
    userId: input.userId,
    sourceEvent: 'identity.device.signed_in',
    now: input.at,
  });
}

/** M13 §6 "trade.cancelled, high frequency" and the new "proposal velocity": one fact per act, a rule counts them. */
export async function onTradeStateChanged(
  tx: Tx,
  ports: RiskPorts,
  input: {
    action: string;
    from: string;
    actorType: string;
    actorId: string | undefined;
    tradeId: string;
    at: Date;
  },
): Promise<void> {
  if (!input.actorId || input.actorType !== 'USER') return;
  if (input.action === 'CANCEL') {
    await recordSignal(tx, ports, {
      userId: input.actorId,
      signalType: 'TRADE_CANCELLED',
      sourceEvent: 'trades.trade.state_changed',
      detail: { tradeId: input.tradeId, afterFunding: isFundedTradeStatus(input.from) },
      now: input.at,
    });
  } else if (input.action === 'SEND') {
    await recordSignal(tx, ports, {
      userId: input.actorId,
      signalType: 'PROPOSAL_SENT',
      sourceEvent: 'trades.trade.state_changed',
      detail: { tradeId: input.tradeId },
      now: input.at,
    });
  }
}

/** M13 §6 "dispute.resolved at-fault (M3, via M12)": the fault is M12's reading of the outcome, not a second one. */
export async function onDisputeDecided(
  tx: Tx,
  ports: RiskPorts,
  input: {
    disputeId: string;
    outcome: FaultOutcome;
    decisionType: 'ORIGINAL' | 'MEDIATED' | 'APPEAL';
    eventName: string;
    at: Date;
  },
): Promise<void> {
  const [dispute] = await tx
    .select({ buyer: disputeCases.buyerUserId, seller: disputeCases.sellerUserId })
    .from(disputeCases)
    .where(eq(disputeCases.id, input.disputeId));
  if (!dispute) return;
  const atFault = faultFor({
    outcome: input.outcome,
    decisionType: input.decisionType,
    buyerUserId: dispute.buyer,
    sellerUserId: dispute.seller,
  });
  if (!atFault) return;
  await recordSignal(tx, ports, {
    userId: atFault,
    signalType: 'DISPUTE_FAULT',
    sourceEvent: input.eventName,
    detail: { disputeId: input.disputeId, outcome: input.outcome },
    now: input.at,
  });
}

/** A payment that needed a person's eye is the buyer's signal, not the seller's. */
export async function onPaymentReview(
  tx: Tx,
  ports: RiskPorts,
  input: { tradeId: string; reason: string; at: Date },
): Promise<void> {
  const [trade] = await tx
    .select({ buyer: trades.buyerUserId })
    .from(trades)
    .where(eq(trades.id, input.tradeId));
  if (!trade?.buyer) return;
  await recordSignal(tx, ports, {
    userId: trade.buyer,
    signalType: 'PAYMENT_REVIEW',
    sourceEvent: 'ledger.payment.review_required',
    detail: { tradeId: input.tradeId },
    now: input.at,
  });
}
