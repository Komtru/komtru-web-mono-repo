// Watchlists and blocklists (OP-45): devices, numbers, accounts and hubs that deserve a closer look or a stop.
//
// Every entry has a reason and an end date, so nothing stays on a list by accident, and a BLOCK needs a second
// person. A hit is a fact (a signal and a counted match); what a BLOCK hit does is D1's one exception to "never
// automated": the account is frozen pending review, for as long as the entry itself stands, and never deleted.
import { and, count, desc, eq, gt, inArray, isNull, lte, sql } from 'drizzle-orm';
import type { Db } from '../../../db/index.js';
import type { Tx } from '../../../platform/events/publish.js';
import { users } from '../../identity/index.js';
import { WATCHLIST_BLOCK, WATCHLIST_REVIEW } from '../domain/cases.js';
import {
  entryExpiry,
  entryNeedsApproval,
  isMatchable,
  maskValue,
  normaliseValue,
  WATCHLIST_KINDS,
  type WatchlistEffect,
  type WatchlistKind,
  type WatchlistStatus,
} from '../domain/watchlist.js';
import {
  watchlistEntries,
  watchlistHits,
  type WatchlistEntryRow,
} from '../infrastructure/postgres/schema/watchlist.js';
import { accountRestrictions } from '../infrastructure/postgres/schema/restrictions.js';
import { RISK_AUDIT, auditRisk } from './audit.js';
import { conflict, forbidden, invalid, notFound } from './errors.js';
import type { RiskPorts, StaffActor } from './ports.js';
import { applyRuleRestriction, liftInTransaction, lockUser } from './restrictions.service.js';
import { openOrJoinReview, publishRuleTriggered } from './reviewCases.js';
import { recordSignal } from './signals.service.js';

type Reader = Pick<Db, 'select'>;

export interface WatchlistItem {
  id: string;
  kind: WatchlistKind;
  display: string;
  effect: WatchlistEffect;
  reason: string;
  status: WatchlistStatus;
  expiresAt: string;
  createdBy: string;
  createdAt: string;
  /** Matches in the last 30 days; null for a kind no event can match yet (a phone number, a hub). */
  hits30d: number | null;
  /** A block waiting on a second person, and the viewer is not the one who added it. */
  canDecide: boolean;
}

const DAY_MS = 86_400_000;

const kindOf = (row: WatchlistEntryRow): WatchlistKind => row.kind as WatchlistKind;

export async function listWatchlist(
  db: Reader,
  input: { kind: WatchlistKind; page: number; limit: number; viewerUserId: string; now?: Date },
) {
  const now = input.now ?? new Date();
  // An entry past its end is gone from the list, which is what "expires" means to the person reading it.
  const live = and(
    eq(watchlistEntries.kind, input.kind),
    sql`(${watchlistEntries.status} = 'PENDING_APPROVAL' OR (${watchlistEntries.status} = 'ACTIVE' AND ${watchlistEntries.expiresAt} > ${now.toISOString()}::timestamptz))`,
  );
  const [totalRow] = await db.select({ n: count() }).from(watchlistEntries).where(live);
  const rows = await db
    .select()
    .from(watchlistEntries)
    .where(live)
    .orderBy(desc(watchlistEntries.createdAt))
    .limit(input.limit)
    .offset((input.page - 1) * input.limit);
  const since = new Date(now.getTime() - 30 * DAY_MS);
  const hits = rows.length
    ? await db
        .select({ entryId: watchlistHits.entryId, n: count() })
        .from(watchlistHits)
        .where(
          and(
            inArray(
              watchlistHits.entryId,
              rows.map((r) => r.id),
            ),
            gt(watchlistHits.occurredAt, since),
          ),
        )
        .groupBy(watchlistHits.entryId)
    : [];
  const items: WatchlistItem[] = rows.map((row) => ({
    id: row.id,
    kind: kindOf(row),
    display: row.display,
    effect: row.effect as WatchlistEffect,
    reason: row.reason,
    status: row.status as WatchlistStatus,
    expiresAt: row.expiresAt.toISOString(),
    createdBy: row.createdBy,
    createdAt: row.createdAt.toISOString(),
    hits30d: isMatchable(kindOf(row)) ? (hits.find((h) => h.entryId === row.id)?.n ?? 0) : null,
    canDecide: row.status === 'PENDING_APPROVAL' && row.createdBy !== input.viewerUserId,
  }));
  return { items, page: input.page, limit: input.limit, total: totalRow?.n ?? 0 };
}

export async function watchlistCounts(
  db: Reader,
  now: Date = new Date(),
): Promise<Record<WatchlistKind, number>> {
  const rows = await db
    .select({ kind: watchlistEntries.kind, n: count() })
    .from(watchlistEntries)
    .where(
      sql`(${watchlistEntries.status} = 'PENDING_APPROVAL' OR (${watchlistEntries.status} = 'ACTIVE' AND ${watchlistEntries.expiresAt} > ${now.toISOString()}::timestamptz))`,
    )
    .groupBy(watchlistEntries.kind);
  return Object.fromEntries(
    WATCHLIST_KINDS.map((kind) => [kind, rows.find((row) => row.kind === kind)?.n ?? 0]),
  ) as Record<WatchlistKind, number>;
}

// --- writes -------------------------------------------------------------------------------------

export interface AddEntryInput {
  actor: StaffActor;
  kind: WatchlistKind;
  value: string;
  effect: WatchlistEffect;
  reason: string;
  expiresInDays: number;
}

export async function addEntry(
  deps: { db: Db; ports: RiskPorts; now?: () => Date },
  input: AddEntryInput,
): Promise<WatchlistEntryRow> {
  const now = deps.now?.() ?? new Date();
  const normalised = normaliseValue(input.kind, input.value);
  if (!normalised) throw invalid('value', `That is not a valid ${input.kind.toLowerCase()} value`);
  const expiresAt = entryExpiry(input.expiresInDays, now);
  if (!expiresAt) throw invalid('expiresInDays', 'Choose an end date between 1 day and a year away');
  let stored = normalised;
  if (input.kind === 'PHONE') {
    if (!deps.ports.hashPhone) throw invalid('value', 'Phone numbers cannot be listed in this environment');
    stored = deps.ports.hashPhone(normalised);
  }
  if (input.kind === 'ACCOUNT') {
    const [exists] = await deps.db.select({ id: users.id }).from(users).where(eq(users.id, normalised));
    if (!exists) throw invalid('value', 'No account has that id');
    if (normalised === input.actor.userId) throw forbidden('You cannot list your own account');
  }
  const pending = entryNeedsApproval(input.effect);
  return deps.db.transaction(async (tx) => {
    // An entry past its end is already gone from the list; move it out of the unique index so the value can be
    // listed again.
    await tx
      .update(watchlistEntries)
      .set({ status: 'REMOVED', removedAt: now, removalReason: 'Ended' })
      .where(
        and(
          eq(watchlistEntries.kind, input.kind),
          eq(watchlistEntries.value, stored),
          eq(watchlistEntries.status, 'ACTIVE'),
          lte(watchlistEntries.expiresAt, now),
        ),
      );
    const [inserted] = await tx
      .insert(watchlistEntries)
      .values({
        kind: input.kind,
        value: stored,
        display: maskValue(input.kind, normalised),
        effect: input.effect,
        reason: input.reason,
        status: pending ? 'PENDING_APPROVAL' : 'ACTIVE',
        expiresAt,
        createdBy: input.actor.userId,
      })
      .onConflictDoNothing()
      .returning();
    if (!inserted)
      throw conflict(
        'That value is already on a list',
        'Remove the existing entry first, or wait for it to end.',
      );
    await auditRisk(tx, input.actor, RISK_AUDIT.WATCHLIST_ADDED, {
      reason: input.reason,
      metadata: {
        entryId: inserted.id,
        kind: input.kind,
        effect: input.effect,
        expiresAt: expiresAt.toISOString(),
      },
    });
    return inserted;
  });
}

async function lockEntry(tx: Tx, id: string): Promise<WatchlistEntryRow> {
  const [row] = await tx.select().from(watchlistEntries).where(eq(watchlistEntries.id, id)).for('update');
  if (!row) throw notFound('entry');
  return row;
}

export async function approveEntry(
  deps: { db: Db; now?: () => Date },
  input: { actor: StaffActor; id: string; reason: string },
): Promise<WatchlistEntryRow> {
  const now = deps.now?.() ?? new Date();
  return deps.db.transaction(async (tx) => {
    const row = await lockEntry(tx, input.id);
    if (row.status !== 'PENDING_APPROVAL') throw conflict('This entry is not waiting for approval');
    if (row.createdBy === input.actor.userId) {
      throw forbidden('A second person has to approve this', 'The person who added it cannot approve it.');
    }
    if (row.expiresAt <= now)
      throw conflict('This entry has already ended', 'Add it again with a new end date.');
    const [updated] = await tx
      .update(watchlistEntries)
      .set({ status: 'ACTIVE', approvedBy: input.actor.userId, approvedAt: now })
      .where(eq(watchlistEntries.id, row.id))
      .returning();
    await auditRisk(tx, input.actor, RISK_AUDIT.WATCHLIST_APPROVED, {
      reason: input.reason,
      metadata: { entryId: row.id, kind: row.kind },
    });
    return updated ?? row;
  });
}

export async function rejectEntry(
  deps: { db: Db; now?: () => Date },
  input: { actor: StaffActor; id: string; reason: string },
): Promise<WatchlistEntryRow> {
  const now = deps.now?.() ?? new Date();
  return deps.db.transaction(async (tx) => {
    const row = await lockEntry(tx, input.id);
    if (row.status !== 'PENDING_APPROVAL') throw conflict('This entry is not waiting for approval');
    if (row.createdBy === input.actor.userId) {
      throw forbidden('A second person has to decide this', 'The person who added it cannot decide it.');
    }
    if (row.kind === 'ACCOUNT' && row.value === input.actor.userId) {
      throw forbidden('You cannot change an entry that names your own account');
    }
    const [updated] = await tx
      .update(watchlistEntries)
      .set({ status: 'REJECTED', removedBy: input.actor.userId, removedAt: now, removalReason: input.reason })
      .where(eq(watchlistEntries.id, row.id))
      .returning();
    await auditRisk(tx, input.actor, RISK_AUDIT.WATCHLIST_REJECTED, {
      reason: input.reason,
      metadata: { entryId: row.id, kind: row.kind },
    });
    return updated ?? row;
  });
}

/** Lifts the freezes a block entry caused, so taking it off the list takes the account off the freeze. */
async function liftEntryFreezes(
  tx: Tx,
  ports: RiskPorts,
  entry: WatchlistEntryRow,
  input: { liftedBy: string; reason: string; now: Date },
): Promise<void> {
  const rows = await tx
    .select({ id: accountRestrictions.id, userId: accountRestrictions.userId })
    .from(accountRestrictions)
    .where(
      and(
        eq(accountRestrictions.sourceType, 'RULE'),
        eq(accountRestrictions.sourceId, `${WATCHLIST_BLOCK}:${entry.id}`),
        eq(accountRestrictions.status, 'ACTIVE'),
        isNull(accountRestrictions.liftedAt),
      ),
    );
  for (const row of rows) {
    await lockUser(tx, row.userId);
    await liftInTransaction(tx, ports, {
      id: row.id,
      liftedBy: input.liftedBy,
      reason: `Entry ${entry.display} removed: ${input.reason}`,
      now: input.now,
    });
  }
}

export async function removeEntry(
  deps: { db: Db; ports: RiskPorts; now?: () => Date },
  input: { actor: StaffActor; id: string; reason: string },
): Promise<WatchlistEntryRow> {
  const now = deps.now?.() ?? new Date();
  return deps.db.transaction(async (tx) => {
    const row = await lockEntry(tx, input.id);
    if (row.status !== 'ACTIVE' && row.status !== 'PENDING_APPROVAL') {
      throw conflict('This entry is already off the list');
    }
    if (row.kind === 'ACCOUNT' && row.value === input.actor.userId) {
      throw forbidden('You cannot change an entry that names your own account');
    }
    const [updated] = await tx
      .update(watchlistEntries)
      .set({ status: 'REMOVED', removedBy: input.actor.userId, removedAt: now, removalReason: input.reason })
      .where(eq(watchlistEntries.id, row.id))
      .returning();
    await liftEntryFreezes(tx, deps.ports, row, { liftedBy: input.actor.userId, reason: input.reason, now });
    await auditRisk(tx, input.actor, RISK_AUDIT.WATCHLIST_REMOVED, {
      reason: input.reason,
      metadata: { entryId: row.id, kind: row.kind },
    });
    return updated ?? row;
  });
}

// --- matching (the event subscribers) -----------------------------------------------------------

/**
 * An event carried a device fingerprint or an account: if a live entry names it, count the hit, record the fact,
 * and, for a BLOCK, freeze the account for the entry's own remaining life and put a human on it (D1).
 */
export async function matchAndRecord(
  tx: Tx,
  ports: RiskPorts,
  input: { kind: WatchlistKind; value: string; userId: string; sourceEvent: string; now?: Date },
): Promise<number> {
  const now = input.now ?? new Date();
  const entries = await tx
    .select()
    .from(watchlistEntries)
    .where(
      and(
        eq(watchlistEntries.kind, input.kind),
        eq(watchlistEntries.value, input.value),
        eq(watchlistEntries.status, 'ACTIVE'),
        gt(watchlistEntries.expiresAt, now),
      ),
    );
  for (const entry of entries) {
    await tx.insert(watchlistHits).values({
      entryId: entry.id,
      userId: input.userId,
      sourceEvent: input.sourceEvent,
      occurredAt: now,
    });
    await recordSignal(tx, ports, {
      userId: input.userId,
      signalType: 'WATCHLIST_HIT',
      sourceEvent: input.sourceEvent,
      detail: { entryId: entry.id, kind: entry.kind, effect: entry.effect },
      now,
    });
    if (entry.effect !== 'BLOCK') {
      // REVIEW: "a match goes to the fraud queue". No restriction, just a human on it.
      const { review, created } = await openOrJoinReview(tx, {
        userId: input.userId,
        category: 'IDENTITY',
        reason: `Matched a watchlist entry (${entry.display})`,
        triggeredBy: WATCHLIST_REVIEW,
      });
      if (created) {
        await publishRuleTriggered(tx, {
          userId: input.userId,
          ruleCode: WATCHLIST_REVIEW,
          reviewCaseId: review.id,
        });
      }
      continue;
    }
    await lockUser(tx, input.userId);
    const { created } = await applyRuleRestriction(tx, ports, {
      userId: input.userId,
      type: 'FULL_FREEZE',
      sourceId: `${WATCHLIST_BLOCK}:${entry.id}`,
      reason: `Matched a blocklist entry (${entry.display}): ${entry.reason}`,
      expiresAt: entry.expiresAt,
      reviewCaseId: null,
      now,
    });
    if (!created) continue;
    const { review } = await openOrJoinReview(tx, {
      userId: input.userId,
      category: 'IDENTITY',
      reason: `Matched a blocklist entry (${entry.display})`,
      triggeredBy: WATCHLIST_BLOCK,
      priority: 'HIGH',
    });
    await publishRuleTriggered(tx, {
      userId: input.userId,
      ruleCode: WATCHLIST_BLOCK,
      reviewCaseId: review.id,
    });
  }
  return entries.length;
}

// --- OP-44: screening hits ----------------------------------------------------------------------

export interface ScreeningHit {
  id: number;
  /** `SCR-000071`. */
  code: string;
  at: string;
  kind: WatchlistKind;
  entry: string;
  effect: WatchlistEffect;
  reason: string;
  /** The person, masked: a reference and the last characters, never a name or a contact. */
  subject: string;
  outcome: string;
}

const maskRef = (publicId: string): string => `${publicId.slice(0, 6)}••••${publicId.slice(-3)}`;

export async function listScreeningHits(db: Reader, input: { page: number; limit: number }) {
  const [totalRow] = await db.select({ n: count() }).from(watchlistHits);
  const rows = await db
    .select({
      hit: watchlistHits,
      kind: watchlistEntries.kind,
      display: watchlistEntries.display,
      effect: watchlistEntries.effect,
      reason: watchlistEntries.reason,
      publicId: users.publicId,
    })
    .from(watchlistHits)
    .innerJoin(watchlistEntries, eq(watchlistEntries.id, watchlistHits.entryId))
    .leftJoin(users, eq(users.id, watchlistHits.userId))
    .orderBy(desc(watchlistHits.occurredAt))
    .limit(input.limit)
    .offset((input.page - 1) * input.limit);
  const items: ScreeningHit[] = rows.map((row) => ({
    id: row.hit.id,
    code: `SCR-${String(row.hit.id).padStart(6, '0')}`,
    at: row.hit.occurredAt.toISOString(),
    kind: row.kind as WatchlistKind,
    entry: row.display,
    effect: row.effect as WatchlistEffect,
    reason: row.reason,
    subject: row.publicId ? maskRef(row.publicId) : 'Unknown',
    outcome:
      row.effect === 'BLOCK'
        ? 'Account frozen until the entry ends, and sent to a fraud review'
        : 'Recorded as a signal for the fraud queue',
  }));
  return { items, page: input.page, limit: input.limit, total: totalRow?.n ?? 0 };
}
