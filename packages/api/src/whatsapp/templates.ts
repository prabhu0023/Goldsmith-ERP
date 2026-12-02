/**
 * WhatsApp templates (EP-12-S2, S11). The owner registers a template: the text check (English
 * only, no price), the secret variable positions, submission to the provider, the row stored
 * pending with the provider's template id, and the audit entry. Its status changes only from
 * the provider's status updates (applyTemplateStatus, called by the webhook job), audited as the
 * WhatsApp intake (System).
 */
import {
  checkTemplateText,
  type contract,
  DomainError,
  metaTemplateCategory,
  type TemplatePurpose,
  type TemplateStatus,
  templateVariableCount,
} from '@goldsmith/shared';
import type pg from 'pg';
import { appendAudit, auditChange, SYSTEM_ACTORS } from '../audit/audit-writer.js';
import type { ShopContext } from '../db/shop-context.js';
import { ValidationError } from '../pipeline/api-errors.js';
import { clampPageSize, decodeCursor, encodeCursor } from '../pipeline/paging.js';
import type { Handler } from '../pipeline/registry.js';
import { type WhatsAppProvider, WhatsAppProviderError } from './provider.js';
type Queryable = pg.Pool | pg.PoolClient;
export const NOT_CONNECTED_TEMPLATE = 'WhatsApp is not connected, so the template was not registered.';
/**
 * The 1-based secret positions (EP-12-S11): as given, or for an edit token the last variable
 * (its body ends with the code); none otherwise. A position past the last variable is refused.
 */
export function secretPositions(purpose: TemplatePurpose, body: string, given: readonly number[] | undefined): number[] {
  const count = templateVariableCount(body);
  if (given !== undefined) {
    const bad = given.find((n) => n > count);
    if (bad !== undefined) throw new ValidationError('secretVariables', `The body has no variable {{${bad}}}.`);
    return [...new Set(given)].sort((a, b) => a - b);
  }
  return purpose === 'edit_token' && count > 0 ? [count] : [];
}
export function createWhatsAppTemplate(provider: WhatsAppProvider | undefined): Handler<typeof contract.createWhatsAppTemplate> {
  return async (tx, ctx, input) => {
    if (!provider) throw new DomainError(NOT_CONNECTED_TEMPLATE);
    checkTemplateText(input.language, input.body);
    // Two owners registering one name at once: the second waits here for the first to commit and
    // then finds the name taken, so Meta never gets a template the database does not keep.
    await tx.client.query("select pg_advisory_xact_lock(hashtext('whatsapp_template:' || $1 || ':' || $2))", [ctx.shop.shopId, input.name]);
    const taken = await tx.client.query('select 1 from whatsapp_templates where shop_id = $1 and name = $2', [ctx.shop.shopId, input.name]);
    if (taken.rows.length > 0) throw new ValidationError('name', `A WhatsApp template named ${input.name} already exists.`);
    const secrets = secretPositions(input.purpose, input.body, input.secretVariables);
    let registered: Awaited<ReturnType<WhatsAppProvider['registerTemplate']>>;
    try {
      registered = await provider.registerTemplate({
        name: input.name,
        category: metaTemplateCategory(input.purpose),
        language: input.language,
        body: input.body,
        examples: input.examples,
      });
    } catch (err) {
      if (err instanceof WhatsAppProviderError) {
        throw new DomainError(`The WhatsApp provider did not take the template ${input.name}: ${err.message}`);
      }
      throw err;
    }
    await tx.client.query(
      `insert into whatsapp_templates (shop_id, name, purpose, language, body, secret_variables, provider_template_id, status,
         created_at, updated_at)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $9)`,
      [ctx.shop.shopId, input.name, input.purpose, input.language, input.body, secrets, registered.providerTemplateId, registered.status, ctx.at],
    );
    await auditChange(tx, ctx, {
      kind: 'whatsapp_template_registered',
      entityType: 'whatsapp_template',
      entityId: input.name,
      summary: `WhatsApp template ${input.name} registered`,
      before: null,
      after: { status: registered.status, purpose: input.purpose },
    });
    return { ok: true, id: input.name };
  };
}
interface TemplateListRow {
  id: string;
  name: string;
  purpose: TemplatePurpose;
  language: string;
  status: TemplateStatus;
  rejection_reason: string | null;
  updated_at: Date;
  page_sort: string;
}
/** List Templates (EP-12-S2 AC4): newest change first, 50 per page by cursor. */
export const listWhatsAppTemplates: Handler<typeof contract.listWhatsAppTemplates> = async (tx, ctx, input) => {
  const pageSize = clampPageSize(input.pageSize);
  const params: unknown[] = [ctx.shop.shopId];
  let after = '';
  if (input.cursor !== undefined) {
    const [sortText, id] = decodeCursor(input.cursor);
    params.push(sortText, id);
    after = ' and (updated_at, id) < ($2::timestamptz, $3::uuid)';
  }
  params.push(pageSize + 1);
  const { rows } = await tx.client.query<TemplateListRow>(
    `select id, name, purpose, language, status, rejection_reason, updated_at, updated_at::text as page_sort
       from whatsapp_templates
      where shop_id = $1${after}
      order by updated_at desc, id desc
      limit $${params.length}`,
    params,
  );
  const page = rows.slice(0, pageSize);
  const last = page.at(-1);
  return {
    ok: true,
    items: page.map((r) => ({
      name: r.name,
      purpose: r.purpose,
      language: r.language,
      status: r.status,
      rejectionReason: r.rejection_reason,
      updatedAt: r.updated_at.toISOString(),
    })),
    nextCursor: rows.length > pageSize && last ? encodeCursor([last.page_sort, last.id]) : null,
    pageSize,
  };
};
export interface TemplateStatusUpdate {
  /** Meta's template id, or the template name when the update carries no id. */
  providerTemplateId?: string;
  name?: string;
  status: TemplateStatus;
  reason?: string | null;
  /** The server clock's time; updated_at is set from it (EP-12-S2 AC2). */
  at: Date;
}
/**
 * Apply a provider status update (EP-12-S2 AC2, AC3): the status, the rejection reason (kept on
 * a rejection, cleared otherwise) and updated_at, with a System audit entry holding before and
 * after status. An unknown template or the same status again writes nothing; returns whether a
 * row changed.
 */
export async function applyTemplateStatus(client: Queryable, shop: ShopContext, update: TemplateStatusUpdate): Promise<boolean> {
  const { rows } = await client.query<{ id: string; name: string; status: TemplateStatus }>(
    `select id, name, status from whatsapp_templates
      where shop_id = $1 and (provider_template_id = $2 or ($2::text is null and name = $3))
      for update`,
    [shop.shopId, update.providerTemplateId ?? null, update.name ?? null],
  );
  const row = rows[0];
  if (!row || row.status === update.status) return false;
  const reason = update.status === 'rejected' ? (update.reason ?? null) : null;
  await client.query('update whatsapp_templates set status = $3, rejection_reason = $4, updated_at = $5 where shop_id = $1 and id = $2', [
    shop.shopId,
    row.id,
    update.status,
    reason,
    update.at,
  ]);
  await appendAudit(client, {
    shopId: shop.shopId,
    at: update.at,
    actor: { kind: 'system', name: SYSTEM_ACTORS.whatsappIntake },
    kind: 'whatsapp_template_status_changed',
    entityType: 'whatsapp_template',
    entityId: row.name,
    summary: `WhatsApp template ${row.name} is now ${update.status}`,
    reason,
    before: { status: row.status },
    after: { status: update.status },
  });
  return true;
}
