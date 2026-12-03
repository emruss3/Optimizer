/**
 * A slide laid out in primitives (om/omPrims), drawn in HTML. The PPTX writer draws the same list (omPrimsPptx), so
 * what is on screen is what downloads. Every length is in container-query units of the slide's own width, so the
 * slide is exact at any size: the Documents thumbnail, the preview and the printed page.
 */
import React from 'react';
import type { OmSlide } from './deckModel';
import {
  omImageSrc, type OmImagePrim, type OmPrim, type OmRectPrim, type OmRun, type OmTablePrim, type OmTextPrim,
} from './omPrims';
import { OM_CREAM, OM_GRID, OM_H, OM_W } from './omTheme';

/** One inch and one point of the 13.333 in sheet, in hundredths of the slide's width. */
const IN = 100 / OM_W;
const PT = IN / 72;
const inch = (v: number): string => `${(v * IN).toFixed(4)}cqw`;
const pt = (v: number): string => `${(v * PT).toFixed(4)}cqw`;
const hex = (c: string): string => `#${c}`;

function rgba(c: string, alpha: number): string {
  const n = parseInt(c, 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

const box = (p: { x: number; y: number; w: number; h: number }): React.CSSProperties => ({
  position: 'absolute', left: inch(p.x), top: inch(p.y), width: inch(p.w), height: inch(p.h),
});

function Run({ r, base }: { r: OmRun; base: OmTextPrim }) {
  const bold = r.bold ?? base.bold;
  const italic = r.italic ?? base.italic;
  return (
    <span style={{
      ...(r.color ? { color: hex(r.color) } : {}),
      ...(bold ? { fontWeight: 700 } : {}),
      ...(italic ? { fontStyle: 'italic' } : {}),
    }}>{r.text}</span>
  );
}

/** Runs split into lines at each `br`. */
function paragraphs(runs: OmRun[]): OmRun[][] {
  const out: OmRun[][] = [[]];
  runs.forEach((r, i) => {
    out[out.length - 1]!.push(r);
    if (r.br && i < runs.length - 1) out.push([]);
  });
  return out.filter(line => line.some(r => r.text !== ''));
}

function TextPrim({ p }: { p: OmTextPrim }) {
  const lines = paragraphs(p.runs);
  if (!lines.length) return null;
  const justify = p.valign === 'middle' ? 'center' : p.valign === 'bottom' ? 'flex-end' : 'flex-start';
  // Tightly leaded type sits lower in a browser's line box than on a slide, which sets the first baseline about
  // four fifths of the line down: lift it by the difference so a headline clears the rule under it here as there.
  const leading = p.leading ?? 1.2;
  const lift = justify === 'flex-start' ? Math.max(0, 0.363 - 0.3 * leading) : 0;
  return (
    <div style={{ ...box(p), display: 'flex', flexDirection: 'column', justifyContent: justify }}>
      <div style={{
        fontFamily: p.face === 'display' ? 'var(--om-display)' : 'var(--om-body)',
        fontSize: pt(p.size),
        lineHeight: leading,
        ...(lift ? { transform: `translateY(-${lift.toFixed(3)}em)` } : {}),
        color: hex(p.color),
        fontWeight: p.bold ? 700 : 400,
        fontStyle: p.italic ? 'italic' : 'normal',
        textAlign: p.align ?? 'left',
        letterSpacing: p.track ? pt(p.track) : 'normal',
        whiteSpace: 'pre-wrap',
        overflowWrap: 'break-word',
      }}>
        {lines.map((line, i) => (p.bullet ? (
          <div key={i} style={{ position: 'relative', paddingLeft: pt(13), marginBottom: pt(p.size * 0.3) }}>
            <span style={{ position: 'absolute', left: 0 }}>•</span>
            {line.map((r, j) => <Run key={j} r={r} base={p} />)}
          </div>
        ) : (
          <div key={i}>{line.map((r, j) => <Run key={j} r={r} base={p} />)}</div>
        )))}
      </div>
    </div>
  );
}

function RectPrim({ p }: { p: OmRectPrim }) {
  return (
    <div style={{
      ...box(p), boxSizing: 'border-box',
      ...(p.fill ? { background: p.alpha != null && p.alpha < 1 ? rgba(p.fill, p.alpha) : hex(p.fill) } : {}),
      ...(p.line ? { border: `${pt(p.linePt ?? 1)} solid ${hex(p.line)}` } : {}),
      ...(p.ellipse ? { borderRadius: '50%' } : {}),
    }} />
  );
}

function ImagePrim({ p }: { p: OmImagePrim }) {
  return (
    <div style={{ ...box(p), overflow: 'hidden', ...(p.bg ? { background: hex(p.bg) } : {}) }}>
      <img
        src={omImageSrc(p.src)} alt="" draggable={false}
        style={{ display: 'block', width: '100%', height: '100%', objectFit: p.fit, objectPosition: 'center' }}
      />
    </div>
  );
}

function TablePrim({ p }: { p: OmTablePrim }) {
  const total = p.colW.reduce((a, b) => a + b, 0) || 1;
  return (
    <table style={{
      position: 'absolute', left: inch(p.x), top: inch(p.y), width: inch(p.w),
      borderCollapse: 'collapse', tableLayout: 'fixed',
      fontFamily: 'var(--om-body)', fontSize: pt(p.size), lineHeight: 1.2,
    }}>
      <colgroup>{p.colW.map((w, i) => <col key={i} style={{ width: `${(w / total) * 100}%` }} />)}</colgroup>
      <tbody>
        {p.rows.map((row, r) => (
          <tr key={r} style={{ height: inch(p.rowH) }}>
            {row.map((c, i) => (
              <td key={i} style={{
                border: `${pt(1)} solid ${hex(OM_GRID)}`,
                padding: `${inch(0.04)} ${inch(0.068)}`,
                verticalAlign: 'middle',
                textAlign: c.align ?? 'left',
                color: c.color ? hex(c.color) : 'inherit',
                fontWeight: c.bold ? 700 : 400,
                ...(c.fill ? { background: hex(c.fill) } : {}),
              }}>{c.text}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Prim({ p }: { p: OmPrim }) {
  if (p.t === 'text') return <TextPrim p={p} />;
  if (p.t === 'img') return <ImagePrim p={p} />;
  if (p.t === 'table') return <TablePrim p={p} />;
  return <RectPrim p={p} />;
}

export function PrimSlideView({ slide }: { slide: OmSlide }) {
  return (
    <div
      className="om-slide om-prim-slide"
      data-om-kind={slide.kind}
      style={{
        position: 'relative',
        width: '100%',
        aspectRatio: `${OM_W} / ${OM_H}`,
        containerType: 'inline-size',
        background: hex(slide.bg ?? OM_CREAM),
        color: 'var(--om-ink)',
        overflow: 'hidden',
        fontFamily: 'var(--om-body)',
      }}
    >
      {(slide.prims ?? []).map((p, i) => <Prim key={i} p={p} />)}
    </div>
  );
}
