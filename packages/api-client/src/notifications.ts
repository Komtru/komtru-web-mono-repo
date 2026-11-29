// The durable notification list behind the bell (F-031, SP-M24). Mirrors
// `apps/backend-api/src/modules/notify/http/routes.ts`: the caller's in-app feed, newest first, and marking one
// read. There is no "mark all read" on the platform, so a client that offers it marks the rows it holds one by one.
import {
  cursorPageRequestSchema,
  notificationCategorySchema,
  paginatedSchema,
  type NotificationCategory,
} from '@komtru/shared-types';
import { z } from 'zod';
import { defineEndpoint } from './contracts.js';

export type { NotificationCategory };

export const feedItemSchema = z.object({
  id: z.uuid(),
  templateKey: z.string(),
  category: notificationCategorySchema,
  subject: z.string().nullable(),
  body: z.string(),
  queuedAt: z.iso.datetime(),
  readAt: z.iso.datetime().nullable(),
});
export type FeedItem = z.infer<typeof feedItemSchema>;

/** The caller's in-app notifications, newest first. A 422 means the cursor was mangled: start again from page one. */
export const listNotifications = defineEndpoint({
  method: 'get',
  path: '/notifications',
  scope: 'CONSUMER',
  paginated: 'cursor',
  schema: { query: cursorPageRequestSchema, response: paginatedSchema(feedItemSchema) },
});

/** Marks one notification read. Harmless to repeat, so it carries no idempotency key. */
export const markNotificationRead = defineEndpoint({
  method: 'post',
  path: '/notifications/:id/mark-read',
  scope: 'CONSUMER',
  retryable: false,
  schema: { params: z.object({ id: z.uuid() }), response: z.object({ read: z.literal(true) }) },
});
