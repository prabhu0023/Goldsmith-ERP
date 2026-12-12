import { createPortal } from 'react-dom';
import { TagLabel, type TagLabelData } from './TagLabel';
import { labelOffsetMm, labelTransform, pageHeightMm, pageWidthMm, TAG_CONFIG, type TagConfig, usesDriverPaper } from './tag-config';

/**
 * The print stylesheet: the page is exactly one label (turned when `rotation` says so), every other
 * part of the app is hidden, and each label ends its page. Margins are 0, which also leaves Chrome no
 * room for its header and footer (date, time, title, address). Sizes are millimetres only; nothing
 * scales or zooms the label.
 */
export function tagPrintCss(config: TagConfig = TAG_CONFIG): string {
  const driver = usesDriverPaper(config);
  // On the driver's paper the width is the paper's; the height is the tag's, and each tag ends its page.
  const w = driver ? '100%' : `${pageWidthMm(config)}mm`;
  const h = `${pageHeightMm(config)}mm`;
  return [
    driver ? '@page { margin: 0; }' : `@page { size: ${w} ${h}; margin: 0; }`,
    '.tag-print-root { display: none; }',
    '@media print {',
    `  html, body { margin: 0; padding: 0; background: #fff; width: ${w}; }`,
    '  body > *:not(.tag-print-root) { display: none !important; }',
    '  .tag-print-root { display: block; -webkit-print-color-adjust: exact; print-color-adjust: exact; }',
    `  .tag-print-page { width: ${w}; height: ${h}; overflow: hidden; break-after: page; page-break-after: always; break-inside: avoid; }`,
    '  .tag-print-page:last-child { break-after: auto; page-break-after: auto; }',
    '}',
  ].join('\n');
}
/** One page per label, in order, with the stylesheet that prints them. */
export function TagPrintPages({ labels, config = TAG_CONFIG }: { labels: readonly TagLabelData[]; config?: TagConfig }) {
  const turn = labelTransform(config);
  const { align, edgeMm } = config.paper;
  // On the driver's paper the app does not know the width, so the tag is pushed to its edge by the browser.
  const place = usesDriverPaper(config)
    ? align === 'right'
      ? { marginLeft: 'auto', marginRight: `${edgeMm}mm` }
      : { marginLeft: `${edgeMm}mm` }
    : { marginLeft: `${Number(labelOffsetMm(config).toFixed(4))}mm` };
  return (
    <div className="tag-print-root" aria-hidden="true">
      <style>{tagPrintCss(config)}</style>
      {labels.map((label, i) => (
        // The same tag can print several times in a row, so the position is part of the key.
        // biome-ignore lint/suspicious/noArrayIndexKey: copies of one tag are identical and never reorder
        <div className="tag-print-page" key={`${label.tagNo}-${i}`}>
          <div
            className="tag-print-place"
            style={{ width: 'max-content', ...place, ...(turn ? { transformOrigin: '0 0', transform: turn } : {}) }}
          >
            <TagLabel data={label} config={config} />
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * The pages, attached to the document body so the print rule can hide everything else. Mount it
 * only while a print job is active: its @page rule would otherwise reach other printing.
 */
export function TagPrintSheet({ labels, config = TAG_CONFIG }: { labels: readonly TagLabelData[]; config?: TagConfig }) {
  const pages = <TagPrintPages labels={labels} config={config} />;
  return typeof document === 'undefined' ? pages : createPortal(pages, document.body);
}
