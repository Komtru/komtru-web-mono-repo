// How NP1 names a category and a channel, and what it says when the platform refuses a change.
//
// Pure, so the wording is tested without a DOM — the same split `account/handle/words.ts` uses.
import { NetworkError, ProblemError } from '@komtru/api-client';
import type { NotificationCategory, NotificationChannel } from '@komtru/api-client';

/**
 * A category in the words of the person reading it, not the platform's enum.
 *
 * `SECURITY` is deliberately absent: the platform never returns it in the matrix, because M11 D2
 * makes a security message bypass preferences entirely. The screen says so in prose instead of
 * drawing a row that cannot be switched — a locked toggle invites the question "why not?" and
 * answers it with nothing.
 */
export const CATEGORY_WORDS: Record<
  Exclude<NotificationCategory, 'SECURITY'>,
  { label: string; detail: string }
> = {
  TRADE: { label: 'Trades', detail: 'A trade needs your answer, or has moved on.' },
  PAYMENT: { label: 'Money', detail: 'Escrow funded, a payout sent, a refund on its way.' },
  DISPUTE: { label: 'Disputes', detail: 'A case you are part of has a deadline or a decision.' },
  TICKET: { label: 'Support', detail: 'Someone at Komtru has answered you.' },
  ACCOUNT: { label: 'Your account', detail: 'Verification, limits and changes you have made.' },
  MARKETING: { label: 'News from Komtru', detail: 'Offers and product news. Never about a live trade.' },
};

/** The order the rows are drawn in: what a trade needs first, what Komtru would like to say last. */
export const CATEGORY_ORDER: readonly (keyof typeof CATEGORY_WORDS)[] = [
  'TRADE',
  'PAYMENT',
  'DISPUTE',
  'TICKET',
  'ACCOUNT',
  'MARKETING',
];

/** `IN_APP` is absent for the same reason as `SECURITY`: the platform does not offer it. */
export const CHANNEL_WORDS: Record<Exclude<NotificationChannel, 'IN_APP'>, string> = {
  PUSH: 'Push',
  EMAIL: 'Email',
  SMS: 'SMS',
  WHATSAPP: 'WhatsApp',
  VOICE: 'Call',
};

export const CHANNEL_ORDER: readonly (keyof typeof CHANNEL_WORDS)[] = [
  'PUSH',
  'EMAIL',
  'SMS',
  'WHATSAPP',
  'VOICE',
];

/**
 * What to say when a save is refused.
 *
 * The platform's own `detail` wins wherever it sends one, because it is the only thing that knows
 * WHICH rule fired — and the one rule that matters here, a `SECURITY` opt-out, is a 422 whose
 * sentence is better than anything this file could write.
 */
export function preferencesProblem(error: unknown, fallback: string): string {
  if (error instanceof NetworkError) return 'We couldn’t reach Komtru. Check your connection and try again.';
  if (!(error instanceof ProblemError)) return fallback;
  switch (error.code) {
    case 'RATE_LIMITED':
      return 'Too many changes at once. Wait a minute and try again.';
    case 'UNAUTHENTICATED':
    case 'SESSION_REVOKED':
    case 'TOKEN_EXPIRED':
      return 'Sign in again to carry on.';
    default:
      return error.problem.detail ?? fallback;
  }
}
