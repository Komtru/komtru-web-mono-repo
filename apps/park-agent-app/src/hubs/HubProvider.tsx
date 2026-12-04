'use client';

import {
  getParkAgentHubs,
  type ParkAgentAssignment,
  type ParkParcel,
  listParkAgentParcels,
} from '@komtru/api-client';
import { useApiClient } from '@komtru/app-kit/react';
import { useQuery } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { PARK_QUERY_ROOT } from '../queue/ActionProvider';
import { permissionsOf, type HubPermissions } from './permissions';

export const HUBS_KEY = [...PARK_QUERY_ROOT, 'hubs'] as const;
export const PARCELS_KEY = [...PARK_QUERY_ROOT, 'parcels'] as const;
const STORAGE_KEY = 'komtru.park.hub';

export interface HubContextValue {
  assignments: readonly ParkAgentAssignment[];
  /** The hub on screen, and the one every top bar names. */
  assignment: ParkAgentAssignment;
  can: HubPermissions;
  select: (hubId: string) => void;
  /** Permissions at another hub of the same agent, for a parcel that is not at the one on screen. */
  canAt: (hubId: string) => HubPermissions;
}

const HubContext = createContext<HubContextValue | null>(null);

const readStored = (): string | null => {
  try {
    return globalThis.localStorage?.getItem(STORAGE_KEY) ?? null;
  } catch {
    return null;
  }
};

/** The agent's hubs, from `GET /park/agent/me`. Everything the shell and screens need to know of who may do what. */
export function useAgentHubs() {
  const client = useApiClient();
  return useQuery({
    queryKey: HUBS_KEY,
    queryFn: async () => (await client.call(getParkAgentHubs, { query: { limit: 100 } })).items,
    staleTime: 30_000,
  });
}

/** The latest parcels at the agent's hubs. One page of 100; `total` says when there are more. */
export function useAgentParcels() {
  const client = useApiClient();
  return useQuery({
    queryKey: PARCELS_KEY,
    queryFn: () => client.call(listParkAgentParcels, { query: { limit: 100 } }),
    staleTime: 10_000,
  });
}

/**
 * The latest handovers, asked for on their own: the list is newest-first and a hub's live parcels would
 * otherwise crowd the old releases off its page. A hub's full history is T-174's handover log, not this.
 */
export function useRecentHandovers() {
  const client = useApiClient();
  return useQuery({
    queryKey: [...PARCELS_KEY, 'handovers'],
    queryFn: () => client.call(listParkAgentParcels, { query: { status: 'RELEASED', limit: 20 } }),
    staleTime: 10_000,
  });
}

export function parcelsOf(data: { items: ParkParcel[] } | undefined): ParkParcel[] {
  return data?.items ?? [];
}

export function HubProvider({
  assignments,
  children,
}: {
  assignments: readonly ParkAgentAssignment[];
  children: React.ReactNode;
}): React.JSX.Element {
  const [chosen, setChosen] = useState<string | null>(readStored);
  const assignment = assignments.find((candidate) => candidate.hub.id === chosen) ?? assignments[0];
  if (assignment === undefined) throw new Error('HubProvider needs at least one assignment');

  const select = useCallback((hubId: string) => {
    setChosen(hubId);
    try {
      globalThis.localStorage?.setItem(STORAGE_KEY, hubId);
    } catch {
      // A private window with no storage still works: the choice lasts for the visit.
    }
  }, []);

  const value = useMemo<HubContextValue>(
    () => ({
      assignments,
      assignment,
      can: permissionsOf(assignment),
      select,
      canAt: (hubId) => permissionsOf(assignments.find((a) => a.hub.id === hubId)),
    }),
    [assignments, assignment, select],
  );
  return <HubContext.Provider value={value}>{children}</HubContext.Provider>;
}

export function useHub(): HubContextValue {
  const value = useContext(HubContext);
  if (value === null) throw new Error('useHub must be used inside the agent frame');
  return value;
}
