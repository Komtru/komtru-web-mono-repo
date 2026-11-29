'use client';

// The notification list (F-031, SP-M24). Reading marks nothing: a row is read only when the person marks it.
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { nextPageParam } from '../pagination.js';
import { ProblemError } from '../problems.js';
import { listNotifications, markNotificationRead } from '../notifications.js';
import { useApiClient } from './client-context.js';

const NOTIFICATION_PAGE = 20;

export const notificationKeys = { feed: ['me', 'notifications'] as const };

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
