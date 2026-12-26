/**
 * Helpers for the EP-25 edit proposal tests. The default harness is the production app (contract,
 * handlers, permission check, the goldsmith_app role) with Sanjay Seth (owner), Rajesh Verma (the
 * harness staff user), Deepak Rao (staff) and Vijay Kumar (karigar). `fixtures: true` serves the
 * edit operations next to the fixture sale and moves (sellPiece, movePieceState), behind the
 * production permission check, for the void stories until EP-26 and EP-27 exist.
 */
import { OPERATION_AUDIT_KINDS, OPERATION_RULES } from '@goldsmith/shared';
import { matrixPermissionCheck } from '../../src/auth/permission-check.js';
import { loadConfig } from '../../src/config.js';
import { insertScoped } from '../../src/db/shop-context.js';
import { createEditHandlers, type EditHandlerDeps } from '../../src/edits/index.js';
import type { HandlerMap } from '../../src/pipeline/registry.js';
import { readPiece } from '../../src/services/read-piece.js';
import { type Harness, type HarnessOptions, newSession, newUser, SERVER_NOW, startHarness } from '../support/api-harness.js';
import { type MutableClock, mutableClock } from '../support/test-clock.js';
import { addPurity } from '../reference/reference-test-helpers.js';
import { STOCK_AUDIT_KINDS } from '../stock/stock-test-helpers.js';
import { FakeEditTokenSender } from './fake-edit-token-sender.js';
export interface Person {
  id: string;
  session: string;
}
export interface EditsHarness extends Harness {
  clock: MutableClock;
  /** Every token sent to the owner, digits included. */
  tokens: FakeEditTokenSender;
  owner: Person;
  rajesh: Person;
  deepak: Person;
  karigar: Person;
}
export interface EditsHarnessOptions extends HarnessOptions {
  /** Serve the edit operations with the fixture operations instead of the production app. */
  fixtures?: boolean;
}
/** The purities every edits shop has: 22K and 18K active, 14K retired. */
export const PURITIES = {
  k22: { code: 'PUR-001', label: '22K', fineness: 916 },
  k18: { code: 'PUR-002', label: '18K', fineness: 750 },
  k14: { code: 'PUR-009', label: '14K', fineness: 585, status: 'retired' as const },
};
/** The fixture operations have no permission rule; everything else goes through the production check. */
const fixtureAwarePermissions = (operation: string, actor: Parameters<typeof matrixPermissionCheck>[1]) => {
  if (Object.hasOwn(OPERATION_RULES, operation)) return matrixPermissionCheck(operation, actor);
};
/** The harness SESSION_SECRET, the key of the token hash. */
export const TEST_TOKEN_SECRET = 'test-only-session-secret-0123456789abcdef';

/**
 * The edit operations for a fixtures harness; their pool is filled in once the harness has started
 * (the handlers read their deps when they run).
 */
export function fixtureEditHandlers(deps: EditHandlerDeps): HandlerMap {
  return createEditHandlers(deps) as HandlerMap;
}

export async function startEditsHarness(options: EditsHarnessOptions = {}): Promise<EditsHarness> {
  const { fixtures, ...rest } = options;
  const clock = mutableClock(SERVER_NOW);
  const tokens = rest.editTokens instanceof FakeEditTokenSender ? rest.editTokens : new FakeEditTokenSender();
  // Many agrees by one owner run inside one window; only token-rate-limit.test.ts sets the owner limit.
  rest.env = { EDIT_TOKEN_PER_OWNER: '1000', ...rest.env };
  const deps: EditHandlerDeps = {
    editTokenSecret: TEST_TOKEN_SECRET,
    editTokenSender: rest.editTokens ?? tokens,
    editTokenLimits: loadConfig({
      APP_ENV: 'development',
      APP_URL: 'http://localhost:3000',
      SESSION_SECRET: TEST_TOKEN_SECRET,
      API_PORT: '0',
      ...rest.env,
    }).editTokenLimits,
  };
  const h = await startHarness(
    fixtures
      ? {
          poolSize: 20,
          clock,
          handlers: { ...fixtureEditHandlers(deps), readPiece: readPiece as HandlerMap[string] },
          permissions: fixtureAwarePermissions,
          auditKinds: { ...OPERATION_AUDIT_KINDS, ...STOCK_AUDIT_KINDS },
          ...rest,
        }
      : { production: true, poolSize: 20, clock, editTokens: tokens, ...rest },
  );
  deps.pool = h.pool;
  const person = async (name: string, role: 'owner' | 'staff' | 'karigar'): Promise<Person> => {
    const id = await newUser(h.pool, h.shop, { name, role, teams: role === 'staff' ? ['sales', 'finance'] : [] });
    return { id, session: await newSession(h.pool, h.shop, id) };
  };
  const owner = await person('Sanjay Seth', 'owner');
  const deepak = await person('Deepak Rao', 'staff');
  const karigar = await person('Vijay Kumar', 'karigar');
  for (const purity of Object.values(PURITIES)) await addPurity(h.pool, h.shop, purity);
  return Object.assign(h, { clock, tokens, owner, rajesh: { id: h.userId, session: h.session }, deepak, karigar });
}
export interface EditPieceValues {
  name?: string;
  status?: 'draft' | 'with_owner' | 'stopped' | 'in_stock' | 'billed' | 'scrapped';
  grossUnits?: number;
  stoneUnits?: number;
  stoneCount?: number | null;
  huid?: string | null;
  /** A purity code of PURITIES; the piece gets its id and label. */
  purity?: string | null;
}
/** A piece in stock (48.6500 g gross, 7.0600 g stones, 4 stones, 22K unless told otherwise); returns its uuid. */
export async function addEditPiece(h: Harness, tagNo: string, values: EditPieceValues = {}): Promise<string> {
  const status = values.status ?? 'in_stock';
  const purityCode = values.purity === undefined ? PURITIES.k22.code : values.purity;
  const purity =
    purityCode === null
      ? null
      : (
          await h.pool.query<{ id: string; label: string }>('select id, label from purities where shop_id = $1 and code = $2', [
            h.shop.shopId,
            purityCode,
          ])
        ).rows[0];
  const row = await insertScoped<{ id: string }>(h.pool, h.shop, 'pieces', {
    tag_no: tagNo,
    name: values.name ?? 'Antique Kundan Choker',
    status,
    prev_status: status === 'stopped' ? 'in_stock' : null,
    gross_units: values.grossUnits ?? 486_500,
    stone_units: values.stoneUnits ?? 70_600,
    stone_count: values.stoneCount === undefined ? 4 : values.stoneCount,
    huid: values.huid ?? null,
    purity_id: purity?.id ?? null,
    purity: purity?.label ?? null,
    in_stock_at: status === 'in_stock' ? new Date('2026-11-01T05:00:00Z') : null,
  });
  return row.id;
}
/** The epic's pieces: TAG-8841 (48.6500 g, 7.0600 g stones), TAG-9012 (stone count 4), TAG-7914 (HUID AB12CD). */
export async function addEpicPieces(h: Harness): Promise<void> {
  await addEditPiece(h, 'TAG-8841');
  await addEditPiece(h, 'TAG-9012', { name: 'Temple Jhumka', stoneCount: 4 });
  await addEditPiece(h, 'TAG-7914', { name: 'Kasu Mala', huid: 'AB12CD' });
}
export interface ProposeBody {
  tagNo: string;
  field: string;
  to: string;
  reason?: string;
}
/** Propose as `who`, with a reason that passes unless one is given. */
export const propose = (h: Harness, who: Person, body: ProposeBody) =>
  h.call('proposeEdit', { reason: 'Re-weighed on the calibrated balance this morning.', ...body }, { session: who.session });
/** Propose and expect success; returns the ED code. */
export async function proposed(h: Harness, who: Person, body: ProposeBody): Promise<string> {
  const res = await propose(h, who, body);
  if (res.status !== 200) throw new Error(`proposeEdit failed: ${JSON.stringify(res.body)}`);
  return res.body.id as string;
}
export interface EditRowView {
  code: string;
  field: string;
  status: string;
  before_units: number | null;
  after_units: number | null;
  before_count: number | null;
  after_count: number | null;
  before_text: string | null;
  after_text: string | null;
  reason: string | null;
  proposed_by_id: string | null;
  proposed_by_name: string | null;
  proposed_at: Date | null;
  decided_by_id: string | null;
  decided_by_name: string | null;
  decided_at: Date | null;
  void_reason: string | null;
  refuse_reason: string | null;
  version: number;
}
export async function editRow(h: Harness, code: string): Promise<EditRowView> {
  const { rows } = await h.pool.query<EditRowView>(
    `select code, field, status, before_units::int as before_units, after_units::int as after_units, before_count, after_count,
            before_text, after_text, reason, proposed_by_id, proposed_by_name, proposed_at, decided_by_id, decided_by_name,
            decided_at, void_reason, refuse_reason, version
       from piece_edits where shop_id = $1 and code = $2`,
    [h.shop.shopId, code],
  );
  return rows[0];
}
/** The edit codes stored on a piece, in code order. */
export async function editsOnPiece(h: Harness, tagNo: string): Promise<string[]> {
  const { rows } = await h.pool.query<{ code: string }>(
    `select e.code from piece_edits e join pieces p on p.id = e.piece_id
      where e.shop_id = $1 and p.tag_no = $2 order by e.code`,
    [h.shop.shopId, tagNo],
  );
  return rows.map((r) => r.code);
}
/** The piece's weights, stone count, HUID, purity and version. */
export async function pieceFacts(h: Harness, tagNo: string) {
  const { rows } = await h.pool.query<{
    status: string;
    gross_units: number;
    stone_units: number;
    stone_count: number | null;
    huid: string | null;
    purity: string | null;
    version: number;
  }>(
    `select status, gross_units::int as gross_units, stone_units::int as stone_units, stone_count, huid, purity, version
       from pieces where shop_id = $1 and tag_no = $2`,
    [h.shop.shopId, tagNo],
  );
  return rows[0];
}
export interface EditAuditView {
  kind: string;
  actor_name: string;
  actor_role: string;
  entity_type: string;
  entity_id: string;
  reference: string | null;
  summary: string;
  reason: string | null;
  token_reference: string | null;
  before_value: unknown;
  after_value: unknown;
}
/**
 * The audit entries of an edit, oldest first; entries of one server time (the harness clock is
 * fixed) in the order the steps happen.
 */
export async function editAuditOf(h: Harness, code: string): Promise<EditAuditView[]> {
  const { rows } = await h.pool.query<EditAuditView>(
    `select kind, actor_name, actor_role, entity_type, entity_id, reference, summary, reason, token_reference, before_value, after_value
       from audit_entries where shop_id = $1 and entity_type = 'edit' and entity_id = $2
      order by at, case kind when 'edit_proposed' then 0 when 'edit_token_sent' then 1 else 2 end, id`,
    [h.shop.shopId, code],
  );
  return rows;
}
/** An unused token row on an edit (agree is EP-25-S5); returns its id. */
export async function addOpenToken(h: Harness, code: string): Promise<string> {
  await h.pool.query(`update piece_edits set status = 'token_sent' where shop_id = $1 and code = $2`, [h.shop.shopId, code]);
  const { rows } = await h.pool.query<{ id: string }>(
    `insert into edit_tokens (shop_id, edit_id, token_hash, issued_at, expires_at)
     select shop_id, id, 'test-hash', $3, $3::timestamptz + interval '10 minutes' from piece_edits where shop_id = $1 and code = $2
     returning id`,
    [h.shop.shopId, code, SERVER_NOW],
  );
  return rows[0].id;
}
export async function tokenOf(h: Harness, id: string) {
  const { rows } = await h.pool.query<{ used_at: Date | null; used_reason: string | null }>(
    'select used_at, used_reason from edit_tokens where id = $1',
    [id],
  );
  return rows[0];
}
export interface TokenRowView {
  id: string;
  token_hash: string;
  issued_at: Date;
  expires_at: Date;
  used_at: Date | null;
  used_reason: string | null;
  expired_at: Date | null;
  attempts: number;
  sent_message_id: string | null;
}
/** The token rows of an edit, oldest first. */
export async function tokensOf(h: Harness, code: string): Promise<TokenRowView[]> {
  const { rows } = await h.pool.query<TokenRowView>(
    `select t.id, t.token_hash, t.issued_at, t.expires_at, t.used_at, t.used_reason, t.expired_at, t.attempts, t.sent_message_id
       from edit_tokens t join piece_edits e on e.id = t.edit_id
      where t.shop_id = $1 and e.code = $2 order by t.issued_at, (t.used_reason is null), t.id`,
    [h.shop.shopId, code],
  );
  return rows;
}
/** The owner agrees to the edit (ownerAgreeEdit). */
export const agree = (h: Harness, who: Person, editId: string, extra: Record<string, unknown> = {}) =>
  h.call('ownerAgreeEdit', { editId, ...extra }, { session: who.session });
/** The owner applies the edit with `token` (applyEdit). */
export const apply = (h: Harness, who: Person, editId: string, token?: string, extra: Record<string, unknown> = {}) =>
  h.call('applyEdit', { editId, ...(token === undefined ? {} : { token }), ...extra }, { session: who.session });
/** Agree as the owner and expect a sent token; returns its digits. */
export async function agreed(h: EditsHarness, editId: string): Promise<string> {
  const res = await agree(h, h.owner, editId);
  if (res.status !== 200 || res.body.sent !== true) throw new Error(`ownerAgreeEdit failed: ${JSON.stringify(res.body)}`);
  return h.tokens.digitsFor(editId);
}
/** A six-digit code that is not `digits`. */
export const otherDigits = (digits: string): string => String((Number(digits) + 1) % 1_000_000).padStart(6, '0');
/** Switch the shop rule "an edit needs a token" (EP-13-S10) on or off. */
export async function setRequireEditToken(h: Harness, on: boolean): Promise<void> {
  await h.pool.query('update settings set require_edit_token = $2 where shop_id = $1', [h.shop.shopId, on]);
}
