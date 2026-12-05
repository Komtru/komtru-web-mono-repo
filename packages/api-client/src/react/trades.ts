'use client';

// The proposal screens' queries and mutations (T-061). Every mutation answers with the trade as it now
// stands, so it is written into the cache under the trade's own key: the screen that sent the answer
// and the one it navigates to read the same copy, with no refetch in between.
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ApiClient } from '../client.js';
import type { EndpointInput } from '../contracts.js';
import {
  acceptTrade,
  cancelTrade,
  claimTrade,
  counterTrade,
  createTrade,
  declineTrade,
  getDeliveryDeadline,
  acceptInspection,
  acceptInspectionExtension,
  declineInspectionExtension,
  getInspection,
  getTrade,
  requestInspectionExtension,
  listTradeActivity,
  listTradeTermsVersions,
  listTrades,
  previewTrade,
  sendTrade,
  type TradeView,
} from '../trades.js';
import {
  acceptDeliveryExtension,
  confirmDelivery,
  declineDeliveryExtension,
  getParkHandover,
  getShipOptions,
  reportDelivered,
  requestDeliveryExtension,
  shipSelfArranged,
  shipViaCompany,
  shipViaPark,
} from '../fulfilment.js';
import { getFile } from '../files.js';
import { ProblemError } from '../problems.js';
import { nextPageParam } from '../pagination.js';
import type { TradeListState } from '@komtru/shared-types';
import { getTradeStandardVersion, listTradeStandards, type TradeStandard } from '../standards.js';
import { useApiClient } from './client-context.js';

export const tradeKeys = {
  all: ['trades'] as const,
  one: (id: string) => ['trades', id] as const,
  standards: ['trade-standards'] as const,
  list: (state: TradeListState) => ['trades', 'list', state] as const,
  /** Everything read about one trade sits under `one(id)`, so one invalidation refetches all of it. */
  activity: (id: string) => ['trades', id, 'activity'] as const,
  termsVersions: (id: string) => ['trades', id, 'terms-versions'] as const,
  deliveryDeadline: (id: string) => ['trades', id, 'delivery-deadline'] as const,
  inspection: (id: string) => ['trades', id, 'inspection'] as const,
  shipOptions: (id: string) => ['trades', id, 'ship-options'] as const,
  parkHandover: (id: string) => ['trades', id, 'park-handover'] as const,
};

export const tradeQueryOptions = (client: ApiClient, id: string) => ({
  queryKey: tradeKeys.one(id),
  queryFn: ({ signal }: { signal: AbortSignal }): Promise<TradeView> =>
    client.call(getTrade, { params: { id } }, { signal }),
});

/** One trade, as the signed-in person sees it. */
export function useTrade(id: string) {
  const client = useApiClient();
  return useQuery(tradeQueryOptions(client, id));
}

/** Every category's current standard. A handful of rows, so one page holds them all. */
export async function fetchAllTradeStandards(
  client: ApiClient,
  signal?: AbortSignal,
): Promise<TradeStandard[]> {
  const options = signal ? { signal } : {};
  const first = await client.call(listTradeStandards, { query: { page: 1, limit: 100 } }, options);
  return first.items;
}

export function useTradeStandards() {
  const client = useApiClient();
  return useQuery({
    queryKey: tradeKeys.standards,
    queryFn: ({ signal }) => fetchAllTradeStandards(client, signal),
    staleTime: 5 * 60 * 1000,
  });
}

export const usePreviewTrade = () => {
  const client = useApiClient();
  return useMutation({
    mutationFn: (body: EndpointInput<typeof previewTrade>['body']) => client.call(previewTrade, { body }),
  });
};

function useTradeMutation<TVariables>(
  call: (client: ApiClient, variables: TVariables) => Promise<TradeView>,
) {
  const client = useApiClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (variables: TVariables) => call(client, variables),
    onSuccess: (trade) => {
      queryClient.setQueryData(tradeKeys.one(trade.id), trade);
      // A counter adds a version and an acceptance fixes which one is current, so the set of versions a
      // comparison is drawn from is out of date after any of these.
      void queryClient.invalidateQueries({ queryKey: tradeKeys.termsVersions(trade.id) });
      // The trade moved, so every cached list of trades is out of date.
      void queryClient.invalidateQueries({ queryKey: ['trades', 'list'] });
    },
  });
}

export const useCreateTrade = () =>
  useTradeMutation((client, body: EndpointInput<typeof createTrade>['body']) =>
    client.call(createTrade, { body }),
  );

export const useSendTrade = () =>
  useTradeMutation((client, { id, ...body }: { id: string } & EndpointInput<typeof sendTrade>['body']) =>
    client.call(sendTrade, { params: { id }, body }),
  );

export const useCounterTrade = () =>
  useTradeMutation((client, { id, ...body }: { id: string } & EndpointInput<typeof counterTrade>['body']) =>
    client.call(counterTrade, { params: { id }, body }),
  );

export const useAcceptTrade = () =>
  useTradeMutation((client, { id, ...body }: { id: string } & EndpointInput<typeof acceptTrade>['body']) =>
    client.call(acceptTrade, { params: { id }, body }),
  );

export const useDeclineTrade = () =>
  useTradeMutation((client, { id, reason }: { id: string; reason: string }) =>
    client.call(declineTrade, { params: { id }, body: { reason } }),
  );

export const useCancelTrade = () =>
  useTradeMutation((client, { id, reason }: { id: string; reason?: string }) =>
    client.call(cancelTrade, { params: { id }, body: reason === undefined ? {} : { reason } }),
  );

export const useClaimTrade = () =>
  useTradeMutation((client, id: string) => client.call(claimTrade, { params: { id } }));

/**
 * The ways the seller can ship (X2), as the platform computed them. A 409 is the dispatch guard (X1): the trade
 * is not funded, or has gone on already. A screen decides X1 from the trade's status, not from this error: the
 * client repeats an idempotent call that met a 409, so the answer would arrive late.
 */
export function useShipOptions(id: string, enabled = true) {
  const client = useApiClient();
  return useQuery({
    queryKey: tradeKeys.shipOptions(id),
    queryFn: ({ signal }) => client.call(getShipOptions, { params: { id } }, { signal }),
    enabled,
    retry: false,
  });
}

/**
 * Marks the trade shipped with the seller's own arrangement; the trade it answers with is written to the cache.
 * The ship options are gone once it has shipped, and the activity feed has a new row.
 */
export function useShipSelfArranged() {
  const client = useApiClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...body }: { id: string } & EndpointInput<typeof shipSelfArranged>['body']) =>
      client.call(shipSelfArranged, { params: { id }, body }),
    onSuccess: (trade) => {
      queryClient.setQueryData(tradeKeys.one(trade.id), trade);
      queryClient.removeQueries({ queryKey: tradeKeys.shipOptions(trade.id) });
      void queryClient.invalidateQueries({ queryKey: tradeKeys.activity(trade.id) });
      void queryClient.invalidateQueries({ queryKey: ['trades', 'list'] });
    },
  });
}

/**
 * Ships the trade through a Park hub (X2).
 *
 * The answer is the parcel and the seller's own drop-off PIN, not a trade: the trade stays funded until a hub
 * agent logs the parcel in, so the trade itself is refetched rather than written from here. Retrying with the
 * same key answers with the same parcel and the same PIN.
 */
export function useShipViaPark() {
  const client = useApiClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...body }: { id: string } & EndpointInput<typeof shipViaPark>['body']) =>
      client.call(shipViaPark, { params: { id }, body }),
    onSuccess: (_result, variables) => {
      void queryClient.invalidateQueries({ queryKey: tradeKeys.one(variables.id) });
    },
  });
}

/**
 * Asks one of the listed logistics companies to come for the item (X3, T-087).
 *
 * The answer is the trade — **still FUNDED** — and the package the company now has to accept or
 * refuse: asking is not shipping, and the trade only moves when a courier really has the item.
 * Both the trade and the ship options are refetched, the options because they carry the request
 * that has just come into being and a screen reloaded without it would offer the choice again.
 */
export function useShipViaCompany() {
  const client = useApiClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, companyId }: { id: string; companyId: string }) =>
      client.call(shipViaCompany, { params: { id }, body: { companyId } }),
    onSuccess: (_result, variables) => {
      void queryClient.invalidateQueries({ queryKey: tradeKeys.one(variables.id) });
      void queryClient.invalidateQueries({ queryKey: tradeKeys.shipOptions(variables.id) });
    },
  });
}

/**
 * Your own hub and your own handover PIN on a trade going through Park (AB1, AB2).
 *
 * 404 on a trade that is not going through Park, which is a settled answer rather than a failure to retry, so
 * the query does not retry and a screen reads `isError` as "this trade has no parcel".
 */
export function useParkHandover(id: string, enabled = true) {
  const client = useApiClient();
  return useQuery({
    queryKey: tradeKeys.parkHandover(id),
    queryFn: ({ signal }) => client.call(getParkHandover, { params: { id } }, { signal }),
    enabled,
    retry: false,
  });
}

/** The seller reports the item delivered; the buyer is asked to confirm. */
export const useReportDelivered = () =>
  useTradeMutation((client, id: string) => client.call(reportDelivered, { params: { id } }));

/** The buyer says they have it; inspection starts. The trade it answers with is written to the cache. */
export const useConfirmDelivery = () =>
  useTradeMutation((client, id: string) => client.call(confirmDelivery, { params: { id } }));

/** Z5: confirm the item and release the payment. The acknowledgement is part of the call, never defaulted. */
export const useAcceptInspection = () =>
  useTradeMutation((client, id: string) =>
    client.call(acceptInspection, { params: { id }, body: { acknowledged: true } }),
  );

/** An answer about more time changes what the inspection and deadline reads say, not the trade's status. */
function useTimeMutation<TVariables extends { id: string }, TAnswer>(
  call: (client: ApiClient, variables: TVariables) => Promise<TAnswer>,
) {
  const client = useApiClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (variables: TVariables) => call(client, variables),
    onSuccess: (_answer, { id }) => {
      void queryClient.invalidateQueries({ queryKey: tradeKeys.inspection(id) });
      void queryClient.invalidateQueries({ queryKey: tradeKeys.deliveryDeadline(id) });
      void queryClient.invalidateQueries({ queryKey: tradeKeys.activity(id) });
      void queryClient.invalidateQueries({ queryKey: tradeKeys.one(id), exact: true });
    },
  });
}

/** BEI1 */
export const useRequestInspectionExtension = () =>
  useTimeMutation(
    (client, { id, ...body }: { id: string } & EndpointInput<typeof requestInspectionExtension>['body']) =>
      client.call(requestInspectionExtension, { params: { id }, body }),
  );

/** BEI2 */
export const useRespondToInspectionExtension = () =>
  useTimeMutation(
    (
      client,
      { id, requestId, decision }: { id: string; requestId: string; decision: 'ACCEPT' | 'DECLINE' },
    ) =>
      client.call(decision === 'ACCEPT' ? acceptInspectionExtension : declineInspectionExtension, {
        params: { id, requestId },
      }),
  );

/** DE1 */
export const useRequestDeliveryExtension = () =>
  useTimeMutation(
    (client, { id, ...body }: { id: string } & EndpointInput<typeof requestDeliveryExtension>['body']) =>
      client.call(requestDeliveryExtension, { params: { id }, body }),
  );

/** DE2 */
export const useRespondToDeliveryExtension = () =>
  useTimeMutation(
    (
      client,
      { id, requestId, decision }: { id: string; requestId: string; decision: 'ACCEPT' | 'DECLINE' },
    ) =>
      client.call(decision === 'ACCEPT' ? acceptDeliveryExtension : declineDeliveryExtension, {
        params: { id, requestId },
      }),
  );

/**
 * A file the person may see, as a short-lived signed URL. Not kept past the minutes it is good for, and not
 * refetched on focus: a photo that is already on screen should not flicker.
 */
export function useFileUrl(fileId: string | undefined) {
  const client = useApiClient();
  return useQuery({
    queryKey: ['files', fileId] as const,
    queryFn: ({ signal }) => client.call(getFile, { params: { id: fileId as string } }, { signal }),
    enabled: fileId !== undefined,
    staleTime: 4 * 60 * 1000,
    refetchOnWindowFocus: false,
  });
}

const LIST_PAGE = 20;

/**
 * The caller's trades, a page at a time. The cursor goes back to the server exactly as it came. A 422 on
 * a cursor means it no longer fits the filter, so the list is reset to page one once; the same cursor is
 * never sent twice.
 */
export function useTradeList(state: TradeListState = 'ALL') {
  const client = useApiClient();
  const queryClient = useQueryClient();
  return useInfiniteQuery({
    queryKey: tradeKeys.list(state),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: nextPageParam,
    queryFn: async ({ pageParam, signal }) => {
      try {
        return await client.call(
          listTrades,
          { query: { state, limit: LIST_PAGE, ...(pageParam === undefined ? {} : { cursor: pageParam }) } },
          { signal },
        );
      } catch (error) {
        if (pageParam !== undefined && error instanceof ProblemError && error.status === 422) {
          void queryClient.resetQueries({ queryKey: tradeKeys.list(state) });
        }
        throw error;
      }
    },
  });
}

/**
 * The standard a trade froze, by the id on the trade. Idle for a trade with no standard. A version
 * never changes, so it is cached for good; a failure to read it is a real error for the screen to show,
 * never a reason to lower what the trade asks for.
 */
export function usePinnedStandard(versionId: string | null | undefined) {
  const client = useApiClient();
  return useQuery({
    queryKey: ['trade-standard-version', versionId ?? ''] as const,
    queryFn: ({ signal }) =>
      client.call(getTradeStandardVersion, { params: { id: versionId ?? '' } }, { signal }),
    enabled: versionId !== null && versionId !== undefined,
    staleTime: Infinity,
  });
}

const ACTIVITY_PAGE = 20;

/**
 * A trade's history, newest first, a page at a time. Like the list, the cursor goes back exactly as it came,
 * and a 422 on one resets the feed to its first page once instead of resending it.
 */
export function useTradeActivity(id: string) {
  const client = useApiClient();
  const queryClient = useQueryClient();
  return useInfiniteQuery({
    queryKey: tradeKeys.activity(id),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: nextPageParam,
    queryFn: async ({ pageParam, signal }) => {
      try {
        return await client.call(
          listTradeActivity,
          {
            params: { id },
            query: { limit: ACTIVITY_PAGE, ...(pageParam === undefined ? {} : { cursor: pageParam }) },
          },
          { signal },
        );
      } catch (error) {
        if (pageParam !== undefined && error instanceof ProblemError && error.status === 422) {
          void queryClient.resetQueries({ queryKey: tradeKeys.activity(id) });
        }
        throw error;
      }
    },
  });
}

const VERSIONS_PAGE = 20;

/**
 * O2: every version of this trade's terms, newest first. A trade with no terms yet (a draft that has not been
 * written) asks for nothing. The versions of a trade are immutable, but the SET of them grows with each
 * counter-proposal, so this is invalidated with the trade rather than cached for good.
 */
export function useTradeTermsVersions(id: string, enabled = true) {
  const client = useApiClient();
  const queryClient = useQueryClient();
  return useInfiniteQuery({
    queryKey: tradeKeys.termsVersions(id),
    enabled,
    initialPageParam: undefined as string | undefined,
    getNextPageParam: nextPageParam,
    queryFn: async ({ pageParam, signal }) => {
      try {
        return await client.call(
          listTradeTermsVersions,
          {
            params: { id },
            query: { limit: VERSIONS_PAGE, ...(pageParam === undefined ? {} : { cursor: pageParam }) },
          },
          { signal },
        );
      } catch (error) {
        // A cursor minted for another trade, or mangled: start again from the newest version once.
        if (pageParam !== undefined && error instanceof ProblemError && error.status === 422) {
          void queryClient.resetQueries({ queryKey: tradeKeys.termsVersions(id) });
        }
        throw error;
      }
    },
  });
}

/** The delivery deadline, once the trade is funded and until it is delivered. Idle otherwise. */
export function useDeliveryDeadline(id: string, enabled: boolean) {
  const client = useApiClient();
  return useQuery({
    queryKey: tradeKeys.deliveryDeadline(id),
    queryFn: ({ signal }) => client.call(getDeliveryDeadline, { params: { id } }, { signal }),
    enabled,
  });
}

/** The inspection window and the delivery evidence. Idle until the trade is somewhere it applies. */
export function useInspection(id: string, enabled: boolean) {
  const client = useApiClient();
  return useQuery({
    queryKey: tradeKeys.inspection(id),
    queryFn: ({ signal }) => client.call(getInspection, { params: { id } }, { signal }),
    enabled,
  });
}
