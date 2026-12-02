import { useQuery } from '../../query/use-query';
import { pieceWord, stockOutTodayQuery } from '../stock/stock-out-queries';
/**
 * Today's stock-outs for the two homes (EP-26-S13 AC1, AC2): the pieces out and their pure gold,
 * from the server's Asia/Kolkata day. The gold is the server's four-decimal string (a number
 * would be a float), so it is shown in a plain mono span. Until the read answers there is no
 * figure: a dash.
 */
export function useOutToday(): { piecesOut: number; pureGoldG: string } | null {
  const read = useQuery(stockOutTodayQuery);
  return read.data ? { piecesOut: read.data.piecesOut, pureGoldG: read.data.pureGoldG } : null;
}
/** "2 pieces", or "pieces" until the figure is in. */
export const piecesOutWords = (today: { piecesOut: number } | null): string => (today ? pieceWord(today.piecesOut) : 'pieces');
/** The hero figure of "Gold out today": "54.1900 g". */
export function GoldOutToday({ today }: { today: { pureGoldG: string } | null }) {
  return (
    <span className="font-mono text-[26px] font-semibold tabular text-ink">
      {today?.pureGoldG ?? '–'}
      <span className="ml-1 text-sm font-normal text-ink-3">g</span>
    </span>
  );
}
