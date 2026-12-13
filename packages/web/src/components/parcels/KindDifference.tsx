import type { ParcelDetail } from './parcel-queries';
import { kindDifference } from './parcel-queries';
/** The kinds on the list against the kinds tagged, shown only when they differ. It never stops the parcel or changes the weight match. */
export function KindDifference({ parcel, className }: { parcel: Pick<ParcelDetail, 'manifest' | 'pieces'>; className?: string }) {
  const line = kindDifference(parcel);
  return line ? (
    <p data-testid="kind-difference" className={className ?? 'mt-3 text-sm text-ink-2'}>
      {line}
    </p>
  ) : null;
}
