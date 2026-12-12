import { type CSSProperties, useState } from 'react';
import type { PieceFacts } from '../stock-queries';
import { code128Bars, code128CBars } from './code128';
import {
  type BoxMm,
  bottomPanelTopMm,
  labelHeightMm,
  labelWidthMm,
  logoBoxMm,
  moduleMm,
  panelsLeftMm,
  panelsWidthMm,
  stoneLineBoxMm,
  stoneLineOrder,
  TAG_CONFIG,
  type TagConfig,
  tailTopMm,
  topLineBoxMm,
} from './tag-config';
import { formatTagWeight, stoneWeights } from './tag-format';
/**
 * What one printed tag shows. Weights are the server's four-decimal gram strings, never floats.
 * The label has no price or value field: it is never given one.
 */
export interface TagLabelData {
  tagNo: string;
  grossG: string;
  netG: string;
  stones: readonly { type: string; weightG: string }[];
}
/** The label of a piece. Net is the server's pure-gold weight, which it defines as gross minus stones. */
export function toTagLabel(piece: PieceFacts): TagLabelData {
  return {
    tagNo: piece.tagNo,
    grossG: piece.grossG,
    netG: piece.pureGoldG,
    stones: piece.stones.map(({ type, weightG }) => ({ type, weightG })),
  };
}
const mm = (n: number): string => `${Number(n.toFixed(4))}mm`;
const nowrap: CSSProperties = { whiteSpace: 'nowrap' };
/** An absolutely placed box, from its parent's top left corner. */
const placed = (b: Pick<BoxMm, 'leftMm' | 'topMm'> & Partial<Pick<BoxMm, 'widthMm' | 'heightMm'>>): CSSProperties => ({
  position: 'absolute',
  left: mm(b.leftMm),
  top: mm(b.topMm),
  ...(b.widthMm === undefined ? {} : { width: mm(b.widthMm) }),
  ...(b.heightMm === undefined ? {} : { height: mm(b.heightMm) }),
});
/**
 * The barcode in its box, cut off at the box edge. The bars are drawn at whole-dot modules with the
 * quiet zones on each side; a code too long for the box is cut, never shrunk.
 */
function Barcode({ data, config }: { data: TagLabelData; config: TagConfig }) {
  const { value, subset } = config.barcodeOf(data);
  const { bars, modules } = subset === 'C' ? code128CBars(value) : code128Bars(value);
  const quiet = config.barcode.quietModules;
  const total = modules + 2 * quiet;
  return (
    <div className="tag-barcode" style={{ ...placed(config.barcode), overflow: 'hidden' }}>
      <svg
        role="img"
        aria-label={`Barcode ${value}`}
        shapeRendering="crispEdges"
        preserveAspectRatio="none"
        viewBox={`0 0 ${total} 1`}
        style={{ display: 'block', width: mm(total * moduleMm(config)), height: mm(config.barcode.heightMm) }}
      >
        {bars.map((bar) => (
          <rect key={bar.x} x={quiet + bar.x} y={0} width={bar.width} height={1} fill="#000" />
        ))}
      </svg>
    </div>
  );
}
/** The shop logo: the image when one is configured and loads, else nothing (the stock carries the logo). */
function Logo({ config }: { config: TagConfig }) {
  const { imagePath, text } = config.logo;
  const [broken, setBroken] = useState(false);
  const box = logoBoxMm(config);
  if (imagePath && !broken) {
    return (
      <img
        src={imagePath}
        alt={text}
        onError={() => setBroken(true)}
        style={{ ...placed(box), objectFit: 'contain' }}
      />
    );
  }
  // The logo is pre-printed on the label stock: with no image configured, nothing is printed.
  return null;
}
/**
 * The tail strip beside the bottom panel. It is always laid out (the space is reserved); only its
 * outline is drawn when `tail.printed` is true.
 */
function Tail({ config }: { config: TagConfig }) {
  const { tail } = config;
  if (!tail.enabled) return null;
  return (
    <div
      className="tag-tail"
      style={{
        position: 'absolute',
        left: mm(tail.side === 'left' ? 0 : panelsWidthMm(config)),
        top: mm(tailTopMm(config)),
        width: mm(tail.lengthMm),
        height: mm(tail.widthMm),
        boxSizing: 'border-box',
        border: tail.printed ? '0.2mm solid #000' : 'none',
      }}
    />
  );
}
/** One panel: a clipped box at its place in the label; its children are placed from its top left corner. */
const panelStyle = (widthMm: number, heightMm: number, leftMm: number, topMm: number): CSSProperties => ({
  ...placed({ leftMm, topMm, widthMm, heightMm }),
  overflow: 'hidden',
});
/** One tag at its real size: the top panel, the neck (none today) and the bottom panel, with the tail beside it. */
export function TagLabel({ data, config = TAG_CONFIG }: { data: TagLabelData; config?: TagConfig }) {
  const { fontMm, topText, stones } = config;
  const code = config.itemCodeOf(data);
  const weight = (g: string) => formatTagWeight(g, config.weightDecimals, config.zeroText);
  const cells = stoneWeights(data.stones, config.stoneFields, config.weightDecimals, config.zeroText);
  const byAbbr = new Map([...cells.left, ...cells.right, ...cells.extra].map((cell) => [cell.abbr, cell.text]));
  // A vertical line: the text runs down its strip ('down'), or turned half round to run up it ('up').
  const line = (key: string, box: BoxMm, size: number, pitch: number, text: string) => (
    <div
      key={key}
      className="tag-line"
      style={{
        ...placed(box),
        ...nowrap,
        writingMode: 'vertical-rl',
        ...(config.textDirection === 'up' ? { transform: 'rotate(180deg)' } : {}),
        fontSize: mm(size),
        lineHeight: mm(pitch),
      }}
    >
      {text}
    </div>
  );
  return (
    <div
      className="tag-label"
      style={{
        width: mm(labelWidthMm(config)),
        height: mm(labelHeightMm(config)),
        position: 'relative',
        boxSizing: 'border-box',
        overflow: 'hidden',
        background: '#fff',
        color: '#000',
        fontFamily: 'Arial, Helvetica, sans-serif',
      }}
    >
      <Tail config={config} />
      <div className="tag-top" style={panelStyle(config.topPanel.widthMm, config.topPanel.heightMm, panelsLeftMm(config), 0)}>
        <Barcode data={data} config={config} />
        {line('gross', topLineBoxMm(config, 0), fontMm.weights, topText.pitchMm, `${config.weightLabels.gross}: ${weight(data.grossG)}`)}
        {line('net', topLineBoxMm(config, 1), fontMm.weights, topText.pitchMm, `${config.weightLabels.net}: ${weight(data.netG)}`)}
        {line('code', topLineBoxMm(config, 2), fontMm.code, topText.pitchMm, code)}
        <Logo config={config} />
      </div>
      <div className="tag-bottom" style={panelStyle(config.bottomPanel.widthMm, config.bottomPanel.heightMm, panelsLeftMm(config), bottomPanelTopMm(config))}>
        {stoneLineOrder(config).map((field, i) => {
          const text = byAbbr.get(field.abbr);
          return text === undefined ? null : line(field.abbr, stoneLineBoxMm(config, i), fontMm.stones, stones.pitchMm, `${field.abbr}: ${text}`);
        })}
      </div>
    </div>
  );
}
