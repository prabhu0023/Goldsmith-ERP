/**
 * List My notifications (EP-11-S10, S11): the caller's own in-app notices, newest first, 50 per
 * page by cursor, with the unread count. A notice whose rendering failed (missing variable) is
 * not listed. With `grouped`, the owner also gets the page split into the four groups in the order
 * he answers them, each with the counts over all his notices; the late group is told by the
 * clock, the info group has no actions. Any other role gets `groups: null` (S11 AC5).
 */
import {
  type contract,
  NOTICE_GROUPS,
  type NoticeGroup,
  type RoleId,
  type TemplateVariables,
} from '@goldsmith/shared';
import { clampPageSize, decodeCursor, encodeCursor } from '../pipeline/paging.js';
import { ValidationError } from '../pipeline/api-errors.js';
import type { Handler } from '../pipeline/registry.js';
import { renderNotice } from './notification-store.js';

interface ListRow {
  id: string;
  code: string;
  kind: string;
  notice_group: NoticeGroup;
  entity_type: string | null;
  entity_id: string | null;
  variables: TemplateVariables;
  created_at: Date;
  read_at: Date | null;
  page_sort: string;
  t_subject: string | null;
  t_text: string;
  t_body: string | null;
  t_ref: string | null;
}

/** The screen a notice opens, by entity type (route ids of the web's nav). */
function routeOf(entityType: string | null, role: RoleId): string | null {
  if (entityType === 'piece_edit') return role === 'karigar' ? null : 'edit-apply';
  if (entityType === 'lead') return role === 'karigar' ? null : 'leads';
  if (entityType === 'approval') return role === 'karigar' ? null : 'approval-memo';
  if (entityType === 'karigar_job') return role === 'karigar' ? 'k-jobs' : null;
  return null;
}

const GROUP_FACTS: Record<NoticeGroup, { toldBy: 'clock' | 'person' | null; actions: boolean }> = {
  signature: { toldBy: 'person', actions: true },
  stopped: { toldBy: 'person', actions: true },
  late: { toldBy: 'clock', actions: true },
  info: { toldBy: null, actions: false },
};

export const listMyNotifications: Handler<typeof contract.listMyNotifications> = async (tx, ctx, input) => {
  const pageSize = clampPageSize(input.pageSize);
  const params: unknown[] = [ctx.shop.shopId, ctx.by.id];
  let after = '';
  if (input.cursor !== undefined) {
    const [sortText, id] = decodeCursor(input.cursor);
    params.push(sortText, id);
    after = ' and (n.created_at, n.id) < ($3::timestamptz, $4::uuid)';
  }
  params.push(pageSize + 1);
  const { rows } = await tx.client
    .query<ListRow>(
      `select n.id, n.code, n.kind, n.notice_group, n.entity_type, n.entity_id, n.variables, n.created_at, n.read_at,
              n.created_at::text as page_sort,
              t.subject as t_subject, t.text as t_text, t.body as t_body, t.whatsapp_template_ref as t_ref
         from notifications n
         join notification_templates t on t.shop_id = n.shop_id and t.id = n.template_id
        where n.shop_id = $1 and n.recipient_user_id = $2 and n.channel = 'app' and n.status <> 'failed'${after}
        order by n.created_at desc, n.id desc
        limit $${params.length}`,
      params,
    )
    .catch((err: unknown) => {
      if (input.cursor !== undefined && String((err as { code?: unknown }).code ?? '').startsWith('22')) {
        throw new ValidationError('cursor', 'The cursor is not valid. Start again from the first page.');
      }
      throw err;
    });
  const page = rows.slice(0, pageSize);
  const last = page.at(-1);
  const nextCursor = rows.length > pageSize && last ? encodeCursor([last.page_sort, last.id]) : null;
  const items = page.map((r) => ({
    id: r.code,
    kind: r.kind,
    group: r.notice_group,
    text: renderNotice(
      { id: '', kind: r.kind, group: r.notice_group, subject: r.t_subject, text: r.t_text, body: r.t_body, whatsappRef: r.t_ref },
      r.variables,
    ).text,
    entityType: r.entity_type,
    entityId: r.entity_id,
    route: routeOf(r.entity_type, ctx.by.role),
    createdAt: r.created_at.toISOString(),
    readAt: r.read_at?.toISOString() ?? null,
  }));
  const counts = await tx.client.query<{ notice_group: NoticeGroup; total: string; unread: string }>(
    `select notice_group, count(*) as total, count(*) filter (where read_at is null) as unread
       from notifications
      where shop_id = $1 and recipient_user_id = $2 and channel = 'app' and status <> 'failed'
      group by notice_group`,
    [ctx.shop.shopId, ctx.by.id],
  );
  const byGroup = new Map(counts.rows.map((c) => [c.notice_group, { count: Number(c.total), unread: Number(c.unread) }]));
  const unreadCount = [...byGroup.values()].reduce((sum, c) => sum + c.unread, 0);
  const groups =
    input.grouped && ctx.by.role === 'owner'
      ? NOTICE_GROUPS.map((group) => ({
          group,
          count: byGroup.get(group)?.count ?? 0,
          unreadCount: byGroup.get(group)?.unread ?? 0,
          ...GROUP_FACTS[group],
          items: items.filter((i) => i.group === group),
        }))
      : null;
  return { ok: true, items, nextCursor, pageSize, unreadCount, groups };
};
