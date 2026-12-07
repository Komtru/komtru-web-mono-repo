'use client';

// The notification list (F-031, SP-M24). Reading marks nothing: a row is read only when the person marks it.
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { nextPageParam } from '../pagination.js';
import { ProblemError } from '../problems.js';
import {
  listNotificationPreferences,
  listNotifications,
  markNotificationRead,
  setNotificationPreferences,
  type NotificationPreference,
} from '../notifications.js';
import { useApiClient } from './client-context.js';

const NOTIFICATION_PAGE = 20;
/** The matrix is six categories by five channels; one page of 64 covers it with room to spare. */
const PREFERENCE_PAGE = 64;
const MAX_PREFERENCE_PAGES = 10;

export const notificationKeys = {
  feed: ['me', 'notifications'] as const,
  preferences: ['me', 'notification-preferences'] as const,
};

/** The caller's notifications, newest first, a page at a time. A stale cursor (422) resets the list once. */
export function useNotificationFeed() {
  const client = useApiClient();
  const queryClient = useQueryClient();
  return useInfiniteQuery({
    queryKey: notificationKeys.feed,
    initialPageParam: undefined as string | undefined,
    getNextPageParam: nextPageParam,
    queryFn: async ({ pageParam, signal }) => {
      try {
        return await client.call(
          listNotifications,
          { query: { limit: NOTIFICATION_PAGE, ...(pageParam === undefined ? {} : { cursor: pageParam }) } },
          { signal },
        );
      } catch (error) {
        if (pageParam !== undefined && error instanceof ProblemError && error.status === 422) {
          void queryClient.resetQueries({ queryKey: notificationKeys.feed });
        }
        throw error;
      }
    },
  });
}

/** Marks one notification read, then reads the list again so the row and the count agree with the platform. */
export function useMarkNotificationRead() {
  const client = useApiClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => client.call(markNotificationRead, { params: { id } }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: notificationKeys.feed }),
  });
}

/** Marks several read one after another and reads the list again once at the end, even if one of them fails. */
export function useMarkNotificationsRead() {
  const client = useApiClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (ids: readonly string[]) => {
      for (const id of ids) await client.call(markNotificationRead, { params: { id } });
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: notificationKeys.feed }),
  });
}

// ---------------------------------------------------------------- NP1, the preferences matrix

/**
 * Every changeable category/channel pair, with the value the platform would actually apply.
 *
 * Fetched to the END rather than a page at a time, and that is a deliberate difference from the
 * feed above. The matrix is a fixed, small product — six categories by five channels, thirty rows —
 * and it is a SETTINGS SCREEN: a half-loaded matrix is not a shorter list, it is a screen showing
 * someone some of their settings and silently hiding the rest. The route paginates because every
 * collection on this platform does, not because this one is long.
 */
export function useNotificationPreferences() {
  const client = useApiClient();
  return useQuery({
    queryKey: notificationKeys.preferences,
    queryFn: async ({ signal }) => {
      const rows: NotificationPreference[] = [];
      let cursor: string | undefined;
      // Bounded, so a server that kept handing back a cursor could not spin here forever.
      for (let page = 0; page < MAX_PREFERENCE_PAGES; page += 1) {
        const answer = await client.call(
          listNotificationPreferences,
          { query: { limit: PREFERENCE_PAGE, ...(cursor === undefined ? {} : { cursor }) } },
          { signal },
        );
        rows.push(...answer.items);
        if (answer.nextCursor === null) return rows;
        cursor = answer.nextCursor;
      }
      throw new Error('notification preferences: the server kept paginating past every pair there is');
    },
  });
}

/**
 * Saves the pairs that CHANGED, not the whole matrix.
 *
 * Sending all thirty rows would make every save a write over settings the person did not touch,
 * and would let a stale tab quietly undo a change made in another one. The screen tracks which
 * pairs it has altered and sends only those; the route leaves the rest alone.
 */
export function useSetNotificationPreferences() {
  const client = useApiClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (preferences: NotificationPreference[]) =>
      client.call(setNotificationPreferences, { body: { preferences } }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: notificationKeys.preferences });
    },
  });
}
