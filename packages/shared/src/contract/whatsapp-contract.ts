/**
 * WhatsApp (EP-12-S2, S9). The owner registers templates and lists their approval status; the
 * owner reads a message's delivery status. Sending a template or session message is internal to
 * the server and has no operation here (EP-12-S3 AC6, S4 AC4).
 */
import { z } from 'zod';
import { DELIVERY_STATUSES } from '../domain/notification-rules.js';
import { RECIPIENT_TYPES, TEMPLATE_PURPOSES, TEMPLATE_STATUSES } from '../domain/whatsapp-rules.js';
import { createdResult, pageInput, pageResult } from './contract-fields.js';
import { defineOperation } from './define-operation.js';
import { ERROR_CODES } from './error-codes.js';
const templateItem = z.object({
  name: z.string(),
  purpose: z.enum(TEMPLATE_PURPOSES),
  language: z.string(),
  status: z.enum(TEMPLATE_STATUSES),
  rejectionReason: z.string().nullable(),
  /** UTC ISO, from the server clock. */
  updatedAt: z.string(),
});
export const whatsappOperations = {
  createWhatsAppTemplate: defineOperation({
    name: 'createWhatsAppTemplate',
    kind: 'create',
    input: z.object({
      /** Meta template name, e.g. edit_token; the result id is this name. */
      name: z
        .string()
        .trim()
        .regex(/^[a-z0-9_]+$/, 'Use lower-case letters, digits and _ only')
        .max(512),
      purpose: z.enum(TEMPLATE_PURPOSES),
      /** English (`en`) only in v1. */
      language: z.string().trim().min(1).max(16),
      /** Body with Meta's numbered variables {{1}}…{{n}}. */
      body: z.string().trim().min(1).max(1024),
      /** 1-based positions whose values are secret; for edit_token, omitted means the last one. */
      secretVariables: z.array(z.number().int().min(1)).optional(),
      /** One example value per variable, for the provider's review. */
      examples: z.array(z.string()).optional(),
    }),
    result: createdResult,
    errors: ERROR_CODES,
  }),
  listWhatsAppTemplates: defineOperation({
    name: 'listWhatsAppTemplates',
    kind: 'list',
    input: z.object({ ...pageInput }),
    result: pageResult(templateItem),
    errors: ERROR_CODES,
  }),
  readWhatsAppMessageStatus: defineOperation({
    name: 'readWhatsAppMessageStatus',
    kind: 'read',
    /** The message's code, e.g. WA-2026-00042. */
    input: z.object({ id: z.string().trim().min(1) }),
    result: z.object({
      ok: z.literal(true),
      message: z.object({
        id: z.string(),
        templateName: z.string().nullable(),
        session: z.boolean(),
        recipientType: z.enum(RECIPIENT_TYPES),
        status: z.enum(DELIVERY_STATUSES),
        sentAt: z.string().nullable(),
        deliveredAt: z.string().nullable(),
        readAt: z.string().nullable(),
        failureReason: z.string().nullable(),
      }),
    }),
    errors: ERROR_CODES,
  }),
} as const;
