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
  listMyRatings,
  listPassportRatings,
  reportUser,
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
