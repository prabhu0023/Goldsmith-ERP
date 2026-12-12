import { type CSSProperties, useState } from 'react';
import type { PieceFacts } from '../stock-queries';
import { code128Bars } from './code128';
import {
  LINE_HEIGHT,
  labelHeightMm,
  labelWidthMm,
  moduleMm,
  type PanelConfig,
  panelsLeftMm,
  panelsWidthMm,
  TAG_CONFIG,
  type TagConfig,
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
function Barcode({ code, config }: { code: string; config: TagConfig }) {
  const { bars, modules } = code128Bars(code);
  const quiet = config.barcode.quietModules;
  const total = modules + 2 * quiet;
  return (
    <svg
      role="img"
      aria-label={`Barcode ${code}`}
      shapeRendering="crispEdges"
      preserveAspectRatio="none"
      viewBox={`0 0 ${total} 1`}
      style={{ display: 'block', flex: 'none', width: mm(total * moduleMm(config)), height: mm(config.barcode.heightMm) }}
    >
      {bars.map((bar) => (
        <rect key={bar.x} x={quiet + bar.x} y={0} width={bar.width} height={1} fill="#000" />
      ))}
    </svg>
  );
}
/** The shop logo: the image when one is configured and loads, else its text in bold. */
function Logo({ config }: { config: TagConfig }) {
  const { imagePath, text, widthMm, heightMm, fontMm } = config.logo;
  const [broken, setBroken] = useState(false);
  if (imagePath && !broken) {
    return (
      <img
        src={imagePath}
        alt={text}
        onError={() => setBroken(true)}
        style={{ display: 'block', flex: 'none', width: mm(widthMm), height: mm(heightMm), objectFit: 'contain' }}
      />
    );
  }
  return <span style={{ ...nowrap, fontSize: mm(fontMm), lineHeight: LINE_HEIGHT, fontWeight: 700 }}>{text}</span>;
}
/** A panel as its own box with its own margins, placed after the tail when the tail is on the left. */
const panelStyle = (p: PanelConfig, leftMm: number): CSSProperties => ({
  width: mm(p.widthMm),
  height: mm(p.heightMm),
  boxSizing: 'border-box',
  padding: `${mm(p.marginMm.top)} ${mm(p.marginMm.right)} ${mm(p.marginMm.bottom)} ${mm(p.marginMm.left)}`,
  marginLeft: mm(leftMm),
  overflow: 'hidden',
  display: 'flex',
  flexDirection: 'column',
});
/**
 * The tail strip beside the bottom panel. It is always laid out (the space is reserved); only its
 * outline is drawn when `tail.printed` is true.
 */
function Tail({ config }: { config: TagConfig }) {
  const { tail, topPanel, neckMm } = config;
  if (!tail.enabled) return null;
  return (
    <div
      className="tag-tail"
      style={{
        position: 'absolute',
        left: mm(tail.side === 'left' ? 0 : panelsWidthMm(config)),
        top: mm(topPanel.heightMm + neckMm + tail.topOffsetMm),
        width: mm(tail.lengthMm),
        height: mm(tail.widthMm),
        boxSizing: 'border-box',
        border: tail.printed ? '0.2mm solid #000' : 'none',
      }}
    />
  );
}
/** One tag at its real size: the top panel, the neck (none today) and the bottom panel, with the tail beside it. */
export function TagLabel({ data, config = TAG_CONFIG }: { data: TagLabelData; config?: TagConfig }) {
  const { fontMm } = config;
  const code = config.itemCodeOf(data);
  const weight = (g: string) => formatTagWeight(g, config.weightDecimals, config.zeroText);
  const cells = stoneWeights(data.stones, config.stoneFields, config.weightDecimals, config.zeroText);
  const weightLine: CSSProperties = { ...nowrap, fontSize: mm(fontMm.weights), lineHeight: LINE_HEIGHT };
  const stoneCell: CSSProperties = { ...nowrap, fontSize: mm(fontMm.stones), lineHeight: LINE_HEIGHT };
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
      <div className="tag-top" style={panelStyle(config.topPanel, panelsLeftMm(config))}>
        <Barcode code={code} config={config} />
        <div style={weightLine}>{`${config.weightLabels.gross}: ${weight(data.grossG)}`}</div>
        <div style={weightLine}>{`${config.weightLabels.net}: ${weight(data.netG)}`}</div>
        <div style={{ display: 'flex', flexWrap: 'nowrap', alignItems: 'center', justifyContent: 'space-between', gap: mm(config.cellGapMm) }}>
          <span style={{ ...nowrap, fontSize: mm(fontMm.code), lineHeight: LINE_HEIGHT, fontWeight: 700 }}>{code}</span>
          <Logo config={config} />
        </div>
      </div>
      <Tail config={config} />
      <div className="tag-neck" style={{ height: mm(config.neckMm) }} />
      <div className="tag-bottom" style={panelStyle(config.bottomPanel, panelsLeftMm(config))}>
        <div style={{ display: 'flex', flexWrap: 'nowrap' }}>
          {[cells.left, cells.right].map((column, i) => (
            // The two columns are fixed in position and never reorder.
            // biome-ignore lint/suspicious/noArrayIndexKey: left then right, fixed
            <div key={i} style={{ width: `${i === 0 ? config.leftColumnPct : 100 - config.leftColumnPct}%` }}>
              {column.map((cell) => (
                <div key={cell.abbr} style={stoneCell}>{`${cell.abbr}: ${cell.text}`}</div>
              ))}
            </div>
          ))}
        </div>
        {cells.extra.length > 0 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', columnGap: mm(config.cellGapMm) }}>
            {cells.extra.map((cell) => (
              <span key={cell.abbr} style={stoneCell}>{`${cell.abbr}: ${cell.text}`}</span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
