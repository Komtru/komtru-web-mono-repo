// F-035: what the operations app reads to draw the TrustOps dispute screens (OP-20, OP-21, OP-22), for
// the `staff` persona. Two cases, in the states the reference draws: DIS-088213 waiting for a decision,
// and DIS-090190 under appeal with the staff persona as its lead. The settlements list carries a case in
// each money state the OP-21 table shows.
import {
  getDisputeSettlementSummary,
  getStaffDispute,
  getStaffMe,
  listDisputeQueue,
  listDisputeSettlements,
  type SettlementRow,
  type StaffDispute,
  type StaffMe,
} from '@komtru/api-client';

import { PERSONAS } from './personas.ts';

const STAFF_ID = PERSONAS.staff.userId;
const uuid = (n: number): string => `0190b0a0-0000-7000-8000-${String(n).padStart(12, '0')}`;

export const DISPUTE_CASE_IDS = { decide: uuid(0xd01), appeal: uuid(0xd02) } as const;

const BUYER = uuid(0xd11);
const SELLER = uuid(0xd12);
const ORIGINAL_REVIEWER = uuid(0xd13);

/** Every permission the three screens look for, and the Work Queue's so the rail is the console's. */
const PERMISSIONS = [
  'cases.view',
  'dispute.view',
  'dispute.decide',
  'dispute.assign',
  'dispute.decide_appeal',
  // F-052: the risk screens share this persona, so they share its rail.
  'risk.view',
  'risk.resolve',
  'compliance.view',
  // F-066: the Logistics tab (T-149). One persona carries every console screen's permission, so a
  // screen's rail is the real permission-filtered rail rather than a special build.
  'logistics.manage',
  // F-054: Team & access (T-150).
  'role.view',
  'role.grant',
  'role.revoke',
  'user.search',
  'user.view',
  'user.view_pii',
  'user.impersonate',
];

export const staffMe = (): StaffMe => ({
  user: { id: STAFF_ID, publicId: 'S-0104', displayName: PERSONAS.staff.displayName, username: null },
  roles: [{ code: 'DISPUTE_LEAD', name: 'Dispute lead' }],
  permissions: PERMISSIONS,
});

const base = (n: number, code: string): StaffDispute => ({
  id: uuid(0xd00 + n),
  disputeNumber: Number(code.slice(4)),
  code,
  tradeId: uuid(0xe00 + n),
  orderId: null,
  status: 'UNDER_REVIEW',
  category: 'ITEM_NOT_AS_DESCRIBED',
  creationPath: 'DIRECT_FILING',
  openedReason: 'Delivered unit is Midnight; listing said Sierra Blue.',
  openedByUserId: BUYER,
  buyerUserId: BUYER,
  sellerUserId: SELLER,
  totalEscrowMinor: '19500000',
  window: { kind: 'NONE', deadlineAt: null, remaining: null },
  mediationDeadlineAt: '2026-11-05T09:00:00.000Z',
  evidenceDeadlineAt: '2026-11-10T09:00:00.000Z',
  evidenceReopenedAt: null,
  decidedAt: null,
  appealDeadlineAt: null,
  appealFiledAt: null,
  closedAt: null,
  createdAt: '2026-11-03T09:00:00.000Z',
  tradeCode: `KMT-${90400 + n}`,
  tradeStatus: 'DISPUTED',
  buyer: { userId: BUYER, displayName: 'Amaka O.' },
  seller: { userId: SELLER, displayName: 'TechEdge NG' },
  assignedReviewerId: null,
  assignedAppealLeadId: null,
  decisions: [],
  proposals: [],
  evidence: [
    {
      id: uuid(0xd21 + n * 4),
      disputeId: uuid(0xd00 + n),
      submittedByUserId: BUYER,
      fileRefId: uuid(0xd31 + n * 4),
      note: null,
      submittedAfterDeadline: false,
      submittedAt: '2026-11-03T10:00:00.000Z',
    },
    {
      id: uuid(0xd22 + n * 4),
      disputeId: uuid(0xd00 + n),
      submittedByUserId: SELLER,
      fileRefId: uuid(0xd32 + n * 4),
      note: 'Same batch; happy to reship the right colour.',
      submittedAfterDeadline: false,
      submittedAt: '2026-11-03T12:00:00.000Z',
    },
  ],
  evidenceTruncated: false,
  timeline: [
    {
      id: 1,
      occurredAt: '2026-11-03T09:00:00.000Z',
      fromStatus: null,
      toStatus: 'MEDIATION',
      action: 'OPEN',
      actorType: 'BUYER',
      actorId: BUYER,
      reason: null,
    },
    {
      id: 2,
      occurredAt: '2026-11-05T09:00:00.000Z',
      fromStatus: 'MEDIATION',
      toStatus: 'OPEN_EVIDENCE_COLLECTION',
      action: 'MEDIATION_LAPSED',
      actorType: 'SYSTEM',
      actorId: null,
      reason: null,
    },
    {
      id: 3,
      occurredAt: '2026-11-10T09:00:00.000Z',
      fromStatus: 'OPEN_EVIDENCE_COLLECTION',
      toStatus: 'UNDER_REVIEW',
      action: 'CLOSE_EVIDENCE',
      actorType: 'SYSTEM',
      actorId: null,
      reason: null,
    },
  ],
  appeal: null,
  money: { settledJournalId: null, settledAt: null, refund: null },
});

const originalDecision = (disputeId: string) => ({
  id: '41',
  disputeId,
  decisionType: 'ORIGINAL' as const,
  decidedByUserId: ORIGINAL_REVIEWER,
  outcome: 'RELEASE_SELLER_FULL' as const,
  amountToBuyerMinor: '0',
  amountToSellerMinor: '15500000',
  appealOutcome: null,
  rationale: 'The listing matched the delivered item.',
  agreedNote: null,
  decidedAt: '2026-11-15T09:00:00.000Z',
});

const toDecide = (): StaffDispute => base(1, 'DIS-088213');

const underAppeal = (): StaffDispute => {
  const row = base(2, 'DIS-090190');
  return {
    ...row,
    status: 'APPEAL_UNDER_REVIEW',
    totalEscrowMinor: '15500000',
    decidedAt: '2026-11-15T09:00:00.000Z',
    appealDeadlineAt: '2026-11-22T09:00:00.000Z',
    appealFiledAt: '2026-11-17T09:00:00.000Z',
    tradeStatus: 'RESOLVED_RELEASED',
    assignedReviewerId: ORIGINAL_REVIEWER,
    assignedAppealLeadId: STAFF_ID,
    decisions: [originalDecision(row.id)],
    appeal: {
      filedByRole: 'BUYER',
      reason: 'The IMEI on the box does not match the phone I received.',
      filedAt: '2026-11-17T09:00:00.000Z',
    },
    money: { settledJournalId: uuid(0xf01), settledAt: '2026-11-15T09:00:00.000Z', refund: null },
  };
};

const DISPUTES: Record<string, () => StaffDispute> = {
  [DISPUTE_CASE_IDS.decide]: toDecide,
  [DISPUTE_CASE_IDS.appeal]: underAppeal,
};

export const staffDisputeFor = (id: string): StaffDispute | null => DISPUTES[id]?.() ?? null;

export const disputeQueue = () => ({ items: [toDecide(), underAppeal()], nextCursor: null });

const settled = (
  n: number,
  code: string,
  outcome: 'REFUND_BUYER_FULL' | 'REFUND_BUYER_PARTIAL' | 'RELEASE_SELLER_FULL',
  refund: SettlementRow['money']['refund'],
): SettlementRow => {
  const row = base(n, code);
  const toBuyer =
    outcome === 'RELEASE_SELLER_FULL' ? '0' : outcome === 'REFUND_BUYER_FULL' ? '19500000' : '5000000';
  return {
    ...row,
    status: 'DECIDED',
    decidedAt: '2026-11-18T09:00:00.000Z',
    appealDeadlineAt: '2026-11-25T09:00:00.000Z',
    window: {
      kind: 'APPEAL',
      deadlineAt: '2026-11-25T09:00:00.000Z',
      remaining: { hours: 144, minutes: 0, expired: false },
    },
    decision: {
      ...originalDecision(row.id),
      outcome,
      amountToBuyerMinor: toBuyer,
      amountToSellerMinor: String(19_500_000 - Number(toBuyer)),
    },
    money: { settledJournalId: uuid(0xf00 + n), settledAt: '2026-11-18T09:00:00.000Z', refund },
  };
};

const refund = (n: number, status: string, amountMinor: string, scope: 'FULL' | 'PARTIAL') => ({
  id: uuid(0xf10 + n),
  status,
  scope,
  amountMinor,
  requestedAt: '2026-11-18T09:00:00.000Z',
  completedAt: status === 'PROCESSED' ? '2026-11-19T08:00:00.000Z' : null,
});

export const settlements = () => ({
  items: [
    settled(3, 'DIS-090428', 'REFUND_BUYER_FULL', refund(3, 'FAILED', '19792500', 'FULL')),
    settled(4, 'DIS-088301', 'REFUND_BUYER_PARTIAL', refund(4, 'PROCESSING', '5000000', 'PARTIAL')),
    settled(5, 'DIS-090055', 'RELEASE_SELLER_FULL', null),
    settled(6, 'DIS-089912', 'REFUND_BUYER_FULL', refund(6, 'PROCESSED', '19792500', 'FULL')),
  ],
  nextCursor: null,
});

export const settlementSummary = () => ({ inProgress: 4, needsYou: 1, agreedThisMonth: 31 });

type Check = (
  failures: string[],
  label: string,
  schema: { safeParse: (value: unknown) => { success: boolean; error?: { message: string } } },
  value: unknown,
) => void;

/** The console's dispute reads, against the contracts the operations app parses. */
export function checkDisputeOpsFixtures(failures: string[], check: Check): void {
  check(failures, 'staff me', getStaffMe.schema.response, staffMe());
  for (const id of Object.values(DISPUTE_CASE_IDS)) {
    check(failures, `staff dispute ${id}`, getStaffDispute.schema.response, staffDisputeFor(id));
  }
  check(failures, 'dispute queue', listDisputeQueue.schema.response, disputeQueue());
  check(failures, 'dispute settlements', listDisputeSettlements.schema.response, settlements());
  check(failures, 'settlement summary', getDisputeSettlementSummary.schema.response, settlementSummary());
}
