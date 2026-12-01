/**
 * Notifications (EP-11-S10, S11, S13 AC5). Every caller lists and marks read only their own in-app
 * notifications; the owner may ask for them grouped and may read a notice's delivery status per
 * channel. Creating a notification and recording a delivery receipt are internal to the server
 * and have no operation here (S1 AC5, S13).
 */
import { z } from 'zod';
import { DELIVERY_STATUSES, NOTICE_GROUPS, NOTIFICATION_CHANNELS } from '../domain/notification-rules.js';
import { okResult, pageInput, pageResult } from './contract-fields.js';
import { defineOperation } from './define-operation.js';
import { ERROR_CODES } from './error-codes.js';

const notificationItem = z.object({
  /** The notice's code, e.g. NT-2026-00042. */
  id: z.string(),
  kind: z.string(),
  group: z.enum(NOTICE_GROUPS),
  text: z.string(),
  entityType: z.string().nullable(),
  entityId: z.string().nullable(),
  /** The screen the notice opens (a route id of src/nav.ts), or null. */
  route: z.string().nullable(),
  /** UTC ISO. */
  createdAt: z.string(),
  readAt: z.string().nullable(),
});

const notificationGroup = z.object({
  group: z.enum(NOTICE_GROUPS),
  /** All of the caller's notices in the group, and how many are unread. */
  count: z.number().int(),
  unreadCount: z.number().int(),
  /** Late items are told by the clock, not a person (BR-11-3). */
  toldBy: z.enum(['clock', 'person']).nullable(),
  /** False for the info group, which has no action buttons. */
  actions: z.boolean(),
  /** This page's notices in the group, newest first. */
  items: z.array(notificationItem),
});

export const notificationOperations = {
  listMyNotifications: defineOperation({
    name: 'listMyNotifications',
    kind: 'list',
    input: z.object({
      ...pageInput,
      /** Owner only: also return the page split into the four groups. */
      grouped: z.boolean().optional(),
    }),
    result: pageResult(notificationItem).extend({
      unreadCount: z.number().int(),
      groups: z.array(notificationGroup).nullable(),
    }),
    errors: ERROR_CODES,
  }),
  markNotificationRead: defineOperation({
    name: 'markNotificationRead',
    kind: 'command',
    input: z.object({ id: z.string().trim().min(1) }),
    result: okResult,
    errors: ERROR_CODES,
  }),
  readNotificationDelivery: defineOperation({
    name: 'readNotificationDelivery',
    kind: 'read',
    input: z.object({ id: z.string().trim().min(1) }),
    result: z.object({
      ok: z.literal(true),
      deliveries: z.array(
        z.object({
          channel: z.enum(NOTIFICATION_CHANNELS),
          status: z.enum(DELIVERY_STATUSES),
          sentAt: z.string().nullable(),
          readAt: z.string().nullable(),
          attempts: z.number().int(),
        }),
      ),
    }),
    errors: ERROR_CODES,
  }),
} as const;
