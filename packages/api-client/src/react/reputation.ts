'use client';

// The Trust Passport and I4's block and report (T-114, over T-102's routes). A passport is public and is read with
// no session; the signed-in person's own is `me`. Nothing here computes a rate or an average: the platform sends
// them, and `null` means "not known yet".
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { nextPageParam } from '../pagination.js';
import {
  blockUser,
  getMyPassport,
  getPassport,
  getRelationship,
  getTradeRating,
  listMyRatings,
  listPassportRatings,
  rateTrade,
  reportUser,
  respondToRating,
  unblockUser,
  type ReportReason,
} from '../reputation.js';
import { useApiClient } from './client-context.js';

const RATINGS_PAGE = 10;

export const passportKeys = {
  all: ['passports'] as const,
  one: (slug: string) => ['passports', 'one', slug] as const,
  ratings: (slug: string) => ['passports', 'ratings', slug] as const,
  relationship: (slug: string) => ['passports', 'relationship', slug] as const,
  mine: ['me', 'passport'] as const,
  myRatings: ['me', 'passport', 'ratings'] as const,
};

export function usePassport(slug: string) {
  const client = useApiClient();
  return useQuery({
    queryKey: passportKeys.one(slug),
    queryFn: ({ signal }) => client.call(getPassport, { params: { slug } }, { signal }),
    // A passport that is not there stays not there: asking again at once only repeats the 404.
    retry: false,
  });
}

export function usePassportRatings(slug: string) {
  const client = useApiClient();
  return useInfiniteQuery({
    queryKey: passportKeys.ratings(slug),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: nextPageParam,
    queryFn: ({ pageParam, signal }) =>
      client.call(
        listPassportRatings,
        {
          params: { slug },
          query: { limit: RATINGS_PAGE, ...(pageParam === undefined ? {} : { cursor: pageParam }) },
        },
        { signal },
      ),
  });
}

/** Customer-6. */
export function useMyPassport() {
  const client = useApiClient();
  return useQuery({
    queryKey: passportKeys.mine,
    queryFn: ({ signal }) => client.call(getMyPassport, {}, { signal }),
  });
}

export function useMyRatings() {
  const client = useApiClient();
  return useInfiniteQuery({
    queryKey: passportKeys.myRatings,
    initialPageParam: undefined as string | undefined,
    getNextPageParam: nextPageParam,
    queryFn: ({ pageParam, signal }) =>
      client.call(
        listMyRatings,
        { query: { limit: RATINGS_PAGE, ...(pageParam === undefined ? {} : { cursor: pageParam }) } },
        { signal },
      ),
  });
}

export function useRelationship(slug: string) {
  const client = useApiClient();
  return useQuery({
    queryKey: passportKeys.relationship(slug),
    queryFn: ({ signal }) => client.call(getRelationship, { params: { slug } }, { signal }),
    retry: false,
  });
}

export function useBlockUser(slug: string) {
  const client = useApiClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => client.call(blockUser, { params: { slug } }),
    onSuccess: (answer) => queryClient.setQueryData(passportKeys.relationship(slug), answer),
  });
}

export function useUnblockUser(slug: string) {
  const client = useApiClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => client.call(unblockUser, { params: { slug } }),
    onSuccess: (answer) => queryClient.setQueryData(passportKeys.relationship(slug), answer),
  });
}

export function useReportUser(slug: string) {
  const client = useApiClient();
  return useMutation({
    mutationFn: (body: { reason: ReportReason; details?: string | null }) =>
      client.call(reportUser, { params: { slug }, body }),
  });
}

// ---------------------------------------------------------------------------
// F-038's writes. `tradeRatingKey` is what makes the entry point on a completed trade appear and
// disappear: it is invalidated by a rating, so the trade stops offering what has been done.
// ---------------------------------------------------------------------------

export const tradeRatingKey = (tradeId: string) => ['trades', tradeId, 'rating'] as const;

/**
 * Whether this completed trade still offers the rating, and until when. Not retried on a refusal: a trade
 * that is not this person's, or not there, answers the same way on the second ask.
 */
export function useTradeRating(tradeId: string) {
  const client = useApiClient();
  return useQuery({
    queryKey: tradeRatingKey(tradeId),
    queryFn: ({ signal }) => client.call(getTradeRating, { params: { id: tradeId } }, { signal }),
    retry: false,
  });
}

/** AC5 and SR1. The ratings the other party shows, and this trade's own offer, are both stale afterwards. */
export function useRateTrade(tradeId: string) {
  const client = useApiClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: { stars: number; comment?: string | null }) =>
      client.call(rateTrade, { params: { id: tradeId }, body }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: tradeRatingKey(tradeId) });
      void queryClient.invalidateQueries({ queryKey: passportKeys.all });
    },
  });
}

/** SR2. One response per rating, and the platform is what enforces it; a second answers 409. */
export function useRespondToRating(ratingId: string, tradeId?: string) {
  const client = useApiClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: { body: string }) => client.call(respondToRating, { params: { id: ratingId }, body }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: passportKeys.myRatings });
      if (tradeId !== undefined) {
        void queryClient.invalidateQueries({ queryKey: tradeRatingKey(tradeId) });
      }
    },
  });
}
