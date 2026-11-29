// The shapes OP-17 and OP-18 read. Dates are ISO strings; nothing here carries a risk score (D4), and a person's
// contact details are not in them (staff who need those open the person's own record, which audits the look).
import type { RestrictionType } from '../domain/restrictions.js';
import type { ReviewStatus } from '../domain/cases.js';
import type { SignalCategory } from '../domain/signals.js';

export interface SubjectView {
  userId: string;
  publicId: string;
  username: string | null;
  status: string;
  verificationLevel: string;
}

export interface ReviewListItem {
  id: string;
  /** `RSK-002210`. */
  code: string;
  status: ReviewStatus;
  category: SignalCategory;
  /** What the pattern is, in the words a person would use. */
  title: string;
  triggeredBy: string;
  subject: Pick<SubjectView, 'userId' | 'publicId' | 'username'>;
  signals30d: number;
  restrictionsInForce: number;
  slaDueAt: string | null;
  ownerUserId: string | null;
  openedAt: string;
  resolvedAt: string | null;
}

export interface ReviewCounts {
  open: number;
  identity: number;
  payments: number;
  behaviour: number;
}

export interface TimelineEntry {
  at: string;
  kind: 'SIGNAL' | 'RULE' | 'RESTRICTION' | 'CASE' | 'DECISION';
  title: string;
  detail: string | null;
}

export interface EvidenceRow {
  check: string;
  result: string;
  tone: 'ok' | 'watch' | 'concern';
  source: string;
}

export interface RestrictionView {
  id: string;
  type: RestrictionType;
  status: string;
  sourceType: string;
  reason: string;
  requestedBy: string | null;
  createdAt: string;
  appliedAt: string | null;
  expiresAt: string | null;
  requestedHours: number | null;
  /** The viewer is a different person from the one who asked, so they may decide a request waiting on them. */
  canDecide: boolean;
  /** In force now: the viewer may lift it. */
  canLift: boolean;
}

export interface ReviewDetail extends ReviewListItem {
  openedReason: string;
  resolutionNotes: string | null;
  advisory: { label: string; suggestion: string; rationale: string[] } | null;
  timeline: TimelineEntry[];
  evidence: EvidenceRow[];
  restrictions: RestrictionView[];
  /** What this viewer may do now. The server refuses the rest again. */
  viewer: { canTake: boolean; isOwner: boolean; canDecide: boolean };
  singleReviewerMaxHours: number;
}
