'use client';

import { createIndexedDbQueueStore, isIndexedDbAvailable } from '@komtru/api-client/browser';
import { createMemoryQueueStore, type ParkQueueEndpointName } from '@komtru/api-client';
import { useApiClient } from '@komtru/app-kit/react';
import { useQueryClient } from '@tanstack/react-query';
import { createContext, useContext, useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import {
  createActionCenter,
  type ActionCenter,
  type ActionSnapshot,
  type ActionState,
} from './action-center';

export const PARK_QUERY_ROOT = ['park', 'agent'] as const;

interface ActionContextValue {
  center: ActionCenter;
}

const ActionContext = createContext<ActionContextValue | null>(null);

const isBrowserOnline = (): boolean => typeof navigator === 'undefined' || navigator.onLine;

function subscribeOnline(listener: () => void): () => void {
  window.addEventListener('online', listener);
  window.addEventListener('offline', listener);
  return () => {
    window.removeEventListener('online', listener);
    window.removeEventListener('offline', listener);
  };
}

/** The browser's own word for "is there a line". It can say yes with no signal, which the queue's retries cover. */
export function useOnline(): boolean {
  return useSyncExternalStore(subscribeOnline, isBrowserOnline, () => true);
}

/**
 * One durable queue for the app. IndexedDB when the browser has it, so a queued handover survives the phone
 * locking; memory otherwise. It flushes on mount (what an earlier visit left), on every `online` event and on
 * its own backoff, and refreshes the parcel reads whenever the server confirms something.
 */
export function ActionProvider({ children }: { children: React.ReactNode }): React.JSX.Element {
  const client = useApiClient();
  const queries = useQueryClient();
  const center = useMemo(
    () =>
      createActionCenter({
        client,
        store: isIndexedDbAvailable() ? createIndexedDbQueueStore() : createMemoryQueueStore(),
        isOnline: isBrowserOnline,
      }),
    [client],
  );

  useEffect(() => {
    void center.restore();
    const resume = (): void => {
      void center.flush();
    };
    window.addEventListener('online', resume);
    return () => {
      window.removeEventListener('online', resume);
    };
  }, [center]);

  const seen = useRef(new Set<string>());
  useEffect(
    () =>
      center.subscribe(() => {
        for (const action of Object.values(center.getSnapshot().actions)) {
          if (action.status === 'confirmed' && !seen.current.has(action.id)) {
            seen.current.add(action.id);
            void queries.invalidateQueries({ queryKey: PARK_QUERY_ROOT });
          }
        }
      }),
    [center, queries],
  );

  return <ActionContext.Provider value={{ center }}>{children}</ActionContext.Provider>;
}

function useCenter(): ActionCenter {
  const value = useContext(ActionContext);
  if (value === null) throw new Error('useActions must be used inside <ActionProvider>');
  return value.center;
}

export function useActionSnapshot(): ActionSnapshot {
  const center = useCenter();
  return useSyncExternalStore(center.subscribe, center.getSnapshot, center.getSnapshot);
}

export interface Actions {
  submit: (endpoint: ParkQueueEndpointName, input: unknown) => Promise<ActionState>;
  clear: () => Promise<void>;
}

export function useActions(): Actions {
  const center = useCenter();
  return useMemo(
    () => ({ submit: (endpoint, input) => center.submit(endpoint, input), clear: () => center.clear() }),
    [center],
  );
}

/** The live state of one submitted action, by the id `submit` returned. */
export function useAction(id: string | undefined): ActionState | undefined {
  const snapshot = useActionSnapshot();
  return id === undefined ? undefined : snapshot.actions[id];
}
