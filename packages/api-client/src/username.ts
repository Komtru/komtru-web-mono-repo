// M1 §6.1 and §6.4's handle: claiming one, changing one, and asking first whether it can be had.
//
// A handle is the only thing that gives someone a Trust Passport URL — `/passports/:slug` resolves by
// username or storefront slug — so until an account has one, its passport cannot be opened by anyone.
// That is why F-016 was not Done with the passport screens shipped: the backend has had these four
// routes since §10.3, and nothing on any device called them.
//
// Availability is PUBLIC on purpose: a handle is public by design, the sign-up flow needs the check
// before a session exists, and the rate limit rather than authentication is what stops bulk harvesting.
// The other three are the signed-in account's own.
import { pageRequestSchema, pagedSchema } from '@komtru/shared-types';
import { z } from 'zod';
import { defineEndpoint } from './contracts.js';

/** Why a handle cannot be had. `INVALID` is the only one that carries a `problem` as well. */
export const USERNAME_UNAVAILABLE_REASONS = [
  'INVALID',
  'RESERVED',
  'BLOCKED_TERM',
  'TAKEN',
  'CONFUSABLE',
  'QUARANTINED',
] as const;
export type UsernameUnavailableReason = (typeof USERNAME_UNAVAILABLE_REASONS)[number];

/** Which format rule fired, when the reason is `INVALID`. */
export const USERNAME_FORMAT_PROBLEMS = ['TOO_SHORT', 'TOO_LONG', 'NON_ASCII', 'INVALID_FORMAT'] as const;
export type UsernameFormatProblem = (typeof USERNAME_FORMAT_PROBLEMS)[number];

/**
 * `username` is the NORMALISED handle, not what was typed: the server strips one `@`, trims and
 * lowercases before it answers, so the screen should show this rather than the raw input.
 */
export const usernameAvailabilitySchema = z.looseObject({
  username: z.string(),
  available: z.boolean(),
  reason: z.enum(USERNAME_UNAVAILABLE_REASONS).optional(),
  problem: z.enum(USERNAME_FORMAT_PROBLEMS).optional(),
  /** Alternatives the server generated. Empty when the handle is available, and may be empty anyway. */
  suggestions: z.array(z.string()),
});
export type UsernameAvailability = z.infer<typeof usernameAvailabilitySchema>;

const usernameSchema = z.object({ username: z.string() });

export const usernameHistoryEntrySchema = z.looseObject({
  username: z.string(),
  claimedAt: z.string(),
  releasedAt: z.string().nullable(),
  /** A released handle is held for §6.4's quarantine before anyone else may take it. */
  quarantineUntil: z.string().nullable(),
  reason: z.string().nullable(),
});
export type UsernameHistoryEntry = z.infer<typeof usernameHistoryEntrySchema>;

export const checkUsernameAvailability = defineEndpoint({
  method: 'get',
  path: '/usernames/availability',
  scope: 'PUBLIC',
  schema: {
    query: z.object({ username: z.string().min(1).max(32) }),
    response: usernameAvailabilitySchema,
  },
});

/** First claim only. An account that already has a handle gets 409 and must change it instead. */
export const claimUsername = defineEndpoint({
  method: 'post',
  path: '/me/username',
  scope: 'CONSUMER',
  // The route declares it, and it is not decoration: a retried claim would otherwise find the
  // handle taken by its own first attempt and answer 409 to a client that only lost a response.
  retryable: true,
  schema: { body: z.object({ username: z.string().min(1).max(32) }), response: usernameSchema },
});

/**
 * §6.4's change, and the reason is required by the platform rather than by this binding being
 * careful: a handle change is in the trust trail, and "why" is what makes that entry worth having.
 */
export const changeUsername = defineEndpoint({
  method: 'patch',
  path: '/me/username',
  scope: 'CONSUMER',
  retryable: true,
  schema: {
    body: z.object({ username: z.string().min(1).max(32), reason: z.string().min(1).max(500) }),
    response: usernameSchema.extend({ previous: z.string() }),
  },
});

export const listUsernameHistory = defineEndpoint({
  method: 'get',
  path: '/me/username/history',
  scope: 'CONSUMER',
  paginated: 'page',
  schema: { query: pageRequestSchema, response: pagedSchema(usernameHistoryEntrySchema) },
});
