// F-035: what the TrustOps console reads about a dispute (OP-20, OP-21, OP-22). Staff are not parties,
// so the party-scoped reads in read.service.ts would refuse them; these are gated by `dispute.view` at
// the route instead. Reads only: every function takes `Pick<Db, 'select'>`.
//
// The money state comes from the ledger's barrel, not from this module's tables: whether the escrow
// was settled and where the buyer's refund is are the ledger's facts, and a screen that showed this
// module's belief about them would be showing an instruction, not an outcome.
import { and, asc, desc, eq, gte, inArray, isNotNull, lt, or, sql } from 'drizzle-orm';
import type { Paginated } from '@komtru/shared-types';
import { userProfiles } from '../../identity/index.js';
import {
  countDisputeRefundsNeedingReview,
  disputeMoneyForTrades,
  type DisputeMoney,
} from '../../ledger/index.js';
import { trades } from '../../trades/index.js';
import { cursorPage, type CursorKey } from '../../../platform/http/paginate.js';
import { disputeNotFound, wrongCursor } from '../domain/errors.js';
import type { DisputeStatus } from '../domain/types.js';
import { disputeDecisionLog } from '../infrastructure/postgres/schema/decisions.js';
import { disputeCases } from '../infrastructure/postgres/schema/disputes.js';
import { disputeEvidence } from '../infrastructure/postgres/schema/evidence.js';
import { disputeMediationProposals } from '../infrastructure/postgres/schema/mediation.js';
import { disputeStatusChanges } from '../infrastructure/postgres/schema/statusChanges.js';
import type { ReadDb } from './read.service.js';
import {
  toDecisionView,
  toDisputeView,
  toEvidenceView,
  toProposalView,
  toTimelineView,
  type DecisionView,
  type DisputeRow,
  type DisputeView,
  type EvidenceView,
  type ProposalView,
  type TimelineView,
} from './views.js';

/** At most this much evidence on one case page; a case with more says so rather than paging silently. */
export const STAFF_EVIDENCE_LIMIT = 100;

export interface StaffParty {
  userId: string;
  displayName: string | null;
}

export interface MoneyView {
  settledJournalId: string | null;
  settledAt: Date | null;
  refund: {
    id: string;
    status: string;
    scope: 'FULL' | 'PARTIAL';
    amountMinor: string;
    requestedAt: Date;
    completedAt: Date | null;
  } | null;
}

const toMoneyView = (money: DisputeMoney | undefined): MoneyView => ({
  settledJournalId: money?.settledJournalId ?? null,
  settledAt: money?.settledAt ?? null,
  refund: money?.refund ? { ...money.refund, amountMinor: money.refund.amountMinor.toString() } : null,
});

export interface StaffDisputeDetail extends DisputeView {
  tradeCode: string | null;
  tradeStatus: string | null;
  buyer: StaffParty;
  seller: StaffParty;
  assignedReviewerId: string | null;
  assignedAppealLeadId: string | null;
  decisions: DecisionView[];
  proposals: ProposalView[];
  evidence: EvidenceView[];
  /** True when the case holds more evidence than `STAFF_EVIDENCE_LIMIT`. */
  evidenceTruncated: boolean;
  timeline: TimelineView[];
  /** The appeal as filed: who, when and what they said. Null until one is filed. */
  appeal: { filedByRole: 'BUYER' | 'SELLER'; reason: string | null; filedAt: Date } | null;
  money: MoneyView;
}

async function partyNames(db: ReadDb, ids: readonly string[]): Promise<Map<string, string | null>> {
  const rows = await db
    .select({
      userId: userProfiles.userId,
      displayName: userProfiles.displayName,
      firstName: userProfiles.firstName,
      lastName: userProfiles.lastName,
    })
    .from(userProfiles)
    .where(inArray(userProfiles.userId, [...ids]));
  const names = new Map<string, string | null>();
  for (const row of rows) {
    const formal = [row.firstName, row.lastName ? `${row.lastName.slice(0, 1)}.` : null]
      .filter(Boolean)
      .join(' ');
    names.set(row.userId, row.displayName ?? (formal || null));
  }
  return names;
}

/** One case as a reviewer or lead sees it. */
export async function getDisputeForStaff(
  db: ReadDb,
  input: { disputeId: string; now?: Date },
): Promise<StaffDisputeDetail> {
  const [row] = await db.select().from(disputeCases).where(eq(disputeCases.id, input.disputeId));
  if (!row) throw disputeNotFound();

  const [decisions, proposals, evidence, timeline, trade, names, money] = await Promise.all([
    db
      .select()
      .from(disputeDecisionLog)
      .where(eq(disputeDecisionLog.disputeId, row.id))
      .orderBy(asc(disputeDecisionLog.id)),
    db
      .select()
      .from(disputeMediationProposals)
      .where(eq(disputeMediationProposals.disputeId, row.id))
      .orderBy(asc(disputeMediationProposals.createdAt), asc(disputeMediationProposals.id)),
    db
      .select()
      .from(disputeEvidence)
      .where(eq(disputeEvidence.disputeId, row.id))
      .orderBy(asc(disputeEvidence.submittedAt), asc(disputeEvidence.id))
      .limit(STAFF_EVIDENCE_LIMIT + 1),
    db
      .select()
      .from(disputeStatusChanges)
      .where(eq(disputeStatusChanges.disputeId, row.id))
      .orderBy(asc(disputeStatusChanges.id))
      .limit(200),
    db
      .select({ code: trades.tradeCode, status: trades.status })
      .from(trades)
      .where(eq(trades.id, row.tradeId)),
    partyNames(db, [row.buyerUserId, row.sellerUserId]),
    disputeMoneyForTrades(db, [row.tradeId]),
  ]);

  const appealed = timeline.find((change) => change.action === 'APPEAL');
  return {
    ...toDisputeView(row, input.now ?? new Date()),
    tradeCode: trade[0]?.code ?? null,
    tradeStatus: trade[0]?.status ?? null,
    buyer: { userId: row.buyerUserId, displayName: names.get(row.buyerUserId) ?? null },
    seller: { userId: row.sellerUserId, displayName: names.get(row.sellerUserId) ?? null },
    assignedReviewerId: row.assignedReviewerId,
    assignedAppealLeadId: row.assignedAppealLeadId,
    decisions: decisions.map(toDecisionView),
    proposals: proposals.map(toProposalView),
    evidence: evidence.slice(0, STAFF_EVIDENCE_LIMIT).map(toEvidenceView),
    evidenceTruncated: evidence.length > STAFF_EVIDENCE_LIMIT,
    timeline: timeline.map(toTimelineView),
    appeal:
      appealed && row.appealFiledAt
        ? {
            filedByRole: appealed.actorId === row.sellerUserId ? 'SELLER' : 'BUYER',
            reason: appealed.reason,
            filedAt: row.appealFiledAt,
          }
        : null,
    money: toMoneyView(money.get(row.tradeId)),
  };
}

/** The statuses a case is in once it has a decision: what OP-21 follows through. */
export const DECIDED_STATUSES: readonly DisputeStatus[] = [
  'DECIDED',
  'APPEALED',
  'APPEAL_UNDER_REVIEW',
  'CLOSED',
];

export interface SettlementRow extends DisputeView {
  tradeCode: string | null;
  /** The decision in force: the newest row on the log. */
  decision: DecisionView | null;
  money: MoneyView;
}

const readDecidedCursor = (cursor: CursorKey | undefined): { t: string; id: string } | undefined => {
  if (cursor === undefined) return undefined;
  const { t, id, l } = cursor;
  const valid =
    Object.keys(cursor).sort().join(',') === 'id,l,t' &&
    typeof t === 'string' &&
    !Number.isNaN(Date.parse(t)) &&
    typeof id === 'string' &&
    l === 'settlements';
  if (!valid) throw wrongCursor();
  return { t, id };
};

/**
 * OP-21: every decided case, most recently decided first, with what its money did. A withdrawn case
 * is CLOSED without a decision, so `decided_at IS NOT NULL` keeps it out.
 */
export async function listSettlements(
  db: ReadDb,
  input: { limit: number; cursor?: CursorKey | undefined; now?: Date },
): Promise<Paginated<SettlementRow>> {
  const after = readDecidedCursor(input.cursor);
  const now = input.now ?? new Date();
  const rows = await db
    .select()
    .from(disputeCases)
    .where(
      and(
        inArray(disputeCases.status, [...DECIDED_STATUSES]),
        isNotNull(disputeCases.decidedAt),
        after
          ? or(
              lt(disputeCases.decidedAt, new Date(after.t)),
              and(eq(disputeCases.decidedAt, new Date(after.t)), lt(sql`${disputeCases.id}::text`, after.id)),
            )
          : undefined,
      ),
    )
    .orderBy(desc(disputeCases.decidedAt), desc(disputeCases.id))
    .limit(input.limit + 1);

  const page = rows.slice(0, input.limit);
  const ids = page.map((row) => row.id);
  const tradeIds = page.map((row) => row.tradeId);
  const [decisions, tradeRows, money] = await Promise.all([
    ids.length
      ? db
          .select()
          .from(disputeDecisionLog)
          .where(inArray(disputeDecisionLog.disputeId, ids))
          .orderBy(asc(disputeDecisionLog.id))
      : Promise.resolve([]),
    tradeIds.length
      ? db.select({ id: trades.id, code: trades.tradeCode }).from(trades).where(inArray(trades.id, tradeIds))
      : Promise.resolve([]),
    disputeMoneyForTrades(db, tradeIds),
  ]);
  const latest = new Map<string, (typeof decisions)[number]>();
  for (const decision of decisions) latest.set(decision.disputeId, decision);
  const codes = new Map(tradeRows.map((trade) => [trade.id, trade.code]));

  const withMoney = (row: DisputeRow): SettlementRow => {
    const decision = latest.get(row.id);
    return {
      ...toDisputeView(row, now),
      tradeCode: codes.get(row.tradeId) ?? null,
      decision: decision ? toDecisionView(decision) : null,
      money: toMoneyView(money.get(row.tradeId)),
    };
  };

  return cursorPage(rows.map(withMoney), input.limit, (row) => ({
    t: (row.decidedAt ?? row.createdAt).toISOString(),
    id: row.id,
    l: 'settlements',
  }));
}

export interface SettlementSummary {
  /** Decided, and the appeal window or the appeal itself still open. */
  inProgress: number;
  /** A dispute refund the provider failed, or one waiting for a person. */
  needsYou: number;
  /** Outcomes the parties agreed in mediation since the start of this calendar month (UTC). */
  agreedThisMonth: number;
}

export async function settlementSummary(db: ReadDb, input: { now?: Date } = {}): Promise<SettlementSummary> {
  const now = input.now ?? new Date();
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const [open, agreed, needsYou] = await Promise.all([
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(disputeCases)
      .where(inArray(disputeCases.status, ['DECIDED', 'APPEALED', 'APPEAL_UNDER_REVIEW'])),
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(disputeDecisionLog)
      .where(
        and(eq(disputeDecisionLog.decisionType, 'MEDIATED'), gte(disputeDecisionLog.decidedAt, monthStart)),
      ),
    countDisputeRefundsNeedingReview(db),
  ]);
  return { inProgress: open[0]?.n ?? 0, agreedThisMonth: agreed[0]?.n ?? 0, needsYou };
}
