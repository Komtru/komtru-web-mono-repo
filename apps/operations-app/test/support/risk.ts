// Fixtures for the TrustOps risk screens (F-052), shaped by the api-client's schemas.
import type { ReviewItem, RiskReviewDetail, ScreeningHit, WatchlistItem } from '@komtru/api-client';
import { ME, id } from './cases';

export const REVIEW = id(1001);
export const SUBJECT = id(1002);
export const OTHER_REVIEWER = id(1003);
export const RESTRICTION = id(1004);

export const ANALYST = ['risk.view', 'risk.resolve'];
export const READER = ['risk.view'];
export const COMPLIANCE = ['risk.view', 'compliance.view'];

export const reviewItem = (over: Partial<ReviewItem> = {}): ReviewItem => ({
  id: REVIEW,
  code: 'RSK-002210',
  status: 'OPEN',
  category: 'BEHAVIOUR',
  title: 'Many cancellations',
  triggeredBy: 'MANUAL',
  subject: { userId: SUBJECT, publicId: 'KMT-U-7F3K9Q', username: 'techedge' },
  signals30d: 9,
  restrictionsInForce: 0,
  slaDueAt: '2026-11-30T09:00:00.000Z',
  ownerUserId: null,
  openedAt: '2026-11-29T08:00:00.000Z',
  resolvedAt: null,
  ...over,
});

export const reviewDetail = (over: Partial<RiskReviewDetail> = {}): RiskReviewDetail => ({
  ...reviewItem({ status: 'IN_REVIEW', ownerUserId: ME }),
  openedReason: 'Nine cancellations in three days after a long clean history.',
  resolutionNotes: null,
  advisory: {
    label: 'AI-suggested — not a decision',
    suggestion: 'Review the attached signals before any restriction',
    rationale: ['At least one risk signal is attached'],
  },
  timeline: [
    { at: '2026-11-26T09:00:00.000Z', kind: 'SIGNAL', title: 'A trade was cancelled', detail: null },
    { at: '2026-11-29T08:00:00.000Z', kind: 'CASE', title: 'Review opened', detail: 'Many cancellations' },
  ],
  evidence: [
    { check: 'Identity', result: 'Standard', tone: 'ok', source: 'Provider' },
    { check: 'Trade history', result: '342 completed · 9 cancelled', tone: 'watch', source: 'Trades' },
    { check: 'Reports from members', result: '2 in 30 days', tone: 'concern', source: 'Reports' },
  ],
  restrictions: [],
  viewer: { canTake: false, isOwner: true, canDecide: true },
  singleReviewerMaxHours: 24,
  ...over,
});

export const restriction = (over: Partial<RiskReviewDetail['restrictions'][number]> = {}) => ({
  id: RESTRICTION,
  type: 'FULL_FREEZE' as const,
  status: 'PENDING_APPROVAL',
  sourceType: 'REVIEWER',
  reason: 'Listings emptied',
  requestedBy: OTHER_REVIEWER,
  createdAt: '2026-11-29T09:00:00.000Z',
  appliedAt: null,
  expiresAt: null,
  requestedHours: null,
  canDecide: true,
  canLift: false,
  ...over,
});

export const counts = { open: 7, identity: 3, payments: 2, behaviour: 2 };

export const watchItem = (over: Partial<WatchlistItem> = {}): WatchlistItem => ({
  id: id(1101),
  kind: 'DEVICE',
  display: 'device •••• 7f3a',
  effect: 'BLOCK',
  reason: 'Linked to 3 accounts; chargebacks',
  status: 'ACTIVE',
  expiresAt: '2027-02-27T09:00:00.000Z',
  createdBy: OTHER_REVIEWER,
  createdAt: '2026-11-29T09:00:00.000Z',
  hits30d: 4,
  canDecide: false,
  ...over,
});

export const hit = (over: Partial<ScreeningHit> = {}): ScreeningHit => ({
  id: 71,
  code: 'SCR-000071',
  at: '2026-11-28T09:00:00.000Z',
  kind: 'DEVICE',
  entry: 'device •••• 7f3a',
  effect: 'BLOCK',
  reason: 'Linked to 3 accounts; chargebacks',
  subject: 'KMT-U-••••9Q',
  outcome: 'Account frozen until the entry ends, and sent to a fraud review',
  ...over,
});
