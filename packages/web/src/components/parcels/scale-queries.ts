import { type OperationResult, pickerDefault } from '@goldsmith/shared';
import { defineAction } from '../../query/action-controller';
import { defineQuery } from '../../query/query-client';
import { useQuery } from '../../query/use-query';

/** The shop's active scales, from the registry (EP-14-S1). */
export const scalesQuery = defineQuery({ op: 'listScales', input: { pageSize: 200 } });
/** The scale this user picked last in the live session (EP-14-S9). */
export const myLastScaleQuery = defineQuery({ op: 'readMyLastScale', input: {} });
/** Remember the picked scale; the remembered default is read again after it is saved. */
export const rememberScale = defineAction({ op: 'setMyLastScale', affects: () => [{ op: 'readMyLastScale' }] });

export type ScaleItem = OperationResult<'listScales'>['items'][number];

/**
 * The scales for a picker and the scale a row is really on: the row's own choice while it is an
 * active scale, else the remembered one, else the first active scale in name order. When the
 * remembered scale cannot be read there is simply no remembered default. `defaultId` is that
 * default once the scales and the remembered scale have both been read, else undefined.
 */
export function useScaleChoice() {
  const query = useQuery(scalesQuery);
  const last = useQuery(myLastScaleQuery);
  const scales = query.data?.items.filter((s) => s.status === 'active');
  const ids = scales?.map((s) => s.id) ?? [];
  const resolve = (value: string): string | undefined =>
    ids.includes(value) ? value : pickerDefault(ids, last.data?.scaleId ?? null);
  const scaleOf = (value: string): ScaleItem | undefined => {
    const id = resolve(value);
    return scales?.find((s) => s.id === id);
  };
  const defaultId = scales && last.status !== 'loading' ? pickerDefault(ids, last.data?.scaleId ?? null) : undefined;
  return { scales, resolve, scaleOf, query, defaultId };
}

/**
 * Give rows still on '' the default scale they are showing, so a later pick on another row (which
 * changes the remembered scale) or a late read of the remembered scale cannot move them (EP-14-S9).
 * Returns `rows` itself when nothing changes.
 */
export function pinDefaultScale<T extends { scaleId: string }>(rows: T[], defaultId: string | undefined): T[] {
  if (!defaultId || !rows.some((r) => r.scaleId === '')) return rows;
  return rows.map((r) => (r.scaleId === '' ? { ...r, scaleId: defaultId } : r));
}
