// How the handle screen says what the platform said. Pure, so the wording is tested without a DOM.
//
// It does NOT use `problemMessage`: that answers a bare CONFLICT with "The terms changed while you were
// looking", which is a sentence about a trade and would be nonsense under a handle field. Here a CONFLICT
// is the platform naming the rule that fired — "That handle is already in use.", "A handle can be changed
// once every 30 days." — and its own sentence is better than anything this file could write.
import { NetworkError, ProblemError } from '@komtru/api-client';
import type { UsernameAvailability } from '@komtru/api-client';

/** What the availability check means, in the words a person reading it needs. */
export function availabilityWords(answer: UsernameAvailability): string {
  if (answer.available) return `@${answer.username} is free.`;
  switch (answer.reason) {
    case 'INVALID':
      switch (answer.problem) {
        case 'TOO_SHORT':
          return 'A handle is at least 3 characters.';
        case 'TOO_LONG':
          return 'A handle is at most 30 characters.';
        case 'NON_ASCII':
          return 'A handle uses plain letters, numbers, dots and underscores.';
        default:
          return 'Start with a letter, end with a letter or number, and use a dot or underscore only between them.';
      }
    case 'TAKEN':
      return 'That handle is already in use.';
    case 'CONFUSABLE':
      return 'That handle is too close to one already in use.';
    case 'RESERVED':
      return 'That handle is reserved.';
    case 'BLOCKED_TERM':
      return 'That handle contains a term we cannot allow.';
    case 'QUARANTINED':
      return 'That handle was released recently and is not free yet.';
    default:
      return 'That handle cannot be used.';
  }
}

/**
 * A failed claim or change. The platform's `detail` is the answer wherever it sends one, because it is
 * the only thing that knows WHICH of §6.4's rules refused — the cooldown, the lifetime cap, an open
 * trade, or a seller who needs support's approval.
 */
export function handleProblem(error: unknown, fallback: string): string {
  if (error instanceof NetworkError) return 'We couldn’t reach Komtru. Check your connection and try again.';
  if (!(error instanceof ProblemError)) return fallback;
  switch (error.code) {
    case 'RATE_LIMITED':
      return 'Too many tries. Wait a minute and try again.';
    case 'UNAUTHENTICATED':
    case 'SESSION_REVOKED':
    case 'TOKEN_EXPIRED':
      return 'Sign in again to carry on.';
    default:
      return error.problem.detail ?? fallback;
  }
}
