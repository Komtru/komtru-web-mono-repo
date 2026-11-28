// Fixtures for the TrustOps dispute screens (F-035), shaped by the api-client's schemas.
import type { SettlementRow, StaffDispute } from '@komtru/api-client';
import { ME, id } from './cases';

export const DISPUTE = id(801);
export const TRADE = id(802);
export const BUYER = id(803);
export const SELLER = id(804);
export const OTHER_REVIEWER = id(805);
export const ESCROW = '19500000';

export const REVIEWER = ['dispute.view', 'dispute.decide'];
export const LEAD = ['dispute.view', 'dispute.assign', 'dispute.decide_appeal'];

export const staffDispute = (over: Partial<StaffDispute> = {}): StaffDispute => ({
  id: DISPUTE,
  disputeNumber: 88213,
  code: 'DIS-088213',
  tradeId: TRADE,
  orderId: null,
  status: 'UNDER_REVIEW',
  category: 'ITEM_NOT_AS_DESCRIBED',
  creationPath: 'DIRECT_FILING',
  openedReason: 'Delivered unit is Midnight; listing said Sierra Blue.',
  openedByUserId: BUYER,
  buyerUserId: BUYER,
  sellerUserId: SELLER,
  totalEscrowMinor: ESCROW,
  window: { kind: 'NONE', deadlineAt: null, remaining: null },
  mediationDeadlineAt: '2026-11-21T09:00:00.000Z',
  evidenceDeadlineAt: '2026-11-26T09:00:00.000Z',
  evidenceReopenedAt: null,
  decidedAt: null,
  appealDeadlineAt: null,
  appealFiledAt: null,
  closedAt: null,
  createdAt: '2026-11-19T09:00:00.000Z',
  tradeCode: 'KMT-90428',
  tradeStatus: 'DISPUTED',
  buyer: { userId: BUYER, displayName: 'Amaka O.' },
  seller: { userId: SELLER, displayName: 'TechEdge NG' },
  assignedReviewerId: null,
  assignedAppealLeadId: null,
  decisions: [],
  proposals: [],
  evidence: [
    {
      id: id(811),
      disputeId: DISPUTE,
      submittedByUserId: SELLER,
      fileRefId: id(812),
      note: 'Same batch; happy to reship the right colour.',
      submittedAfterDeadline: false,
      submittedAt: '2026-11-20T09:00:00.000Z',
    },
  ],
  evidenceTruncated: false,
  timeline: [
    {
      id: 1,
      occurredAt: '2026-11-19T09:00:00.000Z',
      fromStatus: null,
      toStatus: 'MEDIATION',
      action: 'OPEN',
      actorType: 'BUYER',
      actorId: BUYER,
      reason: null,
    },
    {
      id: 2,
      occurredAt: '2026-11-21T09:00:00.000Z',
      fromStatus: 'MEDIATION',
      toStatus: 'OPEN_EVIDENCE_COLLECTION',
      action: 'MEDIATION_LAPSED',
      actorType: 'SYSTEM',
      actorId: null,
      reason: null,
    },
  ],
  appeal: null,
  money: { settledJournalId: null, settledAt: null, refund: null },
  ...over,
});

export const decision = (over: Partial<StaffDispute['decisions'][number]> = {}) => ({
  id: '1',
  disputeId: DISPUTE,
  decisionType: 'ORIGINAL' as const,
  decidedByUserId: OTHER_REVIEWER,
  outcome: 'REFUND_BUYER_FULL' as const,
  amountToBuyerMinor: ESCROW,
  amountToSellerMinor: '0',
  appealOutcome: null,
  rationale: 'The photos show a different colour.',
  agreedNote: null,
  decidedAt: '2026-11-27T09:00:00.000Z',
  ...over,
});

export const decided = (over: Partial<StaffDispute> = {}): StaffDispute =>
  staffDispute({
    status: 'DECIDED',
    decidedAt: '2026-11-27T09:00:00.000Z',
    appealDeadlineAt: '2026-12-04T09:00:00.000Z',
    assignedReviewerId: OTHER_REVIEWER,
    tradeStatus: 'RESOLVED_REFUNDED',
    decisions: [decision()],
    money: {
      settledJournalId: id(820),
      settledAt: '2026-11-27T09:00:00.000Z',
      refund: {
        id: id(821),
        status: 'PROCESSING',
        scope: 'FULL',
        amountMinor: '19792500',
        requestedAt: '2026-11-27T09:00:00.000Z',
        completedAt: null,
      },
    },
    ...over,
  });

export const appealed = (over: Partial<StaffDispute> = {}): StaffDispute =>
  decided({
    status: 'APPEALED',
    appealFiledAt: '2026-11-28T09:00:00.000Z',
    appeal: {
      filedByRole: 'SELLER',
      reason: 'The IMEI on the box matches the phone I sent.',
      filedAt: '2026-11-28T09:00:00.000Z',
    },
    ...over,
  });

export const settlementRow = (n: number, over: Partial<SettlementRow> = {}): SettlementRow => {
  const base = decided({ id: id(830 + n), code: `DIS-0${88200 + n}` });
  return {
    ...base,
    decision: base.decisions[0] ?? null,
    ...over,
  };
};

export { ME };
