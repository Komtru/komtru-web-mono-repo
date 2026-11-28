// What happened to the money a dispute decided (F-035), for the TrustOps screens OP-20 and OP-21.
// Read-only: the settlement journal under `trade:<id>:release` and the refund a decision queued.
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import type { Kobo } from '@komtru/shared-types';
import type { Db } from '../../../db/index.js';
import { DISPUTE_REFUND_REASON } from '../domain/disputeSettlement.js';
import { releaseIdempotencyKey } from '../domain/release.js';
import { ledgerJournalEntries } from '../infrastructure/postgres/schema/journal.js';
import { refunds, type RefundStatus } from '../infrastructure/postgres/schema/refunds.js';

type Reader = Pick<Db, 'select'>;

export interface DisputeMoney {
  /** The settlement posting, or null when the escrow has not been settled. */
  settledJournalId: string | null;
  settledAt: Date | null;
  /** The refund the decision queued, or null when the buyer was owed nothing. */
  refund: {
    id: string;
    status: RefundStatus;
    scope: 'FULL' | 'PARTIAL';
    amountMinor: Kobo;
    requestedAt: Date;
    completedAt: Date | null;
  } | null;
}

/** The money state for each trade, keyed by trade id. Bounded by the caller's page of trades. */
export async function disputeMoneyForTrades(
  db: Reader,
  tradeIds: readonly string[],
): Promise<Map<string, DisputeMoney>> {
  const result = new Map<string, DisputeMoney>();
  if (tradeIds.length === 0) return result;
  for (const id of tradeIds) result.set(id, { settledJournalId: null, settledAt: null, refund: null });

  const keys = tradeIds.map((id) => releaseIdempotencyKey(id));
  const journals = await db
    .select({
      id: ledgerJournalEntries.id,
      tradeId: ledgerJournalEntries.tradeId,
      postedAt: ledgerJournalEntries.postedAt,
    })
    .from(ledgerJournalEntries)
    .where(inArray(ledgerJournalEntries.idempotencyKey, keys));
  for (const row of journals) {
    const entry = row.tradeId ? result.get(row.tradeId) : undefined;
    if (entry) {
      entry.settledJournalId = row.id;
      entry.settledAt = row.postedAt;
    }
  }

  const rows = await db
    .select()
    .from(refunds)
    .where(and(inArray(refunds.tradeId, [...tradeIds]), eq(refunds.reason, DISPUTE_REFUND_REASON)))
    .orderBy(desc(refunds.requestedAt));
  for (const row of rows) {
    const entry = result.get(row.tradeId);
    // Newest first: the first one seen is the live one.
    if (entry && entry.refund === null) {
      entry.refund = {
        id: row.id,
        status: row.status,
        scope: row.scope,
        amountMinor: row.amountMinor,
        requestedAt: row.requestedAt,
        completedAt: row.completedAt,
      };
    }
  }
  return result;
}

/** OP-21's "Needs you": dispute refunds the provider failed or a person must look at. */
export async function countDisputeRefundsNeedingReview(db: Reader): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(refunds)
    .where(
      and(eq(refunds.reason, DISPUTE_REFUND_REASON), inArray(refunds.status, ['FAILED', 'NEEDS_REVIEW'])),
    );
  return row?.n ?? 0;
}
