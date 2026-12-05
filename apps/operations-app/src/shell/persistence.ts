// Keeping the console's rail drawable across a reload, and nothing else.
//
// The console's own cache already survives moving between pages — one QueryClient lives above the
// router. What it cannot survive is a hard reload, and `GET /admin/me` gates the whole shell: until
// it lands there is no sidebar and no page body, only "Checking your access…". So exactly one query
// is written to storage.
//
// `sessionStorage`, not `localStorage`: the copy dies with the tab. A console on a shared desk
// should not still be holding the last person's roles tomorrow morning.
//
// This is a cache for DRAWING, never for deciding. The backend checks scope and permission on every
// single call (`platform/http/mount.ts`), so the worst a stale copy can do is offer a rail item
// whose page then refuses — and the refetch that corrects it is already in flight, because the
// query's own `staleTime` is a minute.
import { createSyncStoragePersister } from '@tanstack/query-sync-storage-persister';
import type { Persister } from '@tanstack/react-query-persist-client';

/** The one key in `sessionStorage`, so signing out can remove exactly it. */
export const OPS_CACHE_KEY = 'komtru-ops-shell-cache';

/**
 * An hour. Long enough to cover a day's reloads inside one sitting, short enough that a tab left
 * open over lunch re-asks rather than drawing a rail from a role someone may since have lost.
 */
export const CACHE_MAX_AGE_MS = 60 * 60 * 1000;

/** The only query allowed into storage: `useStaffViewer`'s, and only once it has really answered. */
export function shouldPersistQuery(query: {
  queryKey: readonly unknown[];
  state: { status: string };
}): boolean {
  const { queryKey } = query;
  return (
    queryKey.length === 2 &&
    queryKey[0] === 'staff' &&
    queryKey[1] === 'me' &&
    query.state.status === 'success'
  );
}

/**
 * The persister, or `undefined` on the server and anywhere `sessionStorage` is unavailable (Safari
 * in private mode has historically thrown on write). A console with no persistence works exactly as
 * it did before: it asks the platform.
 */
export function createOpsPersister(): Persister | undefined {
  if (typeof window === 'undefined') return undefined;
  try {
    window.sessionStorage.getItem(OPS_CACHE_KEY);
  } catch {
    return undefined;
  }
  return createSyncStoragePersister({ storage: window.sessionStorage, key: OPS_CACHE_KEY });
}

/** Signing out takes the stored copy with it; `queryClient.clear()` does not reach storage. */
export function forgetPersistedCache(): void {
  try {
    window.sessionStorage.removeItem(OPS_CACHE_KEY);
  } catch {
    // Nothing to forget if storage refused us in the first place.
  }
}
