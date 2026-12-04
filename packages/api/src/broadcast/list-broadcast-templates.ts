/**
 * List Message templates (EP-34-S4): the fixed texts of the picker, each with the Meta approval of
 * its provider template. The text is fixed (Option A) and carries {name}; only an approved
 * template can be sent, so a pending, rejected or unregistered one, and Blank, which has no
 * provider template, is listed with "Waiting for WhatsApp approval" and selectable false. The
 * catalogue template is not in the picker.
 */
import type { contract } from '@goldsmith/shared';
import type { Handler } from '../pipeline/registry.js';
import { approvalsOf, pickerTemplates, templateView } from './broadcast-store.js';

export const listBroadcastTemplates: Handler<typeof contract.listBroadcastTemplates> = async (tx, ctx) => {
  const templates = await pickerTemplates(tx.client, ctx.shop);
  const approvals = await approvalsOf(
    tx.client,
    ctx.shop,
    templates.map((t) => t.provider_template_name),
  );
  return { ok: true, items: templates.map((t) => templateView(t, approvals)) };
};
