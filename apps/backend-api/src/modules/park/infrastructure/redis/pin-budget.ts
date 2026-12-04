// The Redis budgets on PIN validation (T-092): per parcel, per agent and per hub, on top of the
// three-attempt cap on the PIN row itself.
//
// Why these are here and not in the route's `rateLimit` spec: the hub is resolved SERVER-SIDE from
// the agent's assignment (design §7.3), so it does not exist as a request key the platform limiter
// could read, and the parcel is reached by trade code or waybill on the arrival route, which is not
// a key either. The route keeps its per-user and per-IP minute budget; these three are the ones that
// need the hub and the parcel.
//
// What each one stops:
//
//  - **per parcel** — the attempt cap already allows three guesses at one PIN. Without a parcel
//    budget, an agent can burn all three in a second, and the lock plus the custody case become a
//    denial of service a mistyped PIN triggers before the buyer can read their screen again.
//  - **per agent** — one person walking a list of parcels, three guesses each.
//  - **per hub** — one terminal's worth of agents doing the same together, which neither of the
//    other two keys sees.
//
// Failure policy is the platform limiter's: if Redis cannot answer, refuse with a 503. A PIN
// endpoint failing open is an open brute-force window on the one secret that releases a parcel.
import type { Redis } from 'ioredis';
import { RateLimiterRedis, RateLimiterRes } from 'rate-limiter-flexible';
import { ApiError } from '../../../../platform/errors.js';
import type { Logger } from '../../../../platform/logger.js';

export interface PinBudgetWindow {
  name: 'parcel' | 'agent' | 'hub';
  points: number;
  durationSeconds: number;
}

/**
 * Deliberately generous against an honest agent and tight against a grinder. A parcel's PIN is three
 * attempts; ten minutes of pauses between them is a person reading a screen, not an attack. The hub
 * window is the loosest because a busy terminal releases parcels all day — it is there to bound a
 * whole terminal's traffic, not to pace one handover.
 */
export const PIN_BUDGETS: readonly PinBudgetWindow[] = Object.freeze([
  { name: 'parcel', points: 6, durationSeconds: 600 },
  { name: 'agent', points: 20, durationSeconds: 600 },
  { name: 'hub', points: 60, durationSeconds: 600 },
]);

export interface PinBudgetSubject {
  parcelId: string;
  agentUserId: string;
  hubId: string;
}

export interface PinBudget {
  /**
   * Charges one PIN validation against all three keys, BEFORE the PIN is compared and on every path
   * — a budget charged only on a wrong PIN would tell the caller from their own quota whether they
   * had guessed right.
   */
  charge(subject: PinBudgetSubject): Promise<void>;
}

/** For unit tests and route-declaration tests, which have no Redis and charge nothing. */
export const NO_PIN_BUDGET: PinBudget = { charge: () => Promise.resolve() };

export const PIN_BUDGET_KEY_PREFIX = 'park:pin';

const retryAfterSeconds = (msBeforeNext: number): number => Math.max(1, Math.ceil(msBeforeNext / 1000));

export interface PinBudgetOptions {
  redis: Redis;
  logger: Logger;
  /** Namespaces the keys, so one test run does not start where the last one left off. */
  keyPrefix?: string;
}

export function createPinBudget({
  redis,
  logger,
  keyPrefix = PIN_BUDGET_KEY_PREFIX,
}: PinBudgetOptions): PinBudget {
  const limiters = new Map<string, RateLimiterRedis>();
  const limiterFor = (window: PinBudgetWindow): RateLimiterRedis => {
    const id = `${keyPrefix}:${window.name}`;
    let limiter = limiters.get(id);
    if (!limiter) {
      limiter = new RateLimiterRedis({
        storeClient: redis,
        keyPrefix: id,
        points: window.points,
        duration: window.durationSeconds,
      });
      limiters.set(id, limiter);
    }
    return limiter;
  };

  const subjectFor = (window: PinBudgetWindow, subject: PinBudgetSubject): string =>
    window.name === 'parcel'
      ? subject.parcelId
      : window.name === 'agent'
        ? subject.agentUserId
        : subject.hubId;

  return {
    async charge(subject) {
      for (const window of PIN_BUDGETS) {
        try {
          await limiterFor(window).consume(subjectFor(window, subject));
        } catch (error) {
          if (error instanceof RateLimiterRes) {
            logger.warn({ window: window.name, hubId: subject.hubId }, 'park: PIN budget spent');
            throw new ApiError(
              429,
              'RATE_LIMITED',
              'Too many PIN attempts',
              'Wait a few minutes before trying this PIN again.',
              undefined,
              { retryAfter: retryAfterSeconds(error.msBeforeNext) },
            );
          }
          logger.error({ err: error, window: window.name }, 'park: PIN budget unavailable');
          throw new ApiError(503, 'INTERNAL', 'Service temporarily unavailable', 'Try again shortly');
        }
      }
    },
  };
}
