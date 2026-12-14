import { journeyDateLabel, shopDate } from '@goldsmith/shared';
import { createPortal } from 'react-dom';
import type { ApprovalRecord } from './approval-queries';
/** The memo is printed on A4 or on A5. */
export type MemoPaper = 'A4' | 'A5';
/** The terms printed on every memo, word for word. */
export const MEMO_TERMS = 'Goods given on approval only. Not a sale. To be returned in the same condition and weight by the due date.';
/**
 * The print stylesheet: the page is the chosen paper with a 12 mm margin, every other part of the
 * app is hidden while printing, and the sheet itself is hidden on screen.
 */
export function memoPrintCss(paper: MemoPaper): string {
  return [
    `@page { size: ${paper}; margin: 12mm; }`,
    '.memo-print-root { display: none; }',
    '@media print {',
    '  html, body { margin: 0; padding: 0; background: #fff; }',
    '  body > *:not(.memo-print-root) { display: none !important; }',
    '  .memo-print-root { display: block; -webkit-print-color-adjust: exact; print-color-adjust: exact; }',
    '}',
  ].join('\n');
}
const cell = 'border border-black px-2 py-1';
/**
 * The memo as a page: shop, title, who and when, the pieces with a totals row, the terms and the two
 * signature lines. Shop lines show only when the shop has them. No amounts anywhere.
 */
export function MemoPage({ memo }: { memo: ApprovalRecord }) {
  return (
    <article className="bg-white p-6 text-[13px] leading-relaxed text-black">
      <header className="mb-4 text-center">
        <p className="text-lg font-bold">{memo.shop.name}</p>
        {memo.shop.address && <p>{memo.shop.address}</p>}
        {memo.shop.gstin && <p>GSTIN: {memo.shop.gstin}</p>}
      </header>
      <h2 className="mb-3 text-center text-base font-bold uppercase tracking-wide">Approval memo</h2>
      <dl className="mb-4 grid grid-cols-2 gap-x-6 gap-y-1">
        <div>
          <dt className="inline font-semibold">Memo: </dt>
          <dd className="inline font-mono">{memo.id}</dd>
        </div>
        <div>
          <dt className="inline font-semibold">Date: </dt>
          <dd className="inline">{journeyDateLabel(shopDate(Date.parse(memo.createdAt)))}</dd>
        </div>
        <div>
          <dt className="inline font-semibold">Customer: </dt>
          <dd className="inline">{memo.customer.name}</dd>
        </div>
        {memo.customer.phone && (
          <div>
            <dt className="inline font-semibold">Phone: </dt>
            <dd className="inline font-mono">{memo.customer.phone}</dd>
          </div>
        )}
        <div>
          <dt className="inline font-semibold">Due back: </dt>
          <dd className="inline">{journeyDateLabel(memo.dueDate)}</dd>
        </div>
        {memo.leadId && (
          <div>
            <dt className="inline font-semibold">Lead: </dt>
            <dd className="inline font-mono">{memo.leadId}</dd>
          </div>
        )}
      </dl>
      <table className="mb-4 w-full border-collapse">
        <thead>
          <tr className="bg-neutral-100 text-left">
            <th className={cell}>#</th>
            <th className={cell}>Tag</th>
            <th className={cell}>Item</th>
            <th className={cell}>Purity</th>
            <th className={`${cell} text-right`}>Gross g</th>
            <th className={`${cell} text-right`}>Stone g</th>
            <th className={`${cell} text-right`}>Net g</th>
          </tr>
        </thead>
        <tbody>
          {memo.lines.map((l) => (
            <tr key={l.tagNo}>
              <td className={cell}>{l.position}</td>
              <td className={`${cell} font-mono`}>{l.tagNo}</td>
              <td className={cell}>
                {l.name}
                {l.huid && <span className="block text-[10px] text-neutral-700">HUID {l.huid}</span>}
              </td>
              <td className={cell}>{l.purity ?? ''}</td>
              <td className={`${cell} text-right font-mono`}>{l.grossG}</td>
              <td className={`${cell} text-right font-mono`}>{l.stoneG}</td>
              <td className={`${cell} text-right font-mono`}>{l.netG}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="font-bold">
            <td className={cell} colSpan={4}>
              Total · {memo.totals.count} {memo.totals.count === 1 ? 'piece' : 'pieces'}
            </td>
            <td className={`${cell} text-right font-mono`}>{memo.totals.grossG}</td>
            <td className={`${cell} text-right font-mono`}>{memo.totals.stoneG}</td>
            <td className={`${cell} text-right font-mono`}>{memo.totals.netG}</td>
          </tr>
        </tfoot>
      </table>
      <p className="mb-10 font-semibold">{MEMO_TERMS}</p>
      <div className="grid grid-cols-2 gap-10">
        <div className="border-t border-black pt-1">Customer signature</div>
        <div className="border-t border-black pt-1">
          Issued by (staff)
          <span className="block">{memo.createdByName}</span>
        </div>
      </div>
    </article>
  );
}
/**
 * The page, attached to the document body so the print rule can hide everything else. Mount it
 * only while printing: its @page rule would otherwise reach other printing.
 */
export function MemoPrintSheet({ memo, paper }: { memo: ApprovalRecord; paper: MemoPaper }) {
  const sheet = (
    <div className="memo-print-root" aria-hidden="true">
      <style>{memoPrintCss(paper)}</style>
      <MemoPage memo={memo} />
    </div>
  );
  return typeof document === 'undefined' ? sheet : createPortal(sheet, document.body);
}
