'use client';

// The reads and the four writes behind the package screens. Every call is the portal's own: the
// backend derives the company from the session, and `listLogisticsPackages`' query is a *strict*
// object, so a client that tried to name one would be refused rather than quietly ignored. Nothing
// here names a company, and nothing may.
import {
  acceptLogisticsPackage,
  advanceLogisticsPackage,
  createIdempotencyKey,
  deliverLogisticsPackage,
  getLogisticsPackage,
  listLogisticsPackages,
  ProblemError,
  rejectLogisticsPackage,
  revealLogisticsPackageContact,
  type ApiClient,
  type LogisticsPackageDetail,
} from '@komtru/api-client';
import { useApiClient } from '@komtru/app-kit/react';
import type { PackageAdvanceTarget, PackageContact, PackageContactStep } from '@komtru/shared-types';
import { useMutation, useQuery, useQueryClient, type UseMutationResult } from '@tanstack/react-query';
import { useRef } from 'react';
import type { StatusFilter } from './pipeline';

/** A courier's live board is tens of rows, not thousands; one page of the backend's maximum holds it. */
const LIMIT = 100;

export const packageKeys = {
  all: ['logistics', 'packages'] as const,
  lists: ['logistics', 'packages', 'list'] as const,
  list: (status: StatusFilter) => ['logistics', 'packages', 'list', status] as const,
  one: (id: string) => ['logistics', 'packages', 'detail', id] as const,
};

export function usePackageList(status: StatusFilter) {
  const client = useApiClient();
  return useQuery({
    queryKey: packageKeys.list(status),
    queryFn: () =>
      client.call(listLogisticsPackages, {
        query: { limit: LIMIT, ...(status === 'ALL' ? {} : { status }) },
      }),
  });
}

export function usePackageDetail(id: string) {
  const client = useApiClient();
  return useQuery({
    queryKey: packageKeys.one(id),
    queryFn: () => client.call(getLogisticsPackage, { params: { id } }),
  });
}

/** One thing a person meant to do. The body is part of it: a different reason is a different intent. */
export type PackageIntent =
  | { action: 'accept' }
  | { action: 'reject'; reason: string }
  | { action: 'advance'; to: PackageAdvanceTarget; trackingNumber?: string }
  | { action: 'deliver' };

const send = (
  client: ApiClient,
  id: string,
  intent: PackageIntent,
  idempotencyKey: string,
): Promise<LogisticsPackageDetail> => {
  const params = { id };
  switch (intent.action) {
    case 'accept':
      return client.call(acceptLogisticsPackage, { params }, { idempotencyKey });
    case 'reject':
      return client.call(
        rejectLogisticsPackage,
        { params, body: { reason: intent.reason } },
        { idempotencyKey },
      );
    case 'deliver':
      return client.call(deliverLogisticsPackage, { params }, { idempotencyKey });
    default:
      return client.call(
        advanceLogisticsPackage,
        {
          params,
          body: {
            to: intent.to,
            ...(intent.trackingNumber === undefined ? {} : { trackingNumber: intent.trackingNumber }),
          },
        },
        { idempotencyKey },
      );
  }
};

/**
 * True when the platform gave a **definitive** answer to this attempt: a 4xx that is not a "come
 * back later". Anything else — a dropped connection, a timeout, a 5xx, a 429 — leaves the client
 * not knowing whether the write happened, and that is exactly what an idempotency key is for.
 */
const answered = (error: unknown): boolean =>
  error instanceof ProblemError &&
  error.status >= 400 &&
  error.status < 500 &&
  error.status !== 408 &&
  error.status !== 429;

/**
 * The four writes, each carrying **one key per user intent**.
 *
 * `@komtru/api-client` mints a key per `call` for a `retryable` endpoint, which covers its own
 * backoff. It does not cover a person: a second tap, or a "try again" after the connection died
 * mid-request, is a second call and would otherwise carry a second key — and the server would then
 * run the handler twice. So the key is held here, in a ref keyed by the intent (the package, the
 * action and its body), for as long as the outcome is unknown:
 *
 *   * it is dropped once the write succeeds — whatever the person does next is a new intent;
 *   * it is dropped on a definitive refusal — the server did nothing, and the person must change
 *     something before trying again, which would be a different intent anyway;
 *   * it is **kept** through a network failure, a timeout, a 5xx or a 429, so the retry the person
 *     makes is the same action and the platform answers with the first result rather than moving
 *     the package twice.
 *
 * Keying by the body as well as the action matters: the backend hashes method, path and body
 * against the stored key, so reusing a key with an edited rejection reason would be refused.
 *
 * A repeat of a stage a package already holds is **not** an error (the backend answers 200 with the
 * package), so no "already done" guard is added here. A double tap is harmless by design.
 */
export function usePackageActions(
  id: string,
): UseMutationResult<LogisticsPackageDetail, unknown, PackageIntent> {
  const client = useApiClient();
  const queries = useQueryClient();
  const keys = useRef<Map<string, string>>(new Map());

  return useMutation<LogisticsPackageDetail, unknown, PackageIntent>({
    mutationFn: async (intent) => {
      const signature = JSON.stringify(intent);
      let key = keys.current.get(signature);
      if (key === undefined) {
        key = createIdempotencyKey();
        keys.current.set(signature, key);
      }
      try {
        const result = await send(client, id, intent, key);
        keys.current.delete(signature);
        return result;
      } catch (error) {
        if (answered(error)) keys.current.delete(signature);
        throw error;
      }
    },
    // Every write answers with the detail, history and all, so the open screen is current without a
    // second read. Only the lists are re-read, because the row may have left the filter it was in.
    onSuccess: (result) => {
      queries.setQueryData(packageKeys.one(id), result);
      void queries.invalidateQueries({ queryKey: packageKeys.lists });
    },
    // A refusal means this screen was wrong about the package — most sharply a 409
    // `INVALID_TRANSITION`, where someone else moved it. Re-read everything so the buttons on screen
    // are the ones the package actually offers now.
    onError: () => {
      void queries.invalidateQueries({ queryKey: packageKeys.all });
    },
  });
}

/**
 * The party's number for the step this package is on (owner decision, 2026-12-05).
 *
 * A mutation rather than a query, and deliberately so on both counts. It is a POST that the backend
 * audits, so it must never be prefetched, retried in the background or refetched on a window
 * focus — a person asked for somebody's phone number, once, and the Trust Trail says so. It is
 * also **not cached**: nothing holds the number across a navigation, and leaving the package and
 * coming back asks again.
 */
export function useRevealContact(id: string): UseMutationResult<PackageContact, unknown, PackageContactStep> {
  const client = useApiClient();
  const queries = useQueryClient();
  return useMutation<PackageContact, unknown, PackageContactStep>({
    mutationFn: (step) => client.call(revealLogisticsPackageContact, { params: { id }, body: { step } }),
    // A refusal means the package is not where this screen thought it was — most sharply
    // CONTACT_NOT_AVAILABLE, where it has moved a stage under the person. Re-read it.
    onError: () => {
      void queries.invalidateQueries({ queryKey: packageKeys.all });
    },
  });
}
