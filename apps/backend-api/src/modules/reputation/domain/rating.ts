// M12 D2: a rating is for a finished trade, from one of its two parties, inside a window.
const DAY_MS = 24 * 60 * 60 * 1000;

export const RATABLE_STATUSES = ['COMPLETED', 'SETTLED'] as const;
export const RATING_COMMENT_MAX = 500;

export type RatableRefusal = 'NOT_A_PARTY' | 'NOT_COMPLETED' | 'WINDOW_CLOSED';

export interface RatableTrade {
  status: string;
  buyerUserId: string | null;
  sellerUserId: string | null;
  completedAt: Date | null;
}

export const ratingWindowCloses = (completedAt: Date, windowDays: number): Date =>
  new Date(completedAt.getTime() + windowDays * DAY_MS);

/**
 * The window comes back with the verdict, and is `null` on exactly the refusals where there is no window
 * to speak of — a stranger, and a trade that has not finished. Deriving it separately from `completedAt`
 * alone made a trade that carries a `completedAt` but has since left a ratable status report a deadline
 * for a rating it will never accept.
 */
export type RatableVerdict =
  | { ok: true; rateeUserId: string; windowClosesAt: Date }
  | { ok: false; reason: RatableRefusal; windowClosesAt: Date | null };

export const checkRatable = (input: {
  trade: RatableTrade;
  raterUserId: string;
  now: Date;
  windowDays: number;
}): RatableVerdict => {
  const { trade, raterUserId } = input;
  // Checked first, so a stranger learns nothing about the trade's state.
  const rateeUserId =
    trade.buyerUserId === raterUserId
      ? trade.sellerUserId
      : trade.sellerUserId === raterUserId
        ? trade.buyerUserId
        : null;
  if (rateeUserId === null) return { ok: false, reason: 'NOT_A_PARTY', windowClosesAt: null };
  if (!(RATABLE_STATUSES as readonly string[]).includes(trade.status) || trade.completedAt === null) {
    return { ok: false, reason: 'NOT_COMPLETED', windowClosesAt: null };
  }
  const windowClosesAt = ratingWindowCloses(trade.completedAt, input.windowDays);
  if (input.now.getTime() > windowClosesAt.getTime()) {
    return { ok: false, reason: 'WINDOW_CLOSED', windowClosesAt };
  }
  return { ok: true, rateeUserId, windowClosesAt };
};

/**
 * F-038: whether the trade offers this party the rating RIGHT NOW. The screens draw their entry point
 * from this and never from a window they worked out themselves, which is why the window's close is
 * returned with it.
 *
 * `ALREADY_RATED` is asked after the party check but before the window, because a person who has
 * rated should be told they have rather than that the window shut — both are true and only one is
 * about them.
 */
export type RatingOfferRefusal = RatableRefusal | 'ALREADY_RATED';

export type RatingOffer =
  | { canRate: true; rateeUserId: string; windowClosesAt: Date }
  | { canRate: false; refusal: RatingOfferRefusal; windowClosesAt: Date | null };

export const ratingOffer = (input: {
  trade: RatableTrade;
  raterUserId: string;
  now: Date;
  windowDays: number;
  alreadyRated: boolean;
}): RatingOffer => {
  // Both answers come off this one verdict, so a screen can never be shown a refusal and a window that
  // disagree about whether this trade was ever ratable. Read through `verdict` rather than destructured,
  // so the `ok` branch keeps the narrowing that makes its window non-null.
  const verdict = checkRatable(input);
  if (!verdict.ok && verdict.reason === 'NOT_A_PARTY')
    return { canRate: false, refusal: 'NOT_A_PARTY', windowClosesAt: verdict.windowClosesAt };
  if (input.alreadyRated)
    return { canRate: false, refusal: 'ALREADY_RATED', windowClosesAt: verdict.windowClosesAt };
  if (!verdict.ok) return { canRate: false, refusal: verdict.reason, windowClosesAt: verdict.windowClosesAt };
  return { canRate: true, rateeUserId: verdict.rateeUserId, windowClosesAt: verdict.windowClosesAt };
};
