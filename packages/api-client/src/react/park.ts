'use client';

// Park hub onboarding (F-060): the applicant's application (PH1 to PH6, PA7, PA8) and TrustOps' queue, review
// and hubs (OP-07 to OP-09). Saving, submitting and resubmitting answer with the whole application, so the
// cache takes that answer rather than refetching. Staff decisions invalidate the queue, the count and the hubs.
//
// A draft holds a person's name, a phone number and document ids, so the applicant mutations drop their
// variables with `gcTime: 0`.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ApiClient } from '../client.js';
import type { EndpointInput } from '../contracts.js';
import {
  approveParkApplication,
  assignParkApplication,
  changeParkPrimaryAgent,
  closeParkHub,
  confirmParkAuthority,
  countParkApplications,
  getMyParkApplication,
  getParkApplication,
  getParkCoverage,
  getParkDocument,
  getParkHub,
  listParkCityHubs,
  listParkApplications,
  listParkHubs,
  registerParkHub,
  reinstateParkHub,
  rejectParkApplication,
  reopenParkHub,
  requestParkChanges,
  resubmitParkApplication,
  reverifyParkHub,
  saveParkDraft,
  saveParkRegistration,
  submitParkApplication,
  submitParkRegistration,
  suspendParkHub,
  type ParkApplication,
  type ParkApplicationDetail,
  type ParkHubDetail,
} from '../park.js';
import { useApiClient } from './client-context.js';

export const parkKeys = {
  application: ['me', 'park', 'application'] as const,
  all: ['admin', 'park'] as const,
  queue: (query: object) => ['admin', 'park', 'applications', query] as const,
  count: ['admin', 'park', 'count'] as const,
  detail: (id: string) => ['admin', 'park', 'application', id] as const,
  hubs: (query: object) => ['admin', 'park', 'hubs', query] as const,
  hub: (id: string) => ['admin', 'park', 'hub', id] as const,
  /** Coverage is a consumer read, so it sits outside the `admin` keys. */
  coverage: ['park', 'coverage'] as const,
  cityHubs: (cityId: string) => ['park', 'coverage', 'city', cityId] as const,
};

// --- coverage, for the ship step (F-062) -------------------------------------------------------

/** Every city Park serves today. Cached for a few minutes: the server caches it too. */
export function useParkCoverage(enabled = true) {
  const client = useApiClient();
  return useQuery({
    queryKey: parkKeys.coverage,
    queryFn: ({ signal }) => client.call(getParkCoverage, { query: { limit: 100 } }, { signal }),
    enabled,
    staleTime: 5 * 60 * 1000,
  });
}

/**
 * The hubs in one city a seller may choose between.
 *
 * Empty when Park does not serve the city, which is the same answer the ship step's own options give — a
 * screen shows the reason it was handed rather than working coverage out from this list.
 */
export function useParkCityHubs(cityId: string | undefined, enabled = true) {
  const client = useApiClient();
  return useQuery({
    queryKey: parkKeys.cityHubs(cityId ?? ''),
    enabled: enabled && cityId !== undefined,
    queryFn: ({ signal }) =>
      client.call(
        listParkCityHubs,
        { params: { cityId: cityId as string }, query: { limit: 50 } },
        { signal },
      ),
    staleTime: 60 * 1000,
  });
}

// --- applicant ---------------------------------------------------------------------------------

export const parkApplicationQueryOptions = (client: ApiClient) => ({
  queryKey: parkKeys.application,
  queryFn: ({ signal }: { signal: AbortSignal }): Promise<ParkApplication | null> =>
    client.call(getMyParkApplication, {}, { signal }),
});

/** The person's application, or `null` before they have started one. */
export function useMyParkApplication() {
  const client = useApiClient();
  return useQuery(parkApplicationQueryOptions(client));
}

export type ParkDraftBody = EndpointInput<typeof saveParkDraft>['body'];

/** Saves the fields that are sent; the server keeps the rest of the draft. */
export function useSaveParkDraft() {
  const client = useApiClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: ParkDraftBody) => client.call(saveParkDraft, { body }),
    gcTime: 0,
    onSuccess: (application) => queryClient.setQueryData(parkKeys.application, application),
  });
}

function useApplicationCall(call: (client: ApiClient, id: string) => Promise<ParkApplication>) {
  const client = useApiClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => call(client, id),
    gcTime: 0,
    onSuccess: (application) => queryClient.setQueryData(parkKeys.application, application),
  });
}

/** Sends the application for review. Refused (422) until every required field and document is there. */
export const useSubmitParkApplication = () =>
  useApplicationCall((client, id) => client.call(submitParkApplication, { params: { id }, body: {} }));

/** Sends a corrected application back after staff asked for changes. */
export const useResubmitParkApplication = () =>
  useApplicationCall((client, id) => client.call(resubmitParkApplication, { params: { id }, body: {} }));

// --- staff -------------------------------------------------------------------------------------

export type ParkQueueQuery = EndpointInput<typeof listParkApplications>['query'];
export type ParkHubsQuery = EndpointInput<typeof listParkHubs>['query'];

export function useParkApplications(query: ParkQueueQuery = {}) {
  const client = useApiClient();
  return useQuery({
    queryKey: parkKeys.queue(query ?? {}),
    queryFn: ({ signal }) => client.call(listParkApplications, { query }, { signal }),
  });
}

export function useParkApplicationCount() {
  const client = useApiClient();
  return useQuery({
    queryKey: parkKeys.count,
    queryFn: ({ signal }) => client.call(countParkApplications, {}, { signal }),
  });
}

export function useParkApplicationDetail(id: string | undefined) {
  const client = useApiClient();
  return useQuery({
    queryKey: parkKeys.detail(id ?? ''),
    enabled: Boolean(id),
    queryFn: ({ signal }): Promise<ParkApplicationDetail> =>
      client.call(getParkApplication, { params: { id: id as string } }, { signal }),
  });
}

/** A signed, logged view of one document. Asked for on demand, never cached. */
export function useViewParkDocument() {
  const client = useApiClient();
  return useMutation({
    mutationFn: (v: { id: string; docType: 'IDENTITY_DOCUMENT' | 'AUTHORIZATION_EVIDENCE'; slot: number }) =>
      client.call(getParkDocument, { params: v }),
    gcTime: 0,
  });
}

function useStaffMutation<V, R>(run: (client: ApiClient, v: V) => Promise<R>) {
  const client = useApiClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (v: V) => run(client, v),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: parkKeys.all }),
  });
}

type AppId = { id: string };
type Reason = { reason?: string | undefined };
type Cite = Reason & { policyCitation: string };

export const useAssignParkApplication = () =>
  useStaffMutation((c, v: AppId) => c.call(assignParkApplication, { params: { id: v.id }, body: {} }));
export const useConfirmParkAuthority = () =>
  useStaffMutation((c, v: AppId & Reason) =>
    c.call(confirmParkAuthority, { params: { id: v.id }, body: { reason: v.reason } }),
  );
export const useApproveParkApplication = () =>
  useStaffMutation((c, v: AppId & Cite) =>
    c.call(approveParkApplication, {
      params: { id: v.id },
      body: { reason: v.reason, policyCitation: v.policyCitation },
    }),
  );
export const useRejectParkApplication = () =>
  useStaffMutation((c, v: AppId & Cite) =>
    c.call(rejectParkApplication, {
      params: { id: v.id },
      body: { reason: v.reason, policyCitation: v.policyCitation },
    }),
  );
export const useRequestParkChanges = () =>
  useStaffMutation(
    (
      c,
      v: AppId &
        Cite & { requested: { kind: 'DOCUMENT' | 'FIELD'; key: string; note?: string | undefined }[] },
    ) =>
      c.call(requestParkChanges, {
        params: { id: v.id },
        body: { reason: v.reason, policyCitation: v.policyCitation, requested: v.requested },
      }),
  );

export function useParkHubs(query: ParkHubsQuery = {}) {
  const client = useApiClient();
  return useQuery({
    queryKey: parkKeys.hubs(query ?? {}),
    queryFn: ({ signal }) => client.call(listParkHubs, { query }, { signal }),
  });
}

export function useParkHub(id: string | undefined) {
  const client = useApiClient();
  return useQuery({
    queryKey: parkKeys.hub(id ?? ''),
    enabled: Boolean(id),
    queryFn: ({ signal }): Promise<ParkHubDetail> =>
      client.call(getParkHub, { params: { id: id as string } }, { signal }),
  });
}

export const useSuspendParkHub = () =>
  useStaffMutation((c, v: AppId & Reason) =>
    c.call(suspendParkHub, { params: { id: v.id }, body: { reason: v.reason } }),
  );
export const useReinstateParkHub = () =>
  useStaffMutation((c, v: AppId & Reason) =>
    c.call(reinstateParkHub, { params: { id: v.id }, body: { reason: v.reason } }),
  );
export const useCloseParkHub = () =>
  useStaffMutation((c, v: AppId & Reason) =>
    c.call(closeParkHub, { params: { id: v.id }, body: { reason: v.reason } }),
  );
export const useReopenParkHub = () =>
  useStaffMutation((c, v: AppId & Reason) =>
    c.call(reopenParkHub, { params: { id: v.id }, body: { reason: v.reason } }),
  );
export const useReverifyParkHub = () =>
  useStaffMutation((c, v: AppId & Reason & { reviewDueAt?: string | undefined }) =>
    c.call(reverifyParkHub, {
      params: { id: v.id },
      body: { reason: v.reason, reviewDueAt: v.reviewDueAt },
    }),
  );
export const useChangeParkPrimaryAgent = () =>
  useStaffMutation((c, v: AppId & Reason & { newPrimaryUserId: string }) =>
    c.call(changeParkPrimaryAgent, {
      params: { id: v.id },
      body: { reason: v.reason, newPrimaryUserId: v.newPrimaryUserId },
    }),
  );

export type ParkRegistrationBody = EndpointInput<typeof registerParkHub>['body'];
export type ParkRegistrationDraft = EndpointInput<typeof saveParkRegistration>['body'];

/** TrustOps starts a registration for an agent. */
export const useRegisterParkHub = () =>
  useStaffMutation((c, body: ParkRegistrationBody) => c.call(registerParkHub, { body }));
export const useSaveParkRegistration = () =>
  useStaffMutation((c, v: AppId & { body: ParkRegistrationDraft }) =>
    c.call(saveParkRegistration, { params: { id: v.id }, body: v.body }),
  );
export const useSubmitParkRegistration = () =>
  useStaffMutation((c, v: AppId) => c.call(submitParkRegistration, { params: { id: v.id }, body: {} }));
