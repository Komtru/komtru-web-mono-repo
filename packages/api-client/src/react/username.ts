'use client';

// The handle (M1 §6.1, §6.4): check, claim, change, and what this account has held before.
//
// The availability query is DEBOUNCED by the caller, not here — a hook cannot know how fast someone
// types — but it is disabled below a claimable length, because the server would only answer
// `TOO_SHORT` to a handle still being typed and the screen would flash a refusal at every keystroke.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  changeUsername,
  checkUsernameAvailability,
  claimUsername,
  listUsernameHistory,
} from '../username.js';
import { accountKeys } from './account.js';
import { passportKeys } from './reputation.js';
import { useApiClient } from './client-context.js';

/** §6.1's minimum. Below it there is nothing to ask the server about. */
const MIN_LENGTH = 3;

export const usernameKeys = {
  all: ['username'] as const,
  availability: (candidate: string) => ['username', 'availability', candidate] as const,
  history: ['me', 'username', 'history'] as const,
};

/**
 * Whether a handle can be claimed. PUBLIC, so this works before a session exists.
 *
 * `enabled` is the guard that matters: an empty box and a two-character handle are not questions,
 * and asking them would paint "That handle is too short" under someone who is still typing.
 */
export function useUsernameAvailability(candidate: string) {
  const client = useApiClient();
  const asked = candidate.trim().replace(/^@/, '');
  return useQuery({
    queryKey: usernameKeys.availability(asked),
    queryFn: ({ signal }) =>
      client.call(checkUsernameAvailability, { query: { username: asked } }, { signal }),
    enabled: asked.length >= MIN_LENGTH,
    // The answer is about a moment: somebody else can claim the handle between the check and the
    // claim, and the claim is what decides. Holding a stale "available" would be a promise.
    staleTime: 0,
    retry: false,
  });
}

/**
 * The first claim. Invalidates the account read and every passport, because this is the thing that
 * gives the account a passport URL at all — before it, `/passports/:slug` has no slug to resolve.
 */
export function useClaimUsername() {
  const client = useApiClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: { username: string }) => client.call(claimUsername, { body }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: accountKeys.me });
      void queryClient.invalidateQueries({ queryKey: passportKeys.all });
      void queryClient.invalidateQueries({ queryKey: usernameKeys.all });
    },
  });
}

/** §6.4's change: a new handle and the reason, which the platform requires and the trail keeps. */
export function useChangeUsername() {
  const client = useApiClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: { username: string; reason: string }) => client.call(changeUsername, { body }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: accountKeys.me });
      void queryClient.invalidateQueries({ queryKey: passportKeys.all });
      void queryClient.invalidateQueries({ queryKey: usernameKeys.all });
    },
  });
}

/** Every handle this account has held, newest first, for the change screen's "you have used". */
export function useUsernameHistory(page = 1, limit = 10) {
  const client = useApiClient();
  return useQuery({
    queryKey: [...usernameKeys.history, page, limit] as const,
    queryFn: ({ signal }) => client.call(listUsernameHistory, { query: { page, limit } }, { signal }),
  });
}
