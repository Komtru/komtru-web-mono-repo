// F-035 end to end against a real Postgres: a reviewer's decision (or an agreed offer) settles the
// trade's escrow and moves the trade out of DISPUTED in the same transaction, through the real
// adapters. What is asserted is the money: every liability the trade had is zero afterwards, the
// seller's payable and the pool hold exactly what was decided, and the refund the provider is asked
// for is the buyer's award (plus the fee, on a full refund, per Q4). Skipped unless KOMTRU_INFRA_TESTS=1.
import { describe, expect, it } from 'vitest';
import { loadConfig } from '../../../src/config/env.js';
import {
  moveTradeToDisputed,
  returnTradeFromDispute,
  settleDecision,
  tradeForDispute,
} from '../../../src/modules/disputes/infrastructure/adapters.js';
import { openDispute } from '../../../src/modules/disputes/services/dispute.service.js';
import {
  proposeMediation,
  respondToMediation,
} from '../../../src/modules/disputes/services/mediation.service.js';
import type { DisputePorts } from '../../../src/modules/disputes/services/ports.js';
import { decideDispute } from '../../../src/modules/disputes/services/review.service.js';
import {
  getDisputeForStaff,
  listSettlements,
  settlementSummary,
} from '../../../src/modules/disputes/services/staff.service.js';
import {
  sweepEvidenceDeadlines,
  sweepMediationDeadlines,
} from '../../../src/modules/disputes/services/sweeps.js';
import {
  accountBalance,
  postJournal,
  refundFailureLines,
  type AccountRef,
} from '../../../src/modules/ledger/index.js';
import { insertRow } from '../trades/support.js';
import { createLogger } from '../../../src/platform/logger.js';
import { infraEnabled, testRedisEnv, testRedisUrl } from '../../support/db-urls.js';
import { useTestDatabase } from '../../support/db.js';
import { seedUser } from '../identity/support.js';
import {
  fundedTradeWithCharge,
  outboxOf,
  REFUND_FEE,
  REFUND_ITEM,
  type FundedTrade,
} from '../ledger/refund-support.js';

const config = loadConfig({
  NODE_ENV: 'test',
  LOG_LEVEL: 'silent',
  POSTGRES_URL: 'postgresql://komtru:komtru@localhost:56432/komtru_v2_dev',
  REDIS_URL: testRedisUrl(),
  ...testRedisEnv(),
});
const logger = createLogger(config);

const ITEM = REFUND_ITEM;
const FEE = REFUND_FEE;

describe.runIf(infraEnabled)('executing a dispute decision (F-035)', () => {
  const t = useTestDatabase();
  const db = () => t.db();
  let clock = new Date('2026-11-19T09:00:00.000Z');

  const ports = (): DisputePorts => ({
    db: db(),
    now: () => clock,
    tradeForDispute,
    moveTradeToDisputed,
    returnTradeFromDispute,
    settleDecision: settleDecision(logger),
    tradeMedia: () => Promise.resolve([]),
    custodyPhotos: () => Promise.resolve([]),
    shipmentTimeline: () => Promise.resolve([]),
    grantEvidenceAccess: () => Promise.resolve(),
    relatedUsers: () => Promise.resolve({ sharedDeviceUserIds: [], sharedPayoutUserIds: [] }),
    mediationWindowHours: () => Promise.resolve(48),
    evidenceWindowDays: () => Promise.resolve(5),
    appealWindowDays: () => Promise.resolve(7),
  });

  const balance = async (ref: AccountRef) => (await accountBalance(db(), ref)).balanceMinor;
  const escrow = (trade: FundedTrade): AccountRef => ({
    type: 'USER_ESCROW_LIABILITY',
    tradeId: trade.tradeId,
  });
  const feeLiability = (trade: FundedTrade): AccountRef => ({
    type: 'BUYER_PROTECTION_FEE_LIABILITY',
    tradeId: trade.tradeId,
  });
  const payable = (trade: FundedTrade): AccountRef => ({ type: 'USER_PAYABLE', ownerUserId: trade.seller });

  const tradeStatus = async (tradeId: string) => {
    const { rows } = await t
      .owner()
      .query<{ status: string }>('SELECT status FROM trade.trades WHERE id = $1', [tradeId]);
    return rows[0]?.status;
  };
  const refundsOf = async (tradeId: string) => {
    const { rows } = await t.owner().query<{
      id: string;
      scope: string;
      amount_minor: string;
      item_amount_minor: string;
      fee_amount_minor: string;
      fee_treatment: string;
      requested_by: string;
      status: string;
    }>('SELECT * FROM ledger.refunds WHERE trade_id = $1', [tradeId]);
    return rows;
  };

  async function underReview(options: { refundableOnFullRefund?: boolean; commission?: bigint } = {}) {
    clock = new Date('2026-11-19T09:00:00.000Z');
    const trade = await fundedTradeWithCharge(t, { status: 'INSPECTION', ...options });
    const dispute = await db().transaction((tx) =>
      openDispute(ports(), tx, {
        tradeId: trade.tradeId,
        openedByUserId: trade.buyer,
        category: 'ITEM_NOT_AS_DESCRIBED',
        reason: 'The colour does not match the listing.',
        creationPath: 'DIRECT_FILING',
        actor: { userId: trade.buyer },
      }),
    );
    clock = new Date('2026-11-22T09:00:00.000Z');
    await sweepMediationDeadlines({ db: db(), ports: ports() });
    clock = new Date('2026-11-28T09:00:00.000Z');
    await sweepEvidenceDeadlines({ db: db(), ports: ports() });
    return { trade, dispute };
  }

  const decide = async (
    disputeId: string,
    reviewer: string,
    outcome: Parameters<typeof decideDispute>[2]['outcome'],
    toBuyerMinor: bigint,
  ) =>
    db().transaction((tx) =>
      decideDispute(ports(), tx, {
        disputeId,
        reviewerId: reviewer,
        outcome,
        amounts: { toBuyerMinor, toSellerMinor: ITEM - toBuyerMinor },
        rationale: 'Decided on the photos both sides supplied.',
        actor: { userId: reviewer },
      }),
    );

  it('a full refund empties both liabilities, refunds item and fee, and resolves the trade refunded', async () => {
    const { trade, dispute } = await underReview();
    const reviewer = (await seedUser(t.app())).userId;
    await decide(dispute.id, reviewer, 'REFUND_BUYER_FULL', ITEM);

    expect(await tradeStatus(trade.tradeId)).toBe('RESOLVED_REFUNDED');
    expect(await balance(escrow(trade))).toBe(0n);
    expect(await balance(feeLiability(trade))).toBe(0n);
    expect(await balance(payable(trade))).toBe(0n);
    const [refund, ...others] = await refundsOf(trade.tradeId);
    expect(others).toHaveLength(0);
    expect(refund).toMatchObject({
      scope: 'FULL',
      item_amount_minor: ITEM.toString(),
      fee_amount_minor: FEE.toString(),
      amount_minor: (ITEM + FEE).toString(),
      fee_treatment: 'REFUND',
      requested_by: 'M3_DISPUTE',
      status: 'REQUESTED',
    });
    expect(await outboxOf(t, 'ledger.payment.escrow_refunded')).toHaveLength(1);
  });

  it('a full refund under a snapshot that keeps the fee refunds the item only', async () => {
    const { trade, dispute } = await underReview({ refundableOnFullRefund: false });
    const reviewer = (await seedUser(t.app())).userId;
    await decide(dispute.id, reviewer, 'REFUND_BUYER_FULL', ITEM);

    expect(await balance(feeLiability(trade))).toBe(0n);
    const [refund] = await refundsOf(trade.tradeId);
    expect(refund).toMatchObject({ amount_minor: ITEM.toString(), fee_treatment: 'RECOGNISE' });
  });

  it('a full release pays the seller and asks for no refund', async () => {
    const { trade, dispute } = await underReview();
    const reviewer = (await seedUser(t.app())).userId;
    await decide(dispute.id, reviewer, 'RELEASE_SELLER_FULL', 0n);

    expect(await tradeStatus(trade.tradeId)).toBe('RESOLVED_RELEASED');
    expect(await balance(escrow(trade))).toBe(0n);
    expect(await balance(feeLiability(trade))).toBe(0n);
    expect(await balance(payable(trade))).toBe(ITEM);
    expect(await refundsOf(trade.tradeId)).toHaveLength(0);
  });

  it('a partial pays each side its share, retains the fee and refunds only the award', async () => {
    const { trade, dispute } = await underReview();
    const reviewer = (await seedUser(t.app())).userId;
    const award = 15_000_000n;
    await decide(dispute.id, reviewer, 'REFUND_BUYER_PARTIAL', award);

    expect(await tradeStatus(trade.tradeId)).toBe('RESOLVED_REFUNDED');
    expect(await balance(escrow(trade))).toBe(0n);
    expect(await balance(feeLiability(trade))).toBe(0n);
    expect(await balance(payable(trade))).toBe(ITEM - award);
    const [refund] = await refundsOf(trade.tradeId);
    expect(refund).toMatchObject({
      scope: 'PARTIAL',
      amount_minor: award.toString(),
      fee_amount_minor: '0',
      fee_treatment: 'RETAIN',
    });
  });

  it('an agreed mediation offer is executed the same way, with no reviewer', async () => {
    clock = new Date('2026-11-19T09:00:00.000Z');
    const trade = await fundedTradeWithCharge(t, { status: 'INSPECTION' });
    const dispute = await db().transaction((tx) =>
      openDispute(ports(), tx, {
        tradeId: trade.tradeId,
        openedByUserId: trade.buyer,
        category: 'ITEM_NOT_AS_DESCRIBED',
        reason: 'Wrong colour.',
        creationPath: 'DIRECT_FILING',
        actor: { userId: trade.buyer },
      }),
    );
    const proposal = await db().transaction((tx) =>
      proposeMediation(ports(), tx, {
        disputeId: dispute.id,
        userId: trade.seller,
        outcome: 'RELEASE_SELLER_PARTIAL',
        amounts: { toBuyerMinor: 5_000_000n, toSellerMinor: ITEM - 5_000_000n },
        note: null,
        actor: { userId: trade.seller },
      }),
    );
    await db().transaction((tx) =>
      respondToMediation(ports(), tx, {
        disputeId: dispute.id,
        proposalId: proposal.id,
        userId: trade.buyer,
        accept: true,
        actor: { userId: trade.buyer },
      }),
    );
    expect(await tradeStatus(trade.tradeId)).toBe('RESOLVED_RELEASED');
    expect(await balance(payable(trade))).toBe(ITEM - 5_000_000n);
  });

  it('settles the escrow once: a second decision on the case is refused', async () => {
    const { trade, dispute } = await underReview();
    const reviewer = (await seedUser(t.app())).userId;
    await decide(dispute.id, reviewer, 'RELEASE_SELLER_FULL', 0n);
    await expect(decide(dispute.id, reviewer, 'REFUND_BUYER_FULL', ITEM)).rejects.toMatchObject({
      status: 409,
    });
    expect(await balance(payable(trade))).toBe(ITEM);
    expect(await refundsOf(trade.tradeId)).toHaveLength(0);
  });

  it('shows staff what the money did: the settlement, the refund and the case in the settlements list', async () => {
    const { trade, dispute } = await underReview();
    const reviewer = (await seedUser(t.app())).userId;
    await decide(dispute.id, reviewer, 'REFUND_BUYER_PARTIAL', 15_000_000n);

    const detail = await getDisputeForStaff(db(), { disputeId: dispute.id });
    expect(detail.status).toBe('DECIDED');
    expect(detail.assignedReviewerId).toBe(reviewer);
    expect(detail.tradeStatus).toBe('RESOLVED_REFUNDED');
    expect(detail.money.settledJournalId).not.toBeNull();
    expect(detail.money.refund).toMatchObject({
      scope: 'PARTIAL',
      amountMinor: '15000000',
      status: 'REQUESTED',
    });

    const page = await listSettlements(db(), { limit: 20 });
    expect(page.items.map((row) => row.id)).toContain(dispute.id);
    const row = page.items.find((item) => item.id === dispute.id);
    expect(row?.decision?.outcome).toBe('REFUND_BUYER_PARTIAL');
    expect(row?.tradeCode).toBe(detail.tradeCode);

    const summary = await settlementSummary(db());
    expect(summary.inProgress).toBeGreaterThanOrEqual(1);
    expect(trade.tradeId).toBe(detail.tradeId);
  });

  it('a partial with a frozen commission takes it, whole, from the seller’s share', async () => {
    const commission = 900_000n;
    const { trade, dispute } = await underReview({ commission });
    const reviewer = (await seedUser(t.app())).userId;
    const award = 15_000_000n;
    await decide(dispute.id, reviewer, 'REFUND_BUYER_PARTIAL', award);

    expect(await balance(payable(trade))).toBe(ITEM - award - commission);
    expect(await balance({ type: 'PLATFORM_FEE_REVENUE' })).toBe(commission);
    const [refund] = await refundsOf(trade.tradeId);
    expect(refund).toMatchObject({ amount_minor: award.toString() });
  });

  it('refuses a seller share smaller than the frozen commission, and records nothing', async () => {
    const { trade, dispute } = await underReview({ commission: 900_000n });
    const reviewer = (await seedUser(t.app())).userId;
    await expect(decide(dispute.id, reviewer, 'REFUND_BUYER_PARTIAL', ITEM - 500_000n)).rejects.toMatchObject(
      {
        status: 409,
      },
    );
    expect(await tradeStatus(trade.tradeId)).toBe('DISPUTED');
    expect(await balance(escrow(trade))).toBe(ITEM);
  });

  it('refuses while the trade is held, and decides once the hold is lifted', async () => {
    const { trade, dispute } = await underReview();
    const holdId = await insertRow(t.app(), 'trade.trade_holds', {
      trade_id: trade.tradeId,
      source: 'RISK',
      reason: 'under review',
      placed_by_actor_type: 'SYSTEM',
    });
    const reviewer = (await seedUser(t.app())).userId;
    await expect(decide(dispute.id, reviewer, 'REFUND_BUYER_FULL', ITEM)).rejects.toMatchObject({
      status: 409,
    });
    expect(await tradeStatus(trade.tradeId)).toBe('DISPUTED');
    expect(await balance(escrow(trade))).toBe(ITEM);
    expect(await refundsOf(trade.tradeId)).toHaveLength(0);

    await t.owner().query('UPDATE trade.trade_holds SET released_at = now() WHERE id = $1', [holdId]);
    await decide(dispute.id, reviewer, 'REFUND_BUYER_FULL', ITEM);
    expect(await tradeStatus(trade.tradeId)).toBe('RESOLVED_REFUNDED');
  });

  it('a failed dispute refund puts what the buyer is owed back on the trade’s liabilities', async () => {
    const { trade, dispute } = await underReview();
    const reviewer = (await seedUser(t.app())).userId;
    await decide(dispute.id, reviewer, 'REFUND_BUYER_FULL', ITEM);
    const [refund] = await refundsOf(trade.tradeId);
    // The failure journal the dispatch posts (refundDispatch.service.ts), from the row as written.
    await db().transaction((tx) =>
      postJournal(tx, {
        idempotencyKey: `refund:${refund!.id}:failed`,
        description: 'refund failed',
        tradeId: trade.tradeId,
        lines: refundFailureLines(trade.tradeId, {
          itemAmountMinor: BigInt(refund!.item_amount_minor),
          feeAmountMinor: BigInt(refund!.fee_amount_minor),
        }),
      }),
    );
    expect(await balance(escrow(trade))).toBe(ITEM);
    expect(await balance(feeLiability(trade))).toBe(FEE);
  });
});
