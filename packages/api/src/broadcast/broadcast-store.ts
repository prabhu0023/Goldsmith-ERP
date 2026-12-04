/**
 * Broadcast reads and writes shared by the EP-34 handlers: the fixed templates with their Meta
 * approval, the draft row and its attached pieces. A draft is a `broadcasts` row with status
 * 'draft'; its code (BC-<year>-NNNN) is the id the contract uses. The Meta approval of a
 * template is read from whatsapp_templates by provider name ('not_registered' when there is no
 * row); this file never stores it.
 */
import { BROADCAST_MESSAGES, type BroadcastStatus, type WISH_TEMPLATE_APPROVALS } from '@goldsmith/shared';
import type pg from 'pg';
import { nextCode } from '../db/codes.js';
import type { ShopContext } from '../db/shop-context.js';
import { NotFoundError } from '../pipeline/api-errors.js';

type Queryable = pg.Pool | pg.PoolClient;
export type TemplateApproval = (typeof WISH_TEMPLATE_APPROVALS)[number];

export interface TemplateRow {
  id: string;
  code: string;
  label: string;
  text: string;
  picker: boolean;
  purpose: 'broadcast' | 'catalogue';
  provider_template_name: string | null;
  provider_template_name_with_pieces: string | null;
}
export interface TemplateView {
  id: string;
  label: string;
  text: string;
  approval: TemplateApproval;
  approvalLine: string;
  selectable: boolean;
}

const TEMPLATE_COLUMNS = `id, code, label, text, picker, purpose, provider_template_name, provider_template_name_with_pieces`;

/** The picker's templates, in the order the screen shows them. */
export async function pickerTemplates(client: Queryable, shop: ShopContext): Promise<TemplateRow[]> {
  const { rows } = await client.query<TemplateRow>(
    `select ${TEMPLATE_COLUMNS} from broadcast_templates
      where shop_id = $1 and picker
      order by case code when 'festive' then 1 when 'new' then 2 when 'blank' then 3 else 4 end, code`,
    [shop.shopId],
  );
  return rows;
}

/** One picker template by its code; undefined for an unknown code or the catalogue template. */
export async function pickerTemplateByCode(client: Queryable, shop: ShopContext, code: string): Promise<TemplateRow | undefined> {
  const { rows } = await client.query<TemplateRow>(
    `select ${TEMPLATE_COLUMNS} from broadcast_templates where shop_id = $1 and code = $2 and picker`,
    [shop.shopId, code],
  );
  return rows[0];
}

/** The Meta approval of each provider template name; a name with no row is not_registered. */
export async function approvalsOf(
  client: Queryable,
  shop: ShopContext,
  names: ReadonlyArray<string | null>,
): Promise<Map<string, TemplateApproval>> {
  const wanted = [...new Set(names.filter((n): n is string => n !== null))];
  const result = new Map<string, TemplateApproval>(wanted.map((n) => [n, 'not_registered']));
  if (wanted.length === 0) return result;
  const { rows } = await client.query<{ name: string; status: TemplateApproval }>(
    `select name, status from whatsapp_templates where shop_id = $1 and name = any($2::text[])`,
    [shop.shopId, wanted],
  );
  for (const r of rows) result.set(r.name, r.status);
  return result;
}

/** The approval of the Meta template a draft would send: the pieces variant when pieces are attached. */
export const variantName = (t: TemplateRow, hasPieces: boolean): string | null =>
  hasPieces ? t.provider_template_name_with_pieces : t.provider_template_name;

export function templateView(t: TemplateRow, approvals: ReadonlyMap<string, TemplateApproval>): TemplateView {
  const approval: TemplateApproval =
    t.provider_template_name === null ? 'not_registered' : (approvals.get(t.provider_template_name) ?? 'not_registered');
  const selectable = approval === 'approved';
  return {
    id: t.code,
    label: t.label,
    text: t.text,
    approval,
    approvalLine: selectable ? BROADCAST_MESSAGES.approved : BROADCAST_MESSAGES.waitingApproval,
    selectable,
  };
}

/** The sentence for a save or send that carries an older version of a broadcast. */
export const BROADCAST_CONFLICT = 'Someone else changed this broadcast. Reload and try again.';
export interface DraftRow {
  id: string;
  code: string;
  /** Null for a draft made from the ageing alert until an audience is picked. */
  audience: string | null;
  message: string | null;
  template_id: string | null;
  status: BroadcastStatus;
  version: number;
  created_by_user_id: string | null;
  scheduled_for: Date | null;
}

/** A broadcast by its code, or NotFoundError; `lock` takes the row for the rest of the transaction. */
export async function readBroadcastRow(client: Queryable, shop: ShopContext, code: string, lock = false): Promise<DraftRow> {
  const { rows } = await client.query<DraftRow>(
    `select id, code, audience, message, template_id, status, version, created_by_user_id, scheduled_for from broadcasts
      where shop_id = $1 and code = $2${lock ? ' for update' : ''}`,
    [shop.shopId, code],
  );
  if (!rows[0]) throw new NotFoundError('Broadcast', code);
  return rows[0];
}

export async function templateById(client: Queryable, shop: ShopContext, id: string): Promise<TemplateRow | undefined> {
  const { rows } = await client.query<TemplateRow>(`select ${TEMPLATE_COLUMNS} from broadcast_templates where shop_id = $1 and id = $2`, [
    shop.shopId,
    id,
  ]);
  return rows[0];
}

/** The next broadcast code, BC-<year>-NNNN. */
export const nextBroadcastCode = (client: Queryable, shop: ShopContext, at: Date): Promise<string> =>
  nextCode(client, shop, { table: 'broadcasts', prefix: `BC-${at.getUTCFullYear()}`, pad: 4 });

export interface AttachedPiece {
  tag_no: string;
  name: string;
  purity: string | null;
  status: string;
  pure_units: number;
  photo_file_id: string | null;
}

/** The pieces attached to a broadcast, in order. */
export async function attachedPieces(client: Queryable, shop: ShopContext, broadcastId: string): Promise<AttachedPiece[]> {
  const { rows } = await client.query<Omit<AttachedPiece, 'pure_units'> & { pure_units: string }>(
    `select p.tag_no, p.name, p.purity, p.status, (p.gross_units - p.stone_units)::text as pure_units,
            (select f.code from attachments a join stored_files f on f.shop_id = a.shop_id and f.id = a.file_id
              where a.shop_id = p.shop_id and a.piece_id = p.id and a.owner_type = 'piece' and a.role = 'photo'
                and f.removed_at is null
              order by a.position limit 1) as photo_file_id
       from broadcast_pieces bp
       join pieces p on p.shop_id = bp.shop_id and p.id = bp.piece_id
      where bp.shop_id = $1 and bp.broadcast_id = $2
      order by bp.position`,
    [shop.shopId, broadcastId],
  );
  return rows.map((r) => ({ ...r, pure_units: Number(r.pure_units) }));
}
