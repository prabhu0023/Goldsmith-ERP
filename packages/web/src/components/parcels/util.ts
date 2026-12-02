import type { RouteId } from '../../nav';
import { evaluate } from '../../store/selectors';
import type { AppState, Parcel, RoleId } from '@goldsmith/shared';

export interface Target {
  id: RouteId;
  params: Record<string, string>;
}

/** Where "open this parcel" should land, from what has been done so far. */
export function parcelTarget(s: AppState, p: Parcel, role: RoleId): Target {
  const params = { parcelId: p.id };
  if (p.status === 'released') return { id: 'parcel-match', params };
  if (role === 'owner' && p.status === 'stopped' && p.verdict === 'mismatch' && p.resolution === null) {
    return { id: 'parcel-clear', params };
  }
  if (p.weighings.length === 0) return { id: 'parcel-arrival', params };
  if (p.status === 'stopped') return { id: 'parcel-match', params };
  const ev = evaluate(s, p);
  if (ev.tagged < ev.expected) return { id: 'parcel-tag', params };
  return { id: 'parcel-match', params };
}
