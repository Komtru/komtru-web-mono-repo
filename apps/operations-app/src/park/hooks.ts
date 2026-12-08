'use client';

// The queries and mutations behind the Park screens (T-147). The queue is a numbered-page infinite query,
// refetched once a minute. A decision or a hub action marks the queue, the application, the hubs and the
// universal case stale. A document is signed only when a reviewer presses View.
import {
  approveParkApplication,
  assignParkApplication,
  changeParkPrimaryAgent,
  closeParkHub,
  confirmParkAuthority,
  getParkApplication,
  getParkDocument,
  getParkHub,
  listParkApplications,
  listParkHubs,
  reinstateParkHub,
  rejectParkApplication,
  reopenParkHub,
  requestParkChanges,
  registerParkHub,
  reverifyParkHub,
  saveParkRegistration,
  searchStaffUsers,
  submitParkRegistration,
  suspendParkHub,
  listStates,
  listStateCities,
  type ParkApplicationStatus,
  type ParkChangeItem,
  type ParkDocumentType,
  type ParkHubItem,
  type ParkHubStatus,
  type ParkOperatingState,
  type ParkQueueItem,
  type StaffUserSummary,
} from '@komtru/api-client';
import { useApiClient } from '@komtru/app-kit/react';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { casesKeys, REFRESH_MS } from '../cases/hooks';
import type { PagedResult } from '../identity/hooks';

const PAGE = 50;

export const parkKeys = {
  all: ['park'] as const,
  queue: (status: ParkApplicationStatus | undefined) => ['park', 'queue', status ?? 'open'] as const,
  item: (id: string) => ['park', 'item', id] as const,
  hubs: (status: string, operating: string, q: string) => ['park', 'hubs', status, operating, q] as const,
  hub: (id: string) => ['park', 'hub', id] as const,
};

interface Page<T> {
  items: T[];
  page: number;
  limit: number;
  total: number;
}
const nextPage = <T>(last: Page<T>): number | undefined =>
  last.page * last.limit < last.total ? last.page + 1 : undefined;

function flatten<T>(query: {
  data: { pages: Page<T>[] } | undefined;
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

export function useParkQueue(
  status: ParkApplicationStatus | undefined,
  enabled: boolean,
): PagedResult<ParkQueueItem> {
  const client = useApiClient();
  const query = useInfiniteQuery({
    queryKey: parkKeys.queue(status),
    initialPageParam: 1,
    enabled,
    queryFn: ({ pageParam, signal }) =>
      client.call(
        listParkApplications,
        {
          query: {
            ...(status === undefined ? { show: 'open' as const } : { status, show: 'all' as const }),
            page: pageParam,
            limit: PAGE,
          },
        },
        { signal },
      ),
    getNextPageParam: nextPage,
    refetchInterval: REFRESH_MS,
  });
  return flatten(query);
}

export function useParkApplication(id: string, enabled: boolean) {
  const client = useApiClient();
  return useQuery({
    queryKey: parkKeys.item(id),
    enabled,
    queryFn: ({ signal }) => client.call(getParkApplication, { params: { id } }, { signal }),
    retry: false,
    // No timer: the application carries no signed links, and a page left open must not write to a log.
  });
}

/**
 * One document, signed when `enabled` turns true (a reviewer pressed View) and not before. Every call is a
 * row in the access log, so it never refetches on a timer or on window focus.
 */
export function useParkDocument(id: string, docType: ParkDocumentType, slot: number, enabled: boolean) {
  const client = useApiClient();
  return useQuery({
    queryKey: ['park', 'document', id, docType, slot] as const,
    enabled,
    queryFn: ({ signal }) => client.call(getParkDocument, { params: { id, docType, slot } }, { signal }),
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    refetchInterval: false,
    gcTime: 60_000,
    staleTime: Infinity,
  });
}

export function useParkHubs(
  status: ParkHubStatus | '',
  operating: ParkOperatingState | '',
  q: string,
  enabled: boolean,
): PagedResult<ParkHubItem> {
  const client = useApiClient();
  const query = useInfiniteQuery({
    queryKey: parkKeys.hubs(status, operating, q),
    initialPageParam: 1,
    enabled,
    queryFn: ({ pageParam, signal }) =>
      client.call(
        listParkHubs,
        {
          query: {
            ...(status === '' ? {} : { status }),
            ...(operating === '' ? {} : { operatingState: operating }),
            ...(q.trim() === '' ? {} : { q: q.trim() }),
            page: pageParam,
            limit: PAGE,
          },
        },
        { signal },
      ),
    getNextPageParam: nextPage,
    refetchInterval: REFRESH_MS,
  });
  return flatten(query);
}

export function useParkHub(id: string, enabled: boolean) {
  const client = useApiClient();
  return useQuery({
    queryKey: parkKeys.hub(id),
    enabled,
    queryFn: ({ signal }) => client.call(getParkHub, { params: { id } }, { signal }),
    retry: false,
  });
}

type Client = ReturnType<typeof useApiClient>;

export function useParkAction<Vars, Output>(run: (client: Client, vars: Vars) => Promise<Output>) {
  const client = useApiClient();
  const queries = useQueryClient();
  return useMutation({
    mutationFn: (vars: Vars) => run(client, vars),
    onSettled: () =>
      Promise.all([
        queries.invalidateQueries({ queryKey: parkKeys.all }),
        queries.invalidateQueries({ queryKey: casesKeys.all }),
      ]),
  });
}

interface Decision {
  id: string;
  reason: string;
  policyCitation: string;
}
interface HubAction {
  id: string;
  reason: string;
}

export const parkCalls = {
  assign: (client: Client, id: string) => client.call(assignParkApplication, { params: { id }, body: {} }),
  confirmAuthority: (client: Client, vars: HubAction) =>
    client.call(confirmParkAuthority, { params: { id: vars.id }, body: { reason: vars.reason } }),
  approve: (client: Client, vars: Decision) =>
    client.call(approveParkApplication, {
      params: { id: vars.id },
      body: { reason: vars.reason, policyCitation: vars.policyCitation },
    }),
  reject: (client: Client, vars: Decision) =>
    client.call(rejectParkApplication, {
      params: { id: vars.id },
      body: { reason: vars.reason, policyCitation: vars.policyCitation },
    }),
  requestChanges: (client: Client, vars: Decision & { requested: ParkChangeItem[] }) =>
    client.call(requestParkChanges, {
      params: { id: vars.id },
      body: { reason: vars.reason, policyCitation: vars.policyCitation, requested: vars.requested },
    }),
  suspend: (client: Client, v: HubAction) =>
    client.call(suspendParkHub, { params: { id: v.id }, body: { reason: v.reason } }),
  reinstate: (client: Client, v: HubAction) =>
    client.call(reinstateParkHub, { params: { id: v.id }, body: { reason: v.reason } }),
  close: (client: Client, v: HubAction) =>
    client.call(closeParkHub, { params: { id: v.id }, body: { reason: v.reason } }),
  reopen: (client: Client, v: HubAction) =>
    client.call(reopenParkHub, { params: { id: v.id }, body: { reason: v.reason } }),
  reverify: (client: Client, v: HubAction) =>
    client.call(reverifyParkHub, { params: { id: v.id }, body: { reason: v.reason } }),
  changePrimary: (client: Client, v: HubAction & { newPrimaryUserId: string }) =>
    client.call(changeParkPrimaryAgent, {
      params: { id: v.id },
      body: { reason: v.reason, newPrimaryUserId: v.newPrimaryUserId },
    }),
};

// --- TrustOps-led registration (TO-PA6): the agent, the place, the evidence --------------------

/**
 * Finding the agent a hub is being registered for.
 *
 * `GET /admin/users` matches a HANDLE or a PUBLIC ID and nothing else — not an email, not a name —
 * so a staff member has to have been told which account this is. That is the point: a console that
 * found people by email would be a console for browsing strangers.
 *
 * Not run until there is something to search for, and the answer is kept a short while only: a
 * person's status and level are exactly the things that change while a registration is being filled
 * in, and the approval later reads them fresh anyway.
 */
export function useAgentSearch(q: string, enabled: boolean) {
  const client = useApiClient();
  const term = q.trim();
  return useQuery({
    queryKey: ['park', 'agent-search', term] as const,
    queryFn: () =>
      client.call(searchStaffUsers, {
        query: { q: term, limit: 10, reason: 'Looked up a person to register as a Park hub agent' },
      }),
    enabled: enabled && term.length > 0,
    staleTime: 15_000,
  });
}

export type AgentCandidate = StaffUserSummary;

/** The states a hub can be in, for the place fields. Public data that does not change in a session. */
export function useStates() {
  const client = useApiClient();
  return useQuery({
    queryKey: ['park', 'geo', 'states'] as const,
    queryFn: () => client.call(listStates, { query: { limit: 100 } }),
    staleTime: Infinity,
  });
}

/** The cities of one state. A hub's city must be one the platform already knows and has active. */
export function useStateCities(stateId: string | undefined) {
  const client = useApiClient();
  return useQuery({
    queryKey: ['park', 'geo', 'cities', stateId ?? 'none'] as const,
    queryFn: () =>
      client.call(listStateCities, { params: { stateId: stateId as string }, query: { limit: 100 } }),
    enabled: stateId !== undefined,
    staleTime: Infinity,
  });
}

export interface RegistrationFields {
  operatorName: string;
  branchName: string;
  addressLine: string;
  landmark?: string | undefined;
  stateId: string;
  cityId: string;
  contactPhone: string;
  applicantFullName: string;
  operatingHours?: string | undefined;
  documents?: { docType: ParkDocumentType; slot?: number; fileId: string }[] | undefined;
}

export const registrationCalls = {
  /** Starts the draft. It belongs to the registering staff member until it is submitted. */
  register: (client: Client, vars: { agentUserId: string } & RegistrationFields) =>
    client.call(registerParkHub, { body: vars }),
  save: (client: Client, vars: { id: string } & Partial<RegistrationFields>) => {
    const { id, ...body } = vars;
    return client.call(saveParkRegistration, { params: { id }, body });
  },
  /** 422 until the identity and authorization evidence are both attached. */
  submit: (client: Client, vars: { id: string }) =>
    client.call(submitParkRegistration, { params: { id: vars.id }, body: {} }),
};
