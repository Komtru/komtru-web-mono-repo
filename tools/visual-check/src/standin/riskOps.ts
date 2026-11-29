// F-052: what the operations app reads to draw the TrustOps risk screens (OP-17, OP-18, OP-44, OP-45), for the
// `staff` persona. The queue holds the two patterns OP-17 draws, the review is OP-18's RSK-002210 (the staff
// persona has taken it, so the decision is live), the watchlist is the device list OP-45 draws and the
// compliance view carries two screening hits. Every shape is parsed by the same schema the app parses with.
import {
  getRiskReview,
  listComplianceHits,
  listRiskReviews,
  listWatchlist,
  type ReviewItem,
  type RiskReviewDetail,
} from '@komtru/api-client';

import { PERSONAS } from './personas.ts';

const STAFF_ID = PERSONAS.staff.userId;
const uuid = (n: number): string => `0190b0a0-0000-7000-8000-${String(n).padStart(12, '0')}`;

export const RISK_CASE_IDS = { cancellations: uuid(0x2210), device: uuid(0x2211) } as const;

const TECHEDGE = uuid(0x2220);
const BOLA = uuid(0x2221);
const OTHER_REVIEWER = uuid(0x2222);

const item = (over: Partial<ReviewItem>): ReviewItem => ({
  id: RISK_CASE_IDS.cancellations,
  code: 'RSK-002210',
  status: 'IN_REVIEW',
  category: 'BEHAVIOUR',
  title: 'Many cancellations',
  triggeredBy: 'MANUAL',
  subject: { userId: TECHEDGE, publicId: 'KMT-U-7F3K9Q', username: 'techedge_ng' },
  signals30d: 9,
  restrictionsInForce: 0,
  slaDueAt: '2026-11-19T13:00:00.000Z',
  ownerUserId: STAFF_ID,
  openedAt: '2026-11-19T08:00:00.000Z',
  resolvedAt: null,
  ...over,
});

export const riskQueue = () => ({
  items: [
    item({}),
    item({
      id: RISK_CASE_IDS.device,
      code: 'RSK-002211',
      status: 'OPEN',
      category: 'IDENTITY',
      title: 'Same device, 3 accounts',
      triggeredBy: 'WATCHLIST_BLOCK',
      subject: { userId: BOLA, publicId: 'KMT-U-4B2M8D', username: 'bola_o' },
      signals30d: 3,
      restrictionsInForce: 1,
      slaDueAt: '2026-11-20T09:00:00.000Z',
      ownerUserId: null,
    }),
  ],
  page: 1,
  limit: 50,
  total: 2,
  counts: { open: 7, identity: 3, payments: 2, behaviour: 2 },
});

export const riskReviewFor = (id: string): RiskReviewDetail | null => {
  if (id === RISK_CASE_IDS.cancellations) {
    return {
      ...item({}),
      openedReason: 'Nine cancellations in three days after a long clean history.',
      resolutionNotes: null,
      advisory: {
        label: 'AI-suggested — not a decision',
        suggestion: 'Review the attached signals before any restriction',
        rationale: ['A long clean history and no complaints. Suggest: pause new trades for 24 hours.'],
      },
      timeline: [
        {
          at: '2026-11-16T09:00:00.000Z',
          kind: 'SIGNAL',
          title: 'Normal activity for 4 years',
          detail: '342 trades completed',
        },
        {
          at: '2026-11-17T10:00:00.000Z',
          kind: 'SIGNAL',
          title: 'A trade was cancelled',
          detail: 'After funding',
        },
        {
          at: '2026-11-18T10:00:00.000Z',
          kind: 'SIGNAL',
          title: 'A trade was cancelled',
          detail: 'After funding',
        },
        {
          at: '2026-11-19T08:00:00.000Z',
          kind: 'CASE',
          title: 'Review opened',
          detail: 'Many cancellations',
        },
      ],
      evidence: [
        { check: 'Identity', result: 'Verified', tone: 'ok', source: 'Provider' },
        { check: 'Trade history', result: '342 completed · 9 cancelled', tone: 'watch', source: 'Trades' },
        { check: 'Disputes lost', result: 'None', tone: 'ok', source: 'Disputes' },
        { check: 'Reports from members', result: 'None in 30 days', tone: 'ok', source: 'Reports' },
      ],
      restrictions: [
        {
          id: uuid(0x2230),
          type: 'FULL_FREEZE',
          status: 'PENDING_APPROVAL',
          sourceType: 'REVIEWER',
          reason: 'Listings emptied after the cancellations',
          requestedBy: OTHER_REVIEWER,
          createdAt: '2026-11-19T08:30:00.000Z',
          appliedAt: null,
          expiresAt: null,
          requestedHours: null,
          canDecide: true,
          canLift: false,
        },
      ],
      viewer: { canTake: false, isOwner: true, canDecide: true },
      singleReviewerMaxHours: 24,
    };
  }
  if (id === RISK_CASE_IDS.device) {
    const queued = item({
      id: RISK_CASE_IDS.device,
      code: 'RSK-002211',
      status: 'OPEN',
      category: 'IDENTITY',
      title: 'Same device, 3 accounts',
      subject: { userId: BOLA, publicId: 'KMT-U-4B2M8D', username: 'bola_o' },
      signals30d: 3,
      restrictionsInForce: 1,
      slaDueAt: '2026-11-20T09:00:00.000Z',
      ownerUserId: null,
    });
    return {
      ...queued,
      openedReason: 'Same device, 3 accounts',
      resolutionNotes: null,
      advisory: null,
      timeline: [
        {
          at: '2026-11-18T09:00:00.000Z',
          kind: 'SIGNAL',
          title: 'A device is used by more than one account',
          detail: null,
        },
        {
          at: '2026-11-19T08:00:00.000Z',
          kind: 'CASE',
          title: 'Review opened',
          detail: 'Same device, 3 accounts',
        },
      ],
      evidence: [
        {
          check: 'Shared devices',
          result: 'Seen on 2 shared-device sign-ups',
          tone: 'watch',
          source: 'Devices',
        },
      ],
      restrictions: [],
      viewer: { canTake: true, isOwner: false, canDecide: false },
      singleReviewerMaxHours: 24,
    };
  }
  return null;
};

const entry = (
  n: number,
  display: string,
  reason: string,
  effect: 'REVIEW' | 'BLOCK',
  days: number,
  hits: number,
) => ({
  id: uuid(0x2300 + n),
  kind: 'DEVICE' as const,
  display,
  effect,
  reason,
  status: 'ACTIVE' as const,
  expiresAt: new Date(Date.parse('2026-11-19T09:00:00.000Z') + days * 86_400_000 + 3_600_000).toISOString(),
  createdBy: OTHER_REVIEWER,
  createdAt: '2026-11-10T09:00:00.000Z',
  hits30d: hits,
  canDecide: false,
});

export const watchlist = () => ({
  items: [
    entry(1, 'device •••• 7f3a', 'Linked to 3 accounts; chargebacks', 'BLOCK', 90, 4),
    entry(2, 'device •••• 9921', 'Reported in a scam pattern', 'REVIEW', 30, 1),
    entry(3, 'device •••• 21c8', 'Used by a restricted account', 'REVIEW', 14, 0),
  ],
  page: 1,
  limit: 50,
  total: 3,
  counts: { DEVICE: 41, PHONE: 63, ACCOUNT: 12, HUB: 1 },
});

export const complianceHits = () => ({
  items: [
    {
      id: 71,
      code: 'SCR-000071',
      at: '2026-11-18T09:00:00.000Z',
      kind: 'DEVICE' as const,
      entry: 'device •••• 7f3a',
      effect: 'BLOCK' as const,
      reason: 'Linked to 3 accounts; chargebacks',
      subject: 'KMT-U-••••D3',
      outcome: 'Account frozen until the entry ends, and sent to a fraud review',
    },
    {
      id: 70,
      code: 'SCR-000070',
      at: '2026-11-17T14:00:00.000Z',
      kind: 'ACCOUNT' as const,
      entry: 'account •••• 91c2',
      effect: 'REVIEW' as const,
      reason: 'Under investigation by compliance',
      subject: 'KMT-U-••••9Q',
      outcome: 'Recorded as a signal for the fraud queue',
    },
  ],
  page: 1,
  limit: 50,
  total: 2,
  notYetAvailable: ['DATA_REQUESTS' as const, 'LEGAL_REQUESTS' as const],
});

type Check = (
  failures: string[],
  label: string,
  schema: { safeParse: (value: unknown) => { success: boolean; error?: { message: string } } },
  value: unknown,
) => void;

/** The console's risk reads, against the contracts the operations app parses. */
export function checkRiskOpsFixtures(failures: string[], check: Check): void {
  check(failures, 'risk queue', listRiskReviews.schema.response, riskQueue());
  for (const id of Object.values(RISK_CASE_IDS)) {
    check(failures, `risk review ${id}`, getRiskReview.schema.response, riskReviewFor(id));
  }
  check(failures, 'risk watchlist', listWatchlist.schema.response, watchlist());
  check(failures, 'risk compliance', listComplianceHits.schema.response, complianceHits());
}
