/**
 * Reads and guards shared by the karigar write operations (EP-16). A write that may touch the
 * linked user takes the shop lock first (lockShopForUsers, as every user write does), then the
 * karigar row `for update`, so the order is the same everywhere and two writes cannot deadlock.
 */
import { KARIGAR_MESSAGES, REFERENCE_MESSAGES, REFERENCE_NOUN } from '@goldsmith/shared';
import type pg from 'pg';
import type { ShopContext } from '../db/shop-context.js';
import { StaleWriteError } from '../db/versioned.js';
import { NotFoundError, ValidationError } from '../pipeline/api-errors.js';
import type { Tx } from '../pipeline/operation-transaction.js';

export type KarigarStatus = 'active' | 'deactivated';

export interface KarigarRow {
  id: string;
  code: string;
  name: string;
  phone: string | null;
  email: string;
  workshop_location: string | null;
  wastage_bp: number;
  status: KarigarStatus;
  version: number;
}

/** The karigar with this code, locked `for update`; a miss (or another shop's karigar) is not_found. */
export async function loadKarigarForUpdate(tx: Tx, shop: ShopContext, code: string): Promise<KarigarRow> {
  const { rows } = await tx.client.query<KarigarRow>(
    `select id, code, name, phone, email, workshop_location, wastage_bp, status, version
       from karigars where shop_id = $1 and code = $2 for update`,
    [shop.shopId, code],
  );
  if (!rows[0]) throw new NotFoundError('Karigar', code);
  return rows[0];
}

/** Refuse a write that read an older version, before anything is written (also when it would change nothing). */
export function assertVersion(karigar: KarigarRow, expectedVersion: number): void {
  if (karigar.version !== expectedVersion) throw new StaleWriteError('Karigar', karigar.id, expectedVersion);
}

/** The karigar's specialties in the order they were saved. */
export async function readSpecialties(client: pg.Pool | pg.PoolClient, karigarId: string): Promise<string[]> {
  const { rows } = await client.query<{ specialty: string }>(
    'select specialty from karigar_specialties where karigar_id = $1 order by position',
    [karigarId],
  );
  return rows.map((r) => r.specialty);
}

/** A specialty list entry: its uuid and the name the list holds. */
export interface SpecialtyEntry {
  id: string;
  name: string;
}
/** Replace the karigar's specialties with `entries`, in that order; each row keeps the list entry it came from. */
export async function replaceSpecialties(tx: Tx, shop: ShopContext, karigarId: string, entries: readonly SpecialtyEntry[]): Promise<void> {
  await tx.client.query('delete from karigar_specialties where shop_id = $1 and karigar_id = $2', [shop.shopId, karigarId]);
  for (const [position, entry] of entries.entries()) {
    await tx.client.query(
      'insert into karigar_specialties (shop_id, karigar_id, specialty, specialty_id, position) values ($1, $2, $3, $4, $5)',
      [shop.shopId, karigarId, entry.name, entry.id, position],
    );
  }
}
/**
 * Each typed specialty must be an entry of the EP-15 specialty list, matched ignoring case and
 * outer spaces (EP-16-S1 AC3, S3, FU-028). The list's own spelling is what is stored. A retired
 * entry is accepted only when the karigar already holds it (`current`), like every retired value
 * on an existing record (EP-15-S4). Entries come back in the order given, once each.
 */
export async function resolveSpecialties(
  tx: Tx,
  shop: ShopContext,
  names: readonly string[],
  current: readonly string[] = [],
): Promise<SpecialtyEntry[]> {
  const held = new Set(current.map((n) => n.trim().toLowerCase()));
  const entries = new Map<string, SpecialtyEntry>();
  for (const typed of names) {
    const { rows } = await tx.client.query<{ id: string; name: string; status: string }>(
      'select id, name, status from specialties where shop_id = $1 and lower(btrim(name)) = lower(btrim($2)) for share',
      [shop.shopId, typed],
    );
    const row = rows[0];
    if (!row) throw new ValidationError('specialties', REFERENCE_MESSAGES.unknown(REFERENCE_NOUN.specialties));
    if (row.status !== 'active' && !held.has(row.name.trim().toLowerCase())) {
      throw new ValidationError('specialties', REFERENCE_MESSAGES.retired(row.name, REFERENCE_NOUN.specialties));
    }
    entries.set(row.id, { id: row.id, name: row.name });
  }
  return [...entries.values()];
}
/** The trimmed name; an empty one is the owner's sentence, not a generic validation message. */
export function cleanName(name: string): string {
  const trimmed = name.trim();
  if (trimmed === '') throw new ValidationError('name', KARIGAR_MESSAGES.nameRequired);
  return trimmed;
}

/** Trimmed, non-empty, de-duplicated specialty names in the order given; none at all is refused. */
export function cleanSpecialties(names: readonly string[]): string[] {
  const clean = [...new Set(names.map((n) => n.trim()).filter((n) => n !== ''))];
  if (clean.length === 0) throw new ValidationError('specialties', KARIGAR_MESSAGES.specialtyRequired);
  return clean;
}

/** The one live (not deactivated) user linked to this karigar record, or null. */
export async function findLiveLinkedUserId(tx: Tx, shop: ShopContext, karigarId: string): Promise<string | null> {
  const { rows } = await tx.client.query<{ id: string }>(
    `select id from users where shop_id = $1 and karigar_id = $2 and status <> 'deactivated'`,
    [shop.shopId, karigarId],
  );
  return rows[0]?.id ?? null;
}

/** Run `fn`, answering a duplicate karigar phone with the same sentence as a duplicate user phone. */
export async function withKarigarUniqueViolations<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    const { code, constraint } = (err ?? {}) as { code?: unknown; constraint?: unknown };
    if (code === '23505' && constraint === 'karigars_shop_phone') {
      throw new ValidationError('phone', KARIGAR_MESSAGES.phoneTaken);
    }
    throw err;
  }
}
