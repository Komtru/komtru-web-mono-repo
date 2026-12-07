// The durable notification list behind the bell (F-031, SP-M24). Mirrors
// `apps/backend-api/src/modules/notify/http/routes.ts`: the caller's in-app feed, newest first, and marking one
// read. There is no "mark all read" on the platform, so a client that offers it marks the rows it holds one by one.
import {
  cursorPageRequestSchema,
  notificationCategorySchema,
  notificationChannelSchema,
  paginatedSchema,
  type NotificationCategory,
  type NotificationChannel,
} from '@komtru/shared-types';
import { z } from 'zod';
import { defineEndpoint } from './contracts.js';

export type { NotificationCategory, NotificationChannel };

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

// ---------------------------------------------------------------- NP1, the preferences matrix

/**
 * What a person may turn off, and on which channel (M11 §4.4).
 *
 * TWO CATEGORIES ARE MISSING FROM THIS MATRIX ON PURPOSE, and a screen must not invent them.
 * `SECURITY` is absent because M11 D2 makes a security-critical message bypass preferences
 * entirely — the platform REFUSES to store an opt-out for it (422), rather than storing a setting
 * the pipeline would ignore, which is the kind of lie discovered only after an account is taken
 * over. `IN_APP` is absent because it is the durable record the bell reads; turning it off would
 * delete the history rather than quieten anything.
 *
 * The server returns every changeable pair with its EFFECTIVE value, so a client never has to know
 * the defaults — an absent row means opted in, and the server has already applied that.
 */
export const notificationPreferenceSchema = z.object({
  category: notificationCategorySchema,
  channel: notificationChannelSchema,
  optedIn: z.boolean(),
});
export type NotificationPreference = z.infer<typeof notificationPreferenceSchema>;

export const listNotificationPreferences = defineEndpoint({
  method: 'get',
  path: '/notification-preferences',
  scope: 'CONSUMER',
  paginated: 'cursor',
  schema: { query: cursorPageRequestSchema, response: paginatedSchema(notificationPreferenceSchema) },
});

/**
 * Saves a set of changes. Not the whole matrix: the route takes between 1 and 64 pairs and leaves
 * every pair it is not told about alone, so two tabs changing different rows do not fight.
 *
 * NOT `retryable`. The route declares no idempotency key, and it does not need one — writing the
 * same preference twice lands on the same row with the same value.
 */
export const setNotificationPreferences = defineEndpoint({
  method: 'put',
  path: '/notification-preferences',
  scope: 'CONSUMER',
  retryable: false,
  schema: {
    body: z.object({ preferences: z.array(notificationPreferenceSchema).min(1).max(64) }),
    // Deliberately a count, not the new matrix: a collection response would have to be paginated,
    // and a paginated PUT is a contract nobody wants. Re-read the GET for the whole picture.
    response: z.object({ updated: z.number().int().min(0) }),
  },
});
