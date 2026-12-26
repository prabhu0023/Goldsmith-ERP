/**
 * Fills an empty database with the web prototype's data (EP-02-S13), in one transaction.
 * Prototype ids (TAG-8841, BATCH-2026-044, KG-02) go into tag_no / code; every row gets a new
 * uuid. Demo times are moved so the demo "now" (DEMO_BASE) is the seeding moment. Weights are
 * converted from the gram text to integer units of 0.0001 g. Not carried over: heldForLeadId,
 * edit tokens, the id counter and the last-used scale.
 *
 * With object storage (EP-09-S13) the four bundled JPEGs of packages/web/src/assets/images/ become
 * stored files (uploaded by "Seed", class standard) with thumbnail and display copies under
 * `seed/<sha256>` keys, so a second seed overwrites the same 12 objects. The objects are written
 * before the transaction; inside it the prototype's piece photos, order copy reference images and
 * job reference images become attachment rows (no audit entries: seed data is not a user action).
 * Without storage the files are skipped.
 *
 * The five reference lists (EP-15-S2) are filled from the prototype values (purities, styles,
 * specialties, inclusion types) and the distinct piece and manifest kinds (categories). Seeded
 * text is mapped to entries by trimmed, case-insensitive name; a seeded value that matches no
 * entry is added and named in one log line, so no reference is left empty.
 *
 * Categories are the owner's five (Chettinad, Semi Nakas, E.F, Cash, Nakas), then the five more of the
 * touch-estimate list (flat, no sub-types): the prototype's eleven kinds are filed under the first five
 * before seeding (demo-categories.ts), so none is seeded as a category and no piece is filed under the
 * later five. Pieces get a sub-type where one fits.
 */
import { createHash, randomUUID } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import {
  AUDIT_ACTION_ENTITY,
  DEFAULT_PIECE_CATEGORIES,
  DEFAULT_SET_TYPES,
  DEMO_BASE,
  ESTIMATE_CATEGORY_NAMES,
  type FileOwnerType,
  type FileRole,
  gramsToUnits,
  normaliseCustomerPhone,
  normaliseIndianMobile,
  occasionYear,
  PROTOTYPE_INCLUSION_TYPES,
  PROTOTYPE_PURITIES,
  PROTOTYPE_STYLES,
  REFERENCE_CODE_PREFIX,
  shopDate,
  SUB_TYPE_CODE_PREFIX,
} from '@goldsmith/shared';
import type pg from 'pg';
import type { AppEnv } from '../../config.js';
import type { ObjectStorage } from '../../files/object-storage.js';
import { insertFileRow, type PreparedFile, putFileObjects, type StoredFileRef } from '../../files/store-file.js';
import type { Tx } from '../../pipeline/operation-transaction.js';
import { nextCode } from '../codes.js';
import { insertScoped, loadShopContext } from '../shop-context.js';
import { withTransaction } from '../transaction.js';
import { withDemoCategories } from './demo-categories.js';
import { loadPrototypeState } from './prototype-loader.js';

export const SHOP_NAME = 'Jai Gulab Dev Jewellers';
/** The staff with the QC check switched on: Rajesh Verma (ST-01). Deepak Rao (ST-02) is a normal staff member. */
export const QC_STAFF_CODES: readonly string[] = ['ST-01'];

/** Every table the seed fills, in the order it fills them (the count table follows it). */
export const SEEDED_TABLES = [
  'shops',
  'locations',
  'settings',
  'scales',
  'categories',
  'category_sub_types',
  'styles',
  'purities',
  'inclusion_types',
  'specialties',
  'set_types',
  'karigars',
  'karigar_specialties',
  'staff_members',
  'users',
  'seller_sales_counts',
  'consent_events',
  'customers',
  'customer_history',
  'stock_outs',
  'pieces',
  'piece_edits',
  'parcels',
  'parcel_weighings',
  'parcel_manifest_rows',
  'parcel_qc_ticks',
  'leads',
  'lead_items',
  'lead_fields',
  'karigar_jobs',
  'order_copies',
  'stored_files',
  'attachments',
  'metal_pools',
  'pool_entries',
  'problems',
  'scrap_requests',
  'stock_out_pieces',
  'audit_entries',
  'broadcasts',
  'broadcast_recipients',
  'broadcast_pieces',
  'wishes',
] as const;

export class SeedRefusedError extends Error {
  override readonly name = 'SeedRefusedError';
}

type Queryable = pg.Pool | pg.PoolClient;

/** Row count of every seeded table. */
export async function countRows(client: Queryable): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  for (const table of SEEDED_TABLES) {
    counts[table] = (await client.query<{ n: number }>(`select count(*) as n from ${table}`)).rows[0].n;
  }
  return counts;
}

function units(g: number, what: string): number {
  const r = gramsToUnits(String(g));
  if (!r.ok) throw new Error(`${what}: ${r.error}`);
  return r.units;
}

const unitsOrNull = (g: number | null, what: string): number | null => (g === null ? null : units(g, what));

export interface SeedOptions {
  appEnv: AppEnv;
  now?: Date;
  /** Where the seed images go; without it they are skipped. */
  storage?: ObjectStorage;
  /** Info lines ("File storage is not configured: …"). */
  log?: (line: string) => void;
}

/** Same depth from src/db/seed and dist/db/seed. */
const SEED_IMAGES_DIR = new URL('../../../../web/src/assets/images/', import.meta.url);
export const SEED_UPLOADER = 'Seed';
const OWNER_COLUMNS: Record<FileOwnerType, string> = {
  piece: 'piece_id',
  order_copy: 'order_copy_id',
  job: 'job_id',
  lead: 'lead_id',
  piece_set: 'piece_set_id',
};

interface SeedImage {
  /** The file name, which the prototype loader puts in photos / refImages / refImage. */
  name: string;
  prepared: PreparedFile;
}

/** Write every bundled JPEG and its copies under seed/<sha256> keys. */
async function putSeedImages(storage: ObjectStorage, log: (line: string) => void): Promise<SeedImage[]> {
  const names = (await readdir(SEED_IMAGES_DIR)).filter((n) => n.endsWith('.jpg')).sort();
  const images: SeedImage[] = [];
  for (const name of names) {
    const bytes = await readFile(new URL(name, SEED_IMAGES_DIR));
    const key = `seed/${createHash('sha256').update(bytes).digest('hex')}`;
    images.push({ name, prepared: await putFileObjects({ storage, log }, bytes, 'image/jpeg', key) });
  }
  return images;
}

/** The prototype keeps a karigar's specialties as one text ("Kundan and Polki"); the table has one row each. */
function splitSpecialties(text: string | null): string[] {
  const names = (text ?? '')
    .split(/\s*,\s*|\s+and\s+/i)
    .map((n) => n.trim())
    .filter((n) => n !== '');
  return [...new Set(names)];
}
type ListTable = 'categories' | 'styles' | 'purities' | 'inclusion_types' | 'specialties' | 'set_types';
const LIST_PREFIX: Record<ListTable, string> = {
  categories: REFERENCE_CODE_PREFIX.categories,
  styles: REFERENCE_CODE_PREFIX.styles,
  purities: REFERENCE_CODE_PREFIX.purities,
  inclusion_types: REFERENCE_CODE_PREFIX.inclusionTypes,
  specialties: REFERENCE_CODE_PREFIX.specialties,
  set_types: REFERENCE_CODE_PREFIX.setTypes,
};
/** The match key of a list entry name: trimmed and lower-cased. */
const nameKey = (name: string): string => name.trim().toLowerCase();
/** Seed an empty database; returns the row count of every seeded table. */
export async function seedPrototype(pool: pg.Pool, options: SeedOptions): Promise<Record<string, number>> {
  if (options.appEnv === 'production') throw new SeedRefusedError('db:seed is refused when APP_ENV=production');
  const log = options.log ?? (() => {});
  const { state, subTypeOfPiece } = withDemoCategories(await loadPrototypeState());
  const now = options.now ?? new Date();
  const offset = now.getTime() - DEMO_BASE;
  const time = (ms: number | null): Date | null => (ms === null ? null : new Date(ms + offset));
  const seedImages = options.storage ? await putSeedImages(options.storage, log) : undefined;
  if (!seedImages) log('File storage is not configured: seed images skipped.');
  const hooks: Array<() => void | Promise<void>> = [];
  const counts = await withTransaction(pool, async (client) => {
    await client.query('lock table shops in exclusive mode');
    const existing = (await client.query<{ n: number }>('select count(*) as n from shops')).rows[0].n;
    if (existing > 0) {
      throw new SeedRefusedError(
        'The database already has a shop; db:seed only fills an empty database (run npm run db:reset first).',
      );
    }
    await client.query('set constraints all deferred');

    // One new uuid per prototype id, assigned up front so rows can point at rows written later.
    const ids = new Map<string, string>();
    const assign = (kind: string, protoId: string) => ids.set(`${kind}:${protoId}`, randomUUID());
    const ref = (kind: string, protoId: string): string => {
      const id = ids.get(`${kind}:${protoId}`);
      if (!id) throw new Error(`Seed refers to unknown ${kind} ${protoId}`);
      return id;
    };
    const refOrNull = (kind: string, protoId: string | null) => (protoId === null ? null : ref(kind, protoId));
    for (const s of state.scales) assign('scale', s.id);
    for (const k of state.karigars) assign('karigar', k.id);
    for (const s of state.staff) assign('staff', s.id);
    for (const c of state.customers) assign('customer', c.id);
    for (const s of state.stockOuts) assign('stockOut', s.id);
    for (const p of state.pieces) assign('piece', p.id);
    for (const p of state.parcels) assign('parcel', p.id);
    for (const l of state.leads) {
      assign('lead', l.id);
      for (const item of l.items) assign('leadItem', item.id);
    }
    for (const j of state.jobs) assign('job', j.id);
    for (const o of state.orderCopies) assign('orderCopy', o.id);

    const shopId = randomUUID();
    await client.query('insert into shops (id, name) values ($1, $2)', [shopId, SHOP_NAME]);
    const ctx = await loadShopContext(client, shopId);
    const ins = (table: string, values: Record<string, unknown>) => insertScoped(client, ctx, table, values);

    const s = state.settings;
    await client.query(
      `update settings set pricing_enabled = $2, lead_sla_hours = $3, require_edit_token = $4,
         notify_whatsapp = $5, notify_app = $6, notify_email = $7, late_lead_audience = $8, auto_send_wishes = $9
       where shop_id = $1`,
      [
        shopId,
        s.pricingEnabled,
        s.leadSlaHours,
        s.requireEditToken,
        s.notifyChannels.whatsapp,
        s.notifyChannels.app,
        s.notifyChannels.email,
        s.lateLeadAudience,
        s.autoSendWishes,
      ],
    );

    for (const sc of state.scales) {
      await ins('scales', {
        id: ref('scale', sc.id),
        code: sc.id,
        name: sc.name,
        readability_units: units(sc.readabilityG, `scale ${sc.id} readability`),
        capacity_units: units(sc.capacityG, `scale ${sc.id} capacity`),
      });
    }

    // Reference lists (EP-15-S2): entries by match key, per list, in the order they were added.
    const listEntries: Record<ListTable, Map<string, string>> = {
      categories: new Map(),
      styles: new Map(),
      purities: new Map(),
      inclusion_types: new Map(),
      specialties: new Map(),
      set_types: new Map(),
    };
    const addedFromSeed: Record<ListTable, string[]> = { categories: [], styles: [], purities: [], inclusion_types: [], specialties: [], set_types: [] };
    const addEntry = async (table: ListTable, name: string, extra: Record<string, unknown> = {}, fromSeed = false) => {
      const key = nameKey(name);
      const found = listEntries[table].get(key);
      if (found) return found;
      const code = await nextCode(client, ctx, { table, prefix: LIST_PREFIX[table] });
      const row = await ins(table, { code, name: name.trim(), status: 'active', sort_order: listEntries[table].size + 1, ...extra });
      listEntries[table].set(key, row.id as string);
      if (fromSeed) addedFromSeed[table].push(name.trim());
      return row.id as string;
    };
    /** The entry for seeded text; a value on no list is added. Empty text is no entry. */
    const entryFor = async (table: ListTable, text: string | null | undefined): Promise<string | null> => {
      if (!text || text.trim() === '') return null;
      const found = listEntries[table].get(nameKey(text));
      if (found) return found;
      if (table === 'purities') throw new Error(`Seed purity ${text} is not a prototype purity; its fineness is unknown`);
      if (table === 'inclusion_types') throw new Error(`Seed inclusion type ${text} has no unit`);
      return addEntry(table, text, {}, true);
    };
    for (const p of PROTOTYPE_PURITIES) await addEntry('purities', p.label, { label: p.label, fineness: p.fineness });
    for (const name of PROTOTYPE_STYLES) await addEntry('styles', name);
    for (const name of PROTOTYPE_STYLES) await addEntry('specialties', name);
    for (const name of DEFAULT_SET_TYPES) await addEntry('set_types', name);
    for (const it of PROTOTYPE_INCLUSION_TYPES) await addEntry('inclusion_types', it.name, { unit: it.unit, kundan_only: it.kundanOnly });
    for (const p of state.pieces) await entryFor('styles', p.style);
    const subTypeIds = new Map<string, string>();
    // The shop's default categories and their sub-types come first, so they are CAT-001 to CAT-005.
    for (const category of DEFAULT_PIECE_CATEGORIES) {
      const categoryId = await addEntry('categories', category.name);
      for (const [i, subType] of category.subTypes.entries()) {
        const code = await nextCode(client, ctx, { table: 'category_sub_types', prefix: SUB_TYPE_CODE_PREFIX });
        const row = await ins('category_sub_types', { category_id: categoryId, code, name: subType, status: 'active', sort_order: i + 1 });
        subTypeIds.set(`${categoryId}:${nameKey(subType)}`, row.id as string);
      }
    }
    // The eight categories of touch estimates follow the five, as a flat list; no piece is moved to them.
    for (const name of ESTIMATE_CATEGORY_NAMES) if (!listEntries.categories.has(nameKey(name))) await addEntry('categories', name);
    for (const p of state.pieces) await entryFor('categories', p.kind);
    for (const pc of state.parcels) for (const m of pc.manifest) await entryFor('categories', m.kind);
    for (const k of state.karigars) for (const name of splitSpecialties(k.specialty)) await entryFor('specialties', name);
    const addedLines = (Object.keys(addedFromSeed) as ListTable[])
      .filter((table) => addedFromSeed[table].length > 0)
      .map((table) => `${table} ${addedFromSeed[table].join(', ')}`);
    if (addedLines.length > 0) log(`Reference entries added from seed data: ${addedLines.join('; ')}.`);
    for (const k of state.karigars) {
      const karigarId = ref('karigar', k.id);
      await ins('karigars', {
        id: karigarId,
        code: k.id,
        name: k.name,
        phone: normaliseIndianMobile(k.phone) ?? k.phone,
        email: `${k.id.toLowerCase()}@example.com`,
        language: k.language,
        wastage_bp: Math.round(k.wastagePct * 100),
        status: 'active',
        open_since: k.openSince,
      });
      for (const [position, specialty] of splitSpecialties(k.specialty).entries()) {
        await ins('karigar_specialties', {
          karigar_id: karigarId,
          specialty,
          position,
          specialty_id: await entryFor('specialties', specialty),
        });
      }
    }

    for (const st of state.staff) {
      await ins('staff_members', {
        id: ref('staff', st.id),
        code: st.id,
        name: st.name,
        role: st.role,
        login: st.login,
        phone: st.phone,
        sales_count: st.salesCount,
      });
    }

    // One sign-in account per staff member and karigar; EP-04 activates them.
    const userByName = new Map<string, string>();
    const addUser = async (values: Record<string, unknown>) => {
      const row = await ins('users', { ...values, status: 'pending_activation' });
      userByName.set(values.name as string, row.id as string);
    };
    const userId = (name: string): string => {
      const id = userByName.get(name);
      if (id === undefined) throw new Error(`Seed: no user named ${name}`);
      return id;
    };
    for (const st of state.staff) {
      await addUser({
        name: st.name,
        phone: st.phone,
        email: `${(st.login || st.id).toLowerCase()}@example.com`,
        role: st.role,
        code: st.id,
        can_qc: QC_STAFF_CODES.includes(st.id),
        teams: st.role === 'staff' ? ['sales', 'finance'] : [],
      });
    }
    // Sale counts live on seller_sales_counts, not on users (their bump_version trigger would fail an owner's open edit).
    for (const st of state.staff) {
      await ins('seller_sales_counts', { user_id: userId(st.name), sales_count: st.salesCount });
    }
    for (const k of state.karigars) {
      await addUser({
        name: k.name,
        phone: k.phone,
        email: `${k.id.toLowerCase()}@example.com`,
        role: 'karigar',
        karigar_id: ref('karigar', k.id),
        code: k.id,
      });
    }

    for (const c of state.customers) {
      const customerId = ref('customer', c.id);
      await ins('customers', {
        id: customerId,
        code: c.id,
        name: c.name,
        phone: normaliseCustomerPhone(c.phone) ?? c.phone,
        city: c.city,
        customer_group: c.group,
        dob: c.dob,
        anniversary: c.anniversary,
        opted_in: c.optedIn,
        notes: c.notes,
        budget_inr: c.budgetINR,
        spent_inr: c.spentINR,
      });
      // Opt-ins the prototype already holds have no recorded event: one import event each, at the seed time.
      if (c.optedIn) {
        await ins('consent_events', { customer_id: customerId, kind: 'opt_in', source: 'import', recorded_by: null, at: now });
      }
      for (const [position, h] of c.history.entries()) {
        await ins('customer_history', {
          customer_id: customerId,
          position,
          code: h.id,
          name: h.name,
          tag_no: h.tag,
          pure_units: units(h.pureG, `customer ${c.id} history ${h.id}`),
          on_at: time(h.on),
        });
      }
    }

    for (const so of state.stockOuts) {
      await ins('stock_outs', {
        id: ref('stockOut', so.id),
        code: so.id,
        seller_user_id: userId(so.sellerName),
        actor_user_id: userId(so.sellerName),
        billing_ref: so.ref,
        invoice_no: so.invoiceNo,
        at: time(so.at),
        amount_inr: so.amountINR,
      });
    }

    for (const p of state.pieces) {
      const pieceId = ref('piece', p.id);
      const pieceCategoryId = await entryFor('categories', p.kind);
      const subTypeName = subTypeOfPiece.get(p.id);
      const pieceSubTypeId = subTypeName && pieceCategoryId ? (subTypeIds.get(`${pieceCategoryId}:${nameKey(subTypeName)}`) ?? null) : null;
      await ins('pieces', {
        id: pieceId,
        tag_no: p.id,
        name: p.name,
        kind: p.kind,
        collection: p.collection,
        style: p.style,
        purity: p.purity,
        category_id: pieceCategoryId,
        sub_type_id: pieceSubTypeId,
        style_id: await entryFor('styles', p.style),
        purity_id: await entryFor('purities', p.purity),
        huid: p.huid === '' ? null : p.huid,
        gross_units: units(p.grossG, `piece ${p.id} gross`),
        stone_units: units(p.stoneG, `piece ${p.id} stone`),
        stone_count: p.stoneCount,
        size: p.size,
        scale_id: ref('scale', p.scaleId),
        status: p.status,
        // Only a stopped piece keeps the state it returns to (EP-22-S1 AC5).
        prev_status: p.status === 'stopped' ? (p.prevStatus ?? 'in_stock') : null,
        parcel_id: refOrNull('parcel', p.parcelId),
        job_id: refOrNull('job', p.jobId),
        stock_out_id: refOrNull('stockOut', p.stockOutId),
        made_by_id: refOrNull('karigar', p.madeById),
        tagged_by_name: p.taggedBy,
        tagged_at: time(p.taggedAt),
        in_stock_at: time(p.inStockAt),
        sold_at: time(p.soldAt),
        note: p.note,
        value_inr: p.valueINR,
      });
    }

    for (const e of state.edits) {
      const weight = e.field === 'grossG' || e.field === 'stoneG';
      const count = e.field === 'stoneCount';
      const text = !weight && !count;
      await ins('piece_edits', {
        code: e.id,
        piece_id: ref('piece', e.pieceId),
        field: e.field,
        before_units: weight ? units(Number(e.from), `edit ${e.id} from`) : null,
        after_units: weight ? units(Number(e.to), `edit ${e.id} to`) : null,
        before_count: count ? Number(e.from) : null,
        after_count: count ? Number(e.to) : null,
        before_text: text ? String(e.from) : null,
        after_text: text ? String(e.to) : null,
        reason: e.reason,
        status: e.status,
        proposed_by_id: userByName.get(e.proposedBy) ?? null,
        proposed_by_name: e.proposedBy,
        proposed_at: time(e.proposedAt),
        decided_at: time(e.decidedAt),
      });
    }

    for (const pc of state.parcels) {
      const parcelId = ref('parcel', pc.id);
      await ins('parcels', {
        id: parcelId,
        code: pc.id,
        karigar_id: ref('karigar', pc.karigarId),
        job_id: refOrNull('job', pc.jobId),
        po_ref: pc.poRef,
        arrived_at: time(pc.arrivedAt),
        stage: pc.stage,
        status: pc.status,
        resolution: pc.resolution,
        recheck_piece_id: refOrNull('piece', pc.recheckPieceId),
        verdict: pc.verdict,
        gap_net_units: unitsOrNull(pc.gapNetG, `parcel ${pc.id} gap`),
        loss_units: unitsOrNull(pc.lossG, `parcel ${pc.id} loss`),
        loss_reason: pc.lossReason,
        released_at: time(pc.releasedAt),
        released_by_name: pc.releasedBy,
        stopped_at: time(pc.stoppedAt),
      });
      for (const [position, w] of pc.weighings.entries()) {
        await ins('parcel_weighings', {
          parcel_id: parcelId,
          position,
          code: w.id,
          label: w.label,
          scale_id: ref('scale', w.scaleId),
          gross_units: units(w.grossG, `weighing ${w.id} gross`),
          stone_units: units(w.stoneG, `weighing ${w.id} stone`),
        });
      }
      for (const [position, m] of pc.manifest.entries()) {
        await ins('parcel_manifest_rows', {
          parcel_id: parcelId,
          position,
          code: m.id,
          kind: m.kind,
          category_id: await entryFor('categories', m.kind),
          item_count: m.count,
        });
      }
      for (const [position, pieceTag] of pc.qcDone.entries()) {
        await ins('parcel_qc_ticks', {
          parcel_id: parcelId,
          piece_id: ref('piece', pieceTag),
          position,
          scale_agrees: true,
          hallmark: true,
          deductions: true,
        });
      }
    }

    for (const l of state.leads) {
      const leadId = ref('lead', l.id);
      // The prototype keeps the taker's name; the schema keeps the user (EP-28-S1).
      const takenBy = l.takenBy === null ? null : userByName.get(l.takenBy);
      if (takenBy === undefined) throw new Error(`Seed lead ${l.id} is taken by unknown user ${l.takenBy}`);
      const lost = l.state === 'lost';
      await ins('leads', {
        id: leadId,
        code: l.id,
        title: l.title,
        source: l.source,
        state: l.state,
        confidence: l.confidence,
        arrived_at: time(l.arrivedAt),
        customer_name: l.customerName,
        phone: l.phone,
        message: l.message,
        needed_by: time(l.neededBy),
        taken_by: takenBy,
        taken_at: l.state === 'being_worked' && takenBy !== null ? time(l.arrivedAt) : null,
        // A lost lead's prototype note is its reason.
        note: lost ? null : l.note,
        lost_reason: lost ? l.note.trim() || 'Not recorded' : null,
        sla_limit_hours: s.leadSlaHours,
      });
      for (const [position, item] of l.items.entries()) {
        await ins('lead_items', {
          id: ref('leadItem', item.id),
          lead_id: leadId,
          position,
          code: item.id,
          name: item.name,
          style: item.style,
          qty: item.qty,
          approx_weight_units: unitsOrNull(item.approxWeightG, `lead item ${item.id} weight`),
          route_kind: item.route?.kind ?? null,
          route_piece_id: item.route?.kind === 'stock' ? ref('piece', item.route.pieceId) : null,
          route_job_id: item.route?.kind === 'make' ? ref('job', item.route.jobId) : null,
          // A seeded route is stamped with the lead's arrival and its taker (EP-30-S1).
          routed_at: item.route === null ? null : time(l.arrivedAt),
          routed_by: item.route === null ? null : takenBy,
        });
      }
      for (const [position, f] of l.fields.entries()) {
        await ins('lead_fields', {
          lead_id: leadId,
          position,
          field_key: f.key,
          label: f.label,
          value: f.value,
          flagged: f.flagged,
        });
      }
    }

    for (const j of state.jobs) {
      await ins('karigar_jobs', {
        id: ref('job', j.id),
        code: j.id,
        order_copy_id: refOrNull('orderCopy', j.orderCopyId),
        title: j.title,
        style: j.style,
        qty: j.qty,
        purity: j.purity,
        karigar_id: ref('karigar', j.karigarId),
        status: j.status,
        sent_at: time(j.sentAt),
        due_date: time(j.dueDate),
        confirmed_date: time(j.confirmedDate),
        target_gross_units: units(j.targetGrossG, `job ${j.id} target gross`),
        target_net_units: units(j.targetNetG, `job ${j.id} target net`),
        tolerance_units: units(j.toleranceG, `job ${j.id} tolerance`),
        gold_issued_units: units(j.goldIssuedG, `job ${j.id} gold issued`),
        note: j.note,
        stopped: j.stopped,
        parcel_id: refOrNull('parcel', j.parcelId),
        bench_note: j.benchNote,
        settled_at: time(j.settledAt),
      });
    }

    for (const o of state.orderCopies) {
      const orderCopyId = ref('orderCopy', o.id);
      // The allowance in force at send is the karigar's (EP-19 decision 1a), read from the row above.
      const allowance = await client.query<{ wastage_bp: number }>('select wastage_bp from karigars where id = $1', [
        ref('karigar', o.karigarId),
      ]);
      await ins('order_copies', {
        id: orderCopyId,
        code: o.id,
        lead_id: refOrNull('lead', o.leadId),
        lead_item_id: refOrNull('leadItem', o.leadItemId),
        job_id: ref('job', o.jobId),
        brief: o.brief,
        qty: o.qty,
        purity: o.purity,
        purity_id: await entryFor('purities', o.purity),
        target_gross_units: units(o.targetGrossG, `order copy ${o.id} target gross`),
        target_net_units: units(o.targetNetG, `order copy ${o.id} target net`),
        tolerance_units: units(o.toleranceG, `order copy ${o.id} tolerance`),
        gold_issued_units: units(o.goldIssuedG, `order copy ${o.id} gold issued`),
        karigar_id: ref('karigar', o.karigarId),
        allowance_bp: allowance.rows[0].wastage_bp,
        due_date: time(o.dueDate),
        created_by_name: o.createdBy,
        created_at: time(o.createdAt),
      });
    }

    if (seedImages) {
      const tx: Tx = { client, afterCommit: (fn) => hooks.push(fn) };
      const files = new Map<string, StoredFileRef>();
      for (const img of seedImages) {
        const row = {
          originalName: img.name,
          retentionClass: 'standard' as const,
          uploadedBy: { id: null, name: SEED_UPLOADER },
          at: now,
        };
        files.set(img.name, await insertFileRow(tx, ctx, img.prepared, row, log));
      }
      const attachAll = async (ownerType: FileOwnerType, ownerId: string, role: FileRole, names: readonly string[]) => {
        // The same image twice on one owner is one attachment (attachments_file_owner_role).
        for (const [i, name] of [...new Set(names)].entries()) {
          const file = files.get(name);
          if (!file) throw new Error(`Seed refers to unknown image ${name}`);
          await ins('attachments', {
            code: await nextCode(client, ctx, { table: 'attachments', prefix: `AT-${now.getUTCFullYear()}`, pad: 5 }),
            file_id: file.id,
            owner_type: ownerType,
            [OWNER_COLUMNS[ownerType]]: ownerId,
            role,
            position: i + 1,
            attached_by: null,
            attached_by_name: SEED_UPLOADER,
            attached_at: now,
          });
        }
      };
      for (const p of state.pieces) await attachAll('piece', ref('piece', p.id), 'photo', p.photos);
      for (const o of state.orderCopies) await attachAll('order_copy', ref('orderCopy', o.id), 'reference', o.refImages);
      for (const j of state.jobs) if (j.refImage) await attachAll('job', ref('job', j.id), 'reference', [j.refImage]);
    }
    // The balance is the integer sum of the ledger, so the two always agree.
    const entries = state.pool.ledger.map((e) => ({ e, deltaUnits: units(e.deltaG, `pool entry ${e.id}`) }));
    const metalPool = await ins('metal_pools', { balance_units: entries.reduce((sum, x) => sum + x.deltaUnits, 0) });
    for (const { e, deltaUnits } of entries) {
      await ins('pool_entries', {
        metal_pool_id: metalPool.id,
        code: e.id,
        at: time(e.at),
        kind: e.kind,
        delta_units: deltaUnits,
        note: e.note,
        // The prototype's "POOL" marks the opening entry: it has no reference.
        ref_type: e.kind === 'opening' ? null : e.kind === 'recovered' ? 'piece' : 'job',
        ref_id: e.kind === 'opening' ? null : e.ref,
        actor_name: 'Seed',
      });
    }

    for (const pr of state.problems) {
      const kind = pr.target.kind;
      await ins('problems', {
        code: pr.id,
        target_kind: kind,
        piece_id: kind === 'piece' ? ref('piece', pr.target.id) : null,
        parcel_id: kind === 'parcel' ? ref('parcel', pr.target.id) : null,
        job_id: kind === 'job' ? ref('job', pr.target.id) : null,
        text: pr.text,
        raised_by_name: pr.raisedBy,
        raised_by_role: pr.raisedByRole,
        raised_at: time(pr.raisedAt),
        status: pr.status,
        cleared_by_name: pr.clearedBy,
        cleared_at: time(pr.clearedAt),
      });
    }

    for (const sr of state.scrapRequests) {
      await ins('scrap_requests', {
        code: sr.id,
        piece_id: ref('piece', sr.pieceId),
        reason: sr.reason,
        requested_by_name: sr.requestedBy,
        requested_by_id: userByName.get(sr.requestedBy) ?? null,
        requested_at: time(sr.requestedAt),
        status: sr.status,
        decided_at: time(sr.decidedAt),
      });
    }

    for (const so of state.stockOuts) {
      for (const [position, pieceTag] of so.pieceIds.entries()) {
        await ins('stock_out_pieces', {
          stock_out_id: ref('stockOut', so.id),
          piece_id: ref('piece', pieceTag),
          position,
        });
      }
    }

    for (const a of state.audit) {
      const actorId = userByName.get(a.actorName);
      if (!actorId) throw new Error(`Audit entry ${a.id}: no user named ${a.actorName}`);
      await ins('audit_entries', {
        code: a.id,
        at: time(a.at),
        actor_id: actorId,
        actor_name: a.actorName,
        actor_role: a.actorRole,
        kind: a.kind,
        entity_type: AUDIT_ACTION_ENTITY[a.kind],
        entity_id: a.ref,
        summary: a.summary,
        detail: a.detail,
        reference: a.ref,
      });
    }

    for (const b of state.broadcasts) {
      const broadcast = await ins('broadcasts', {
        code: b.id,
        at: time(b.at),
        audience: b.audience,
        message: b.message,
        sent_by_name: b.sentBy,
      });
      for (const customerCode of b.recipientIds) {
        await ins('broadcast_recipients', { broadcast_id: broadcast.id, customer_id: ref('customer', customerCode) });
      }
      for (const [position, pieceTag] of b.pieceIds.entries()) {
        await ins('broadcast_pieces', { broadcast_id: broadcast.id, piece_id: ref('piece', pieceTag), position });
      }
    }

    for (const w of state.wishes) {
      await ins('wishes', {
        code: w.id,
        at: time(w.at),
        customer_id: ref('customer', w.customerId),
        kind: w.kind,
        sender_name: w.sender,
        occasion_year: occasionYear(shopDate(w.at + offset)),
        queued_at: time(w.at),
        sent_at: time(w.at),
        delivery_status: 'sent',
      });
    }

    // Check the deferred foreign keys now, so a broken link names itself before the count.
    await client.query('set constraints all immediate');
    return countRows(client);
  });
  for (const hook of hooks) await hook();
  return counts;
}
