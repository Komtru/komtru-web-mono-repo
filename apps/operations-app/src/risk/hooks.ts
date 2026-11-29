'use client';

// The queries and mutations behind the TrustOps risk screens (F-052). A decision, won or lost, marks the
// queue, the case, the watchlists and the universal cases stale, so the reviewer sees the case change state at
// once and everyone else's list catches up within the minute.
import {
  addWatchlistEntry,
  approveRiskRestriction,
  approveWatchlistEntry,
  getRiskReview,
  liftRiskRestriction,
  listComplianceHits,
  listRiskReviews,
  listWatchlist,
  openRiskReview,
  rejectRiskRestriction,
  rejectWatchlistEntry,
  removeWatchlistEntry,
  resolveRiskReview,
  restrictFromRiskReview,
  takeRiskReview,
  type RestrictionType,
  type Resolution,
  type ReviewCounts,
  type ReviewItem,
  type ReviewView,
  type RiskCategory,
  type ScreeningHit,
  type WatchlistEffect,
  type WatchlistItem,
  type WatchlistKind,
} from '@komtru/api-client';
import { useApiClient } from '@komtru/app-kit/react';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { casesKeys, REFRESH_MS } from '../cases/hooks';
import type { PagedResult } from '../identity/hooks';

const PAGE = 50;

export const riskKeys = {
  all: ['risk'] as const,
  queue: (view: ReviewView) => ['risk', 'queue', view] as const,
  item: (id: string) => ['risk', 'item', id] as const,
  watchlist: (kind: WatchlistKind) => ['risk', 'watchlist', kind] as const,
  compliance: ['risk', 'compliance'] as const,
};

interface Page<T> {
  items: T[];
  page: number;
  limit: number;
  total: number;
}

const nextPage = <T>(last: Page<T>): number | undefined =>
  last.page * last.limit < last.total ? last.page + 1 : undefined;

function resultOf<T, P extends Page<T>>(query: {
  data: { pages: P[] } | undefined;
  hasNextPage: boolean;
  fetchNextPage: () => Promise<unknown>;
  isFetchingNextPage: boolean;
  isPending: boolean;
  isError: boolean;
  refetch: () => Promise<unknown>;
}): PagedResult<T> {
  return {
    rows: query.data?.pages.flatMap((page) => page.items) ?? [],
    hasMore: query.hasNextPage,
    loadMore: () => void query.fetchNextPage(),
    loadingMore: query.isFetchingNextPage,
    loading: query.isPending,
    failed: query.isError && query.data === undefined,
    retry: () => void query.refetch(),
  };
}

/** OP-17. The tab counts ride on every page of the queue, so the first page's are the ones shown. */
export function useRiskQueue(
  view: ReviewView,
  enabled: boolean,
): PagedResult<ReviewItem> & { counts: ReviewCounts | undefined } {
  const client = useApiClient();
  const query = useInfiniteQuery({
    queryKey: riskKeys.queue(view),
    initialPageParam: 1,
    enabled,
    queryFn: ({ pageParam, signal }) =>
      client.call(listRiskReviews, { query: { view, page: pageParam, limit: PAGE } }, { signal }),
    getNextPageParam: nextPage,
    refetchInterval: REFRESH_MS,
  });
  return { ...resultOf<ReviewItem, Page<ReviewItem>>(query), counts: query.data?.pages[0]?.counts };
}

export function useRiskReview(id: string, enabled: boolean) {
  const client = useApiClient();
  return useQuery({
    queryKey: riskKeys.item(id),
    enabled,
    queryFn: ({ signal }) => client.call(getRiskReview, { params: { id } }, { signal }),
    retry: false,
    refetchInterval: REFRESH_MS,
  });
}

export function useWatchlist(
  kind: WatchlistKind,
  enabled: boolean,
): PagedResult<WatchlistItem> & { counts: Record<WatchlistKind, number> | undefined } {
  const client = useApiClient();
  const query = useInfiniteQuery({
    queryKey: riskKeys.watchlist(kind),
    initialPageParam: 1,
    enabled,
    queryFn: ({ pageParam, signal }) =>
      client.call(listWatchlist, { query: { kind, page: pageParam, limit: PAGE } }, { signal }),
    getNextPageParam: nextPage,
    refetchInterval: REFRESH_MS,
  });
  return { ...resultOf<WatchlistItem, Page<WatchlistItem>>(query), counts: query.data?.pages[0]?.counts };
}

export function useScreeningHits(enabled: boolean) {
  const client = useApiClient();
  const query = useInfiniteQuery({
    queryKey: riskKeys.compliance,
    initialPageParam: 1,
    enabled,
    queryFn: ({ pageParam, signal }) =>
      client.call(listComplianceHits, { query: { page: pageParam, limit: PAGE } }, { signal }),
    getNextPageParam: nextPage,
  });
  return {
    ...resultOf<ScreeningHit, Page<ScreeningHit>>(query),
    notYetAvailable: query.data?.pages[0]?.notYetAvailable ?? [],
  };
}

export function useRiskAction<Vars, Output>(
  run: (client: ReturnType<typeof useApiClient>, vars: Vars) => Promise<Output>,
) {
  const client = useApiClient();
  const queries = useQueryClient();
  return useMutation({
    mutationFn: (vars: Vars) => run(client, vars),
    onSettled: () =>
      Promise.all([
        queries.invalidateQueries({ queryKey: riskKeys.all }),
        queries.invalidateQueries({ queryKey: casesKeys.all }),
      ]),
  });
}

type Client = ReturnType<typeof useApiClient>;

export const riskCalls = {
  open: (client: Client, vars: { subject: string; category: RiskCategory; reason: string }) =>
    client.call(openRiskReview, { body: vars }),
  take: (client: Client, id: string) => client.call(takeRiskReview, { params: { id }, body: {} }),
  resolve: (client: Client, vars: { id: string; outcome: Resolution; reason: string }) =>
    client.call(resolveRiskReview, {
      params: { id: vars.id },
      body: { outcome: vars.outcome, reason: vars.reason },
    }),
  restrict: (
    client: Client,
    vars: { id: string; type: RestrictionType; hours: number | null; reason: string },
  ) =>
    client.call(restrictFromRiskReview, {
      params: { id: vars.id },
      body: { type: vars.type, hours: vars.hours, reason: vars.reason },
    }),
  decideRestriction: (
    client: Client,
    vars: { id: string; action: 'approve' | 'reject' | 'lift'; reason: string },
  ) => {
    const endpoint = {
      approve: approveRiskRestriction,
      reject: rejectRiskRestriction,
      lift: liftRiskRestriction,
    }[vars.action];
    return client.call(endpoint, { params: { id: vars.id }, body: { reason: vars.reason } });
  },
  addEntry: (
    client: Client,
    vars: {
      kind: WatchlistKind;
      value: string;
      effect: WatchlistEffect;
      reason: string;
      expiresInDays: number;
    },
  ) => client.call(addWatchlistEntry, { body: vars }),
  decideEntry: (
    client: Client,
    vars: { id: string; action: 'approve' | 'reject' | 'remove'; reason: string },
  ) => {
    const endpoint = {
      approve: approveWatchlistEntry,
      reject: rejectWatchlistEntry,
      remove: removeWatchlistEntry,
    }[vars.action];
    return client.call(endpoint, { params: { id: vars.id }, body: { reason: vars.reason } });
  },
};
