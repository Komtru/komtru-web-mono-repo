'use client';

import { getParkHandoverLog } from '@komtru/api-client';
import { useApiClient } from '@komtru/app-kit/react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { PARK_QUERY_ROOT } from '../queue/ActionProvider';

export const PAGE = 20;
export const MAX = 100;

/**
 * PE1's data: counts per period and the latest `limit` releases at one hub. Asked for the hub on screen by id;
 * the server checks the id against the agent's own assignments, so a hub they are not at answers 404 and not
 * someone else's log. Counts and releases only: the contract carries no money.
 */
export function useHandoverLog(hubId: string, limit: number) {
  const client = useApiClient();
  return useQuery({
    queryKey: [...PARK_QUERY_ROOT, 'handover-log', hubId, limit],
    queryFn: () => client.call(getParkHandoverLog, { query: { hubId, limit } }),
    placeholderData: keepPreviousData,
    staleTime: 10_000,
  });
}
