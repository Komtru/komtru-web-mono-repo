'use client';

import { listParkAgentParcels, type ParkParcel } from '@komtru/api-client';
import { useApiClient } from '@komtru/app-kit/react';
import { useQueries } from '@tanstack/react-query';
import { useCallback, useState } from 'react';
import { PARK_QUERY_ROOT } from '../queue/ActionProvider';
import { HELD_STATUSES, loadCount, saveCount, type CountState } from './count';

/** The parcels in this hub's custody, one query per status the server filters by. */
export function useHeldParcels(hubId: string) {
  const client = useApiClient();
  const results = useQueries({
    queries: HELD_STATUSES.map((status) => ({
      queryKey: [...PARK_QUERY_ROOT, 'held', status] as const,
      queryFn: () => client.call(listParkAgentParcels, { query: { status, limit: 100 } }),
      staleTime: 10_000,
    })),
  });
  // Offline at first load a query is held "paused", neither pending nor errored: that is a failure to show, not a wait.
  const failed = results.some(
    (result) => result.data === undefined && (result.isError || result.fetchStatus === 'paused'),
  );
  const pending = !failed && results.some((result) => result.isPending);
  const held: ParkParcel[] = results
    .flatMap((result) => result.data?.items ?? [])
    .filter((parcel) => parcel.hubId === hubId);
  const truncated = results.some((result) => (result.data?.total ?? 0) > (result.data?.items.length ?? 0));
  return {
    pending,
    failed,
    held,
    truncated,
    refetch: () => {
      results.forEach((result) => void result.refetch());
    },
  };
}

/**
 * The count in progress at this hub, kept on this phone between the three screens. `ready` is false until the
 * phone's storage has been read, so a screen never flashes "no count" for one that is in progress.
 */
export function useCountState(hubId: string) {
  // Read from the phone's storage when the screen first draws. The frame draws nothing of a screen until the hub
  // is known (client side, after its own load), so there is no server render for this to disagree with.
  const [held, setHeld] = useState<{ hubId: string; state: CountState | null }>(() => ({
    hubId,
    state: loadCount(hubId),
  }));
  // A different hub (the agent switched) is a different count.
  const current = held.hubId === hubId ? held : { hubId, state: loadCount(hubId) };
  if (current !== held) setHeld(current);
  const update = useCallback(
    (next: CountState | null) => {
      setHeld({ hubId, state: next });
      if (next !== null) saveCount(next);
    },
    [hubId],
  );
  return { state: current.state, ready: true, update };
}
