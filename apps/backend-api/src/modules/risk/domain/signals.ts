// What a risk signal is (M13 §3.2, §6): a fact, recorded once and never edited. A restriction is a decision
// made from facts, and a case is a person looking at both; this file is only the facts.
//
// The categories are the three OP-17 filters. A signal's weight feeds the score, which is a routing number
// (D4); every weight is 1 until the owner supplies others, so the score is a count of recent signals.
export const SIGNAL_CATEGORIES = ['IDENTITY', 'PAYMENTS', 'BEHAVIOUR'] as const;
export type SignalCategory = (typeof SIGNAL_CATEGORIES)[number];

export interface SignalKind {
  label: string;
  category: SignalCategory;
  /** Integer weight toward the score. Absent from the owner's rules: 1. */
  weight: number;
}

export const SIGNAL_CATALOGUE = {
  SESSION_REUSE: { label: 'A sign-in token was replayed', category: 'IDENTITY', weight: 1 },
  KYC_REJECTED: { label: 'A verification level was revoked', category: 'IDENTITY', weight: 1 },
  KYC_REPEATED_REJECTION: {
    label: 'Verification was rejected more than once',
    category: 'IDENTITY',
    weight: 1,
  },
  DUPLICATE_IDENTITY: {
    label: 'An identifier is already verified on another account',
    category: 'IDENTITY',
    weight: 1,
  },
  DEVICE_SHARED: { label: 'A device is used by more than one account', category: 'IDENTITY', weight: 1 },
  WATCHLIST_HIT: { label: 'Matched a watchlist entry', category: 'IDENTITY', weight: 1 },
  PAYMENT_DECLINED: { label: 'A payment was declined', category: 'PAYMENTS', weight: 1 },
  PAYMENT_REVIEW: { label: 'A payment needed a manual look', category: 'PAYMENTS', weight: 1 },
  TRADE_CANCELLED: { label: 'A trade was cancelled', category: 'BEHAVIOUR', weight: 1 },
  PROPOSAL_SENT: { label: 'A proposal was sent', category: 'BEHAVIOUR', weight: 1 },
  DISPUTE_FAULT: { label: 'A dispute ended with this person at fault', category: 'BEHAVIOUR', weight: 1 },
  USER_REPORTED: { label: 'Another member reported this person', category: 'BEHAVIOUR', weight: 1 },
} as const satisfies Record<string, SignalKind>;

export type SignalType = keyof typeof SIGNAL_CATALOGUE;
export const SIGNAL_TYPES = Object.keys(SIGNAL_CATALOGUE) as SignalType[];

export const isSignalType = (value: string): value is SignalType => value in SIGNAL_CATALOGUE;

/** A signal type the catalogue does not know (a later module's) is behaviour, weighted 1, rather than dropped. */
export const kindOf = (signalType: string): SignalKind =>
  isSignalType(signalType)
    ? SIGNAL_CATALOGUE[signalType]
    : { label: signalType, category: 'BEHAVIOUR', weight: 1 };

export const categoryOf = (signalType: string): SignalCategory => kindOf(signalType).category;

/** The most a signal's detail may carry. A signal is a fact, not a document. */
export const MAX_DETAIL_KEYS = 20;
