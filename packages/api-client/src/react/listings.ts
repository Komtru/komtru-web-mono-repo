'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { MerchantListing } from '@komtru/shared-types';
import type { EndpointInput } from '../contracts.js';
import type { ApiClient } from '../client.js';
import {
  createListing,
  getMyListing,
  listMyListings,
  pauseListing,
  publishListing,
  removeListing,
  updateListing,
  updateListingStock,
} from '../listings.js';
import { useApiClient } from './client-context.js';

export const merchantListingKeys = {
  all: ['me', 'merchant', 'listings'] as const,
  list: (query: EndpointInput<typeof listMyListings>['query']) =>
    [...merchantListingKeys.all, query] as const,
  detail: (id: string) => [...merchantListingKeys.all, id] as const,
};

export function useMyListings(query: EndpointInput<typeof listMyListings>['query'] = {}) {
  const client = useApiClient();
  return useQuery({
    queryKey: merchantListingKeys.list(query),
    queryFn: ({ signal }) => client.call(listMyListings, { query }, { signal }),
  });
}

export function useMyListing(id: string) {
  const client = useApiClient();
  return useQuery({
    queryKey: merchantListingKeys.detail(id),
    queryFn: ({ signal }) => client.call(getMyListing, { params: { id } }, { signal }),
    enabled: id.length > 0,
  });
}

function useListingMutation<TVariables, TData>(mutationFn: (variables: TVariables) => Promise<TData>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    gcTime: 0,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: merchantListingKeys.all });
    },
  });
}

export type CreateListingBody = EndpointInput<typeof createListing>['body'];
export const useCreateListing = () => {
  const client = useApiClient();
  return useListingMutation((body: CreateListingBody) => client.call(createListing, { body }));
};

export type UpdateListingBody = EndpointInput<typeof updateListing>['body'];
export const useUpdateListing = () => {
  const client = useApiClient();
  return useListingMutation(({ id, body }: { id: string; body: UpdateListingBody }) =>
    client.call(updateListing, { params: { id }, body }),
  );
};

export type UpdateListingStockBody = EndpointInput<typeof updateListingStock>['body'];
export const useUpdateListingStock = () => {
  const client = useApiClient();
  return useListingMutation(({ id, body }: { id: string; body: UpdateListingStockBody }) =>
    client.call(updateListingStock, { params: { id }, body }),
  );
};

function useListingAction(action: (client: ApiClient, id: string) => Promise<MerchantListing>) {
  const client = useApiClient();
  return useListingMutation((id: string) => action(client, id));
}

export const usePublishListing = () =>
  useListingAction((client, id) => client.call(publishListing, { params: { id }, body: {} }));
export const usePauseListing = () =>
  useListingAction((client, id) => client.call(pauseListing, { params: { id }, body: {} }));
export const useRemoveListing = () =>
  useListingAction((client, id) => client.call(removeListing, { params: { id }, body: {} }));
