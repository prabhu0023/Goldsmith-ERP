import type { CSSProperties } from 'react';
import type { PieceFacts } from '../stock-queries';
import { code128Bars } from './code128';
import { LINE_HEIGHT, moduleMm, TAG_CONFIG, type TagConfig } from './tag-config';

/**
 * What one printed tag shows. Weights are the server's four-decimal gram strings, never floats.
 * The label has no price or value field: it is never given one.
 */
export interface TagLabelData {
  tagNo: string;
  name: string;
  purity: string | null;
  huid: string | null;
  grossG: string;
  stoneG: string;
  netG: string;
  stoneCount: number | null;
  size: string | null;
}

const text = (s: string | null | undefined): string | null => {
  const t = s?.trim();
  return t ? t : null;
};

/** The label of a piece. Net is the server's pure-gold weight, which it defines as gross minus stones. */
export function toTagLabel(piece: PieceFacts): TagLabelData {
  return {
    tagNo: piece.tagNo,
    name: piece.name,
    purity: text(piece.purity),
    huid: text(piece.huid),
    grossG: piece.grossG,
    stoneG: piece.stoneG,
    netG: piece.pureGoldG,
    stoneCount: piece.stoneCount ?? null,
    size: text(piece.size),
  };
}

const mm = (n: number): string => `${Number(n.toFixed(4))}mm`;

const oneLine: CSSProperties = { whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' };

function Barcode({ tagNo, config }: { tagNo: string; config: TagConfig }) {
  const { bars, modules } = code128Bars(tagNo);
  const quiet = config.barcode.quietModules;
  const total = modules + 2 * quiet;
  return (
    <svg
      role="img"
      aria-label={`Barcode ${tagNo}`}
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

/** One tag at its real size: name, purity, HUID, weights, stones, the barcode and the tag number. */
export function TagLabel({ data, config = TAG_CONFIG }: { data: TagLabelData; config?: TagConfig }) {
  const { marginMm, fontMm } = config;
  const stones = [
    data.stoneCount === null ? null : `${data.stoneCount} ${data.stoneCount === 1 ? 'stone' : 'stones'}`,
    data.size,
  ].filter((p): p is string => Boolean(p));
  const identity = [data.purity, data.huid ? `HUID ${data.huid}` : null].filter((p): p is string => Boolean(p));
  const detail: CSSProperties = { fontSize: mm(fontMm.detail), lineHeight: LINE_HEIGHT, ...oneLine };
  return (
    <div
      className="tag-label"
      style={{
        width: mm(config.widthMm),
        height: mm(config.heightMm),
        boxSizing: 'border-box',
        padding: `${mm(marginMm.top)} ${mm(marginMm.right)} ${mm(marginMm.bottom)} ${mm(marginMm.left)}`,
        overflow: 'hidden',
        background: '#fff',
        color: '#000',
        fontFamily: 'Arial, Helvetica, sans-serif',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      <div style={{ fontSize: mm(fontMm.name), lineHeight: LINE_HEIGHT, fontWeight: 700, ...oneLine }}>{data.name}</div>
      {identity.length > 0 && <div style={detail}>{identity.join('  ')}</div>}
      <div
        style={{
          ...detail,
          fontSize: mm(fontMm.weights),
          display: 'flex',
          flexWrap: 'nowrap',
          columnGap: mm(config.weightsGapMm),
          textOverflow: 'clip',
        }}
      >
        <span style={{ whiteSpace: 'nowrap' }}>{`Gross ${data.grossG} g`}</span>
        <span style={{ whiteSpace: 'nowrap' }}>{`Net ${data.netG} g`}</span>
        <span style={{ whiteSpace: 'nowrap' }}>{`Stone ${data.stoneG} g`}</span>
      </div>
      {stones.length > 0 && <div style={detail}>{stones.join(' · ')}</div>}
      <Barcode tagNo={data.tagNo} config={config} />
      <div style={{ fontSize: mm(fontMm.tagNo), lineHeight: LINE_HEIGHT, fontWeight: 700, ...oneLine }}>{data.tagNo}</div>
    </div>
  );
}
