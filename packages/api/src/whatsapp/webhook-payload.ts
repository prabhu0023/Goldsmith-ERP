/**
 * The body of a Meta WhatsApp Cloud API webhook call (EP-12-S6), checked after its signature:
 * inbound messages and receipts arrive under `field: 'messages'`, template approvals under
 * `field: 'message_template_status_update'`. Fields this code does not read pass through, so a
 * new Meta field never refuses a real callback.
 */
import { z } from 'zod';
const mediaRef = z.looseObject({ id: z.string().min(1), mime_type: z.string().optional(), filename: z.string().optional() });
export const webhookMessage = z.looseObject({
  id: z.string().min(1),
  /** The sender's phone, digits only (Meta sends no +). */
  from: z.string().min(1),
  timestamp: z.string().optional(),
  type: z.string(),
  text: z.looseObject({ body: z.string() }).optional(),
  image: mediaRef.optional(),
  document: mediaRef.optional(),
  /** Present on a reply: the provider id of the message replied to. */
  context: z.looseObject({ id: z.string().optional() }).optional(),
});
/** The receipt statuses the job applies; any other status Meta sends is accepted and ignored. */
export const RECEIPT_STATUSES = ['sent', 'delivered', 'read', 'failed'] as const;
export type ReceiptStatus = (typeof RECEIPT_STATUSES)[number];
export const isReceiptStatus = (status: string): status is ReceiptStatus => (RECEIPT_STATUSES as readonly string[]).includes(status);
export const webhookStatus = z.looseObject({
  id: z.string().min(1),
  status: z.string(),
  timestamp: z.string().optional(),
  errors: z
    .array(z.looseObject({ code: z.number().optional(), title: z.string().optional(), message: z.string().optional() }))
    .optional(),
});
const messagesChange = z.looseObject({
  field: z.literal('messages'),
  value: z.looseObject({
    messages: z.array(webhookMessage).optional(),
    statuses: z.array(webhookStatus).optional(),
  }),
});
const templateStatusChange = z.looseObject({
  field: z.literal('message_template_status_update'),
  value: z.looseObject({
    event: z.string(),
    message_template_id: z.union([z.string(), z.number()]).transform(String).optional(),
    message_template_name: z.string().optional(),
    reason: z.string().nullish(),
  }),
});
const KNOWN_FIELDS: readonly string[] = ['messages', 'message_template_status_update'];
/** Any other subscribed field: accepted and ignored. A known field with a bad shape is refused. */
const otherChange = z.looseObject({
  field: z.string().refine((f) => !KNOWN_FIELDS.includes(f)),
  value: z.unknown().optional(),
});
export const webhookChange = z.union([messagesChange, templateStatusChange, otherChange]);
export const webhookBody = z.looseObject({
  object: z.literal('whatsapp_business_account'),
  entry: z.array(z.looseObject({ id: z.string().optional(), changes: z.array(webhookChange) })),
});
export type WebhookBody = z.infer<typeof webhookBody>;
export type WebhookMessage = z.infer<typeof webhookMessage>;
export type WebhookStatus = z.infer<typeof webhookStatus>;
export type MessagesValue = z.infer<typeof messagesChange>['value'];
export type TemplateStatusValue = z.infer<typeof templateStatusChange>['value'];
