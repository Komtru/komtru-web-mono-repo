'use client';

// The queries and mutations behind the TrustOps dispute screens (F-035). A decision, won or lost, marks
// the queue, the case, the settlements list and the universal cases stale, so the reviewer sees the
// case leave "Needs a decision" and the money appear at once.
import {
  assignDispute,
  decideDispute,
  decideDisputeAppeal,
  getDisputeSettlementSummary,
  getStaffDispute,
  listDisputeQueue,
  listDisputeSettlements,
  type DecisionOutcome,
  type ReviewerQueueView,
  type SettlementRow,
  type StaffQueueRow,
} from '@komtru/api-client';
import { useApiClient } from '@komtru/app-kit/react';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { casesKeys, REFRESH_MS } from '../cases/hooks';
import type { PagedResult } from '../identity/hooks';

const PAGE = 20;

export const disputeKeys = {
  all: ['disputes'] as const,
  queue: (view: ReviewerQueueView) => ['disputes', 'queue', view] as const,
  item: (id: string) => ['disputes', 'item', id] as const,
  settlements: ['disputes', 'settlements'] as const,
  summary: ['disputes', 'settlements', 'summary'] as const,
};

function usePaged<T>(
  key: readonly unknown[],
  enabled: boolean,
  fetch: (
    cursor: string | undefined,
    signal: AbortSignal,
  ) => Promise<{ items: T[]; nextCursor: string | null }>,
): PagedResult<T> {
  const query = useInfiniteQuery({
    queryKey: key,
    enabled,
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam, signal }) => fetch(pageParam, signal),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    refetchInterval: REFRESH_MS,
  });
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

export function useDisputeQueue(view: ReviewerQueueView, enabled: boolean): PagedResult<StaffQueueRow> {
  const client = useApiClient();
  return usePaged(disputeKeys.queue(view), enabled, (cursor, signal) =>
    client.call(
      listDisputeQueue,
      { query: { view, limit: PAGE, ...(cursor === undefined ? {} : { cursor }) } },
      { signal },
    ),
  );
}

export function useSettlements(enabled: boolean): PagedResult<SettlementRow> {
  const client = useApiClient();
  return usePaged(disputeKeys.settlements, enabled, (cursor, signal) =>
    client.call(
      listDisputeSettlements,
      { query: { limit: PAGE, ...(cursor === undefined ? {} : { cursor }) } },
      { signal },
    ),
  );
}

export function useSettlementSummary(enabled: boolean) {
  const client = useApiClient();
  return useQuery({
    queryKey: disputeKeys.summary,
    enabled,
    queryFn: ({ signal }) => client.call(getDisputeSettlementSummary, {}, { signal }),
    refetchInterval: REFRESH_MS,
    retry: false,
  });
}

export function useStaffDispute(id: string, enabled: boolean) {
  const client = useApiClient();
  return useQuery({
    queryKey: disputeKeys.item(id),
    enabled,
    queryFn: ({ signal }) => client.call(getStaffDispute, { params: { id } }, { signal }),
    retry: false,
    refetchInterval: REFRESH_MS,
  });
}

type Client = ReturnType<typeof useApiClient>;

export function useDisputeAction<Vars, Output>(run: (client: Client, vars: Vars) => Promise<Output>) {
  const client = useApiClient();
  const queries = useQueryClient();
  return useMutation({
    mutationFn: (vars: Vars) => run(client, vars),
    onSettled: () =>
      Promise.all([
        queries.invalidateQueries({ queryKey: disputeKeys.all }),
        queries.invalidateQueries({ queryKey: casesKeys.all }),
      ]),
  });
}

export const disputeCalls = {
  decide: (
    client: Client,
    vars: {
      id: string;
      outcome: DecisionOutcome;
      toBuyerMinor: bigint;
      toSellerMinor: bigint;
      rationale: string;
    },
  ) =>
    client.call(decideDispute, {
      params: { id: vars.id },
      body: {
        outcome: vars.outcome,
        amountToBuyerMinor: vars.toBuyerMinor.toString(),
        amountToSellerMinor: vars.toSellerMinor.toString(),
        rationale: vars.rationale,
      },
    }),
  uphold: (client: Client, vars: { id: string; rationale: string }) =>
    client.call(decideDisputeAppeal, {
      params: { id: vars.id },
      body: { appealOutcome: 'UPHOLD', rationale: vars.rationale },
    }),
  takeAppeal: (client: Client, vars: { id: string; reviewerId: string }) =>
    client.call(assignDispute, { params: { id: vars.id }, body: { reviewerId: vars.reviewerId } }),
};
