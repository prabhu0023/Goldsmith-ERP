import { cn } from '../ui';
import { type EstimateRecord, hallmarkWords, NO_ADD_ON_LINE, stoneWords } from './estimate-queries';
/**
 * The estimate as a table: SI NO, tag, product, G.WT, stones, NET WT, CALC (the charged touch),
 * PURE (fine gold in grams), ST AMT (stone amount, rupees) and HUID, then the totals. It shows the
 * figures the server stored and works nothing out. Money is a plain two-decimal number; the unit is
 * in the column hint. Screen and print share it; `print` swaps the cell borders for black ones.
 */
export function EstimateTable({ estimate, print = false }: { estimate: EstimateRecord; print?: boolean }) {
  const cell = print ? 'border border-black px-2 py-1 align-top' : 'border border-line px-2 py-2 align-top';
  const head = cn(cell, 'text-left text-xs font-bold uppercase tracking-[0.06em]', print ? 'bg-neutral-100' : 'bg-paper text-ink-4');
  const num = 'text-right font-mono tabular';
  const t = estimate.totals;
  return (
    <div className={print ? '' : 'overflow-x-auto'}>
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr>
            <th className={head}>SI NO</th>
            <th className={head}>Tag</th>
            <th className={head}>Product</th>
            <th className={cn(head, 'text-right')}>G.WT</th>
            <th className={head}>Stones</th>
            <th className={cn(head, 'text-right')}>NET WT</th>
            <th className={cn(head, 'text-right')}>CALC</th>
            <th className={cn(head, 'text-right')}>PURE</th>
            <th className={cn(head, 'text-right')}>
              ST AMT<span className="block font-normal normal-case tracking-normal">rupees</span>
            </th>
            <th className={head}>HUID</th>
          </tr>
        </thead>
        <tbody>
          {estimate.lines.map((l) => (
            <tr key={l.tagNo}>
              <td className={cell}>{l.position}</td>
              <td className={cn(cell, 'font-mono')}>{l.tagNo}</td>
              <td className={cell}>
                {l.name}
                {l.categoryName && <span className={cn('block text-xs', print ? 'text-neutral-700' : 'text-ink-3')}>{l.categoryName}</span>}
              </td>
              <td className={cn(cell, num)}>{l.grossG}</td>
              <td className={cell}>
                {stoneWords(l.stones)}
                {l.stoneG !== '0.0000' && <span className={cn('block font-mono text-xs', print ? 'text-neutral-700' : 'text-ink-3')}>{l.stoneG} g in all</span>}
              </td>
              <td className={cn(cell, num)}>{l.netG}</td>
              <td className={cn(cell, num)}>
                {l.chargedTouch}
                <span className={cn('block text-xs font-sans', print ? 'text-neutral-700' : 'text-ink-3')}>
                  {l.touch} + {l.addOn}
                </span>
                {l.addOnSource === 'none' && <span className={cn('block text-xs font-sans font-semibold', print ? 'text-black' : 'text-wait')}>{NO_ADD_ON_LINE}</span>}
              </td>
              <td className={cn(cell, num)}>{l.fineGold}</td>
              <td className={cn(cell, num)}>{l.stoneAmount}</td>
              <td className={cn(cell, 'font-mono')}>{l.huid ?? ''}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="font-bold">
            <td className={cell} colSpan={3}>
              Total · {t.count} {t.count === 1 ? 'piece' : 'pieces'}
            </td>
            <td className={cn(cell, num)}>{t.grossG}</td>
            <td className={cn(cell, num)}>{t.stoneG}</td>
            <td className={cn(cell, num)}>{t.netG}</td>
            <td className={cell} />
            <td className={cn(cell, num)}>{t.fineGold}</td>
            <td className={cn(cell, num)}>{t.stoneAmount}</td>
            <td className={cell} />
          </tr>
        </tfoot>
      </table>
    </div>
  );
}
/** The totals block under the table: gross, stone, net, total fine gold in grams, stone amount and the hallmark charge. */
export function EstimateTotals({ estimate, print = false }: { estimate: EstimateRecord; print?: boolean }) {
  const t = estimate.totals;
  const rows: { label: string; value: string }[] = [
    { label: 'Gross weight', value: `${t.grossG} g` },
    { label: 'Stone weight', value: `${t.stoneG} g` },
    { label: 'Net weight', value: `${t.netG} g` },
    { label: 'Total fine gold', value: `${t.fineGold} g` },
    { label: 'Stone amount (rupees)', value: t.stoneAmount },
    { label: `${hallmarkWords(t.hallmarkPieces)} (rupees)`, value: t.hallmarkCharge },
  ];
  return (
    <dl className={cn('grid gap-x-8 gap-y-1 sm:grid-cols-2', print ? 'mb-4 mt-3 text-[13px]' : 'text-[15px]')}>
      {rows.map((r) => (
        <div key={r.label} className="flex items-baseline justify-between gap-4 border-b border-dotted border-neutral-400 py-1">
          <dt className={print ? 'font-semibold' : 'text-ink-2'}>{r.label}</dt>
          <dd className={cn('font-mono tabular', print ? '' : 'font-semibold text-ink', r.label === 'Total fine gold' && 'font-bold')}>{r.value}</dd>
        </div>
      ))}
    </dl>
  );
}
/** The sheet on screen: the table, then the totals. */
export function EstimateSheet({ estimate }: { estimate: EstimateRecord }) {
  return (
    <div className="space-y-4">
      <EstimateTable estimate={estimate} />
      <EstimateTotals estimate={estimate} />
    </div>
  );
}
