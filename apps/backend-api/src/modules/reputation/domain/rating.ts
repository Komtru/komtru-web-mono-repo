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

export const checkRatable = (input: {
  trade: RatableTrade;
  raterUserId: string;
  now: Date;
  windowDays: number;
}): { ok: true; rateeUserId: string } | { ok: false; reason: RatableRefusal } => {
  const { trade, raterUserId } = input;
  // Checked first, so a stranger learns nothing about the trade's state.
  const rateeUserId =
    trade.buyerUserId === raterUserId
      ? trade.sellerUserId
      : trade.sellerUserId === raterUserId
        ? trade.buyerUserId
        : null;
  if (rateeUserId === null) return { ok: false, reason: 'NOT_A_PARTY' };
  if (!(RATABLE_STATUSES as readonly string[]).includes(trade.status) || trade.completedAt === null) {
    return { ok: false, reason: 'NOT_COMPLETED' };
  }
  if (input.now.getTime() > ratingWindowCloses(trade.completedAt, input.windowDays).getTime()) {
    return { ok: false, reason: 'WINDOW_CLOSED' };
  }
  return { ok: true, rateeUserId };
};
