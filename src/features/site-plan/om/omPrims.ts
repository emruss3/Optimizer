/**
 * Slide primitives for the institutional deck. A slide laid out in primitives is drawn the same way by the PPTX
 * writer (buildOmDeck) and the on-screen preview (OmDeckPreview): one list of boxes in inches on the 13.333 x 7.5
 * sheet, type in points. Nothing here depends on the DOM or on pptxgenjs.
 */
import {
  OM_ACCENT, OM_CREAM, OM_GOLD, OM_GRID, OM_INK, OM_MUTED_TEXT, OM_TABLE_HEAD, OM_TILE_WASH, OM_WHITE,
} from './omTheme';

export type OmAlign = 'left' | 'center' | 'right' | 'justify';
export type OmFace = 'display' | 'body';

export interface OmRun {
  text: string;
  bold?: boolean;
  italic?: boolean;
  /** Hex without '#'. */
  color?: string;
  /** Start a new line (a new paragraph in a bulleted box) after this run. */
  br?: boolean;
}

export interface OmTextPrim {
  t: 'text';
  x: number; y: number; w: number; h: number;
  runs: OmRun[];
  /** Points. */
  size: number;
  color: string;
  face: OmFace;
  bold?: boolean;
  italic?: boolean;
  align?: OmAlign;
  valign?: 'top' | 'middle' | 'bottom';
  /** Line height as a multiple of the type size. */
  leading?: number;
  /** Each line (run ending in `br`) is a bulleted paragraph. */
  bullet?: boolean;
  /** Letter spacing, points: the reference tightens its display type and opens its small capitals. */
  track?: number;
}

export interface OmRectPrim {
  t: 'rect';
  x: number; y: number; w: number; h: number;
  fill?: string;
  /** 0 (clear) to 1 (solid); 1 when absent. */
  alpha?: number;
  line?: string;
  linePt?: number;
  ellipse?: boolean;
}

export interface OmImagePrim {
  t: 'img';
  x: number; y: number; w: number; h: number;
  /** A data URL, a public path, or raw SVG markup. */
  src: string;
  /** The picture's own size in pixels, when known: the PPTX writer needs it to crop or letterbox. */
  natW?: number;
  natH?: number;
  fit: 'cover' | 'contain';
  /** Fill behind a letterboxed picture. */
  bg?: string;
}

export interface OmCell {
  text: string;
  bold?: boolean;
  color?: string;
  fill?: string;
  align?: OmAlign;
}

export interface OmTablePrim {
  t: 'table';
  x: number; y: number; w: number;
  colW: number[];
  rowH: number;
  size: number;
  rows: OmCell[][];
}

export type OmPrim = OmTextPrim | OmRectPrim | OmImagePrim | OmTablePrim;

/** Raw SVG markup, as an image source a browser and PowerPoint both read. */
export function omImageSrc(src: string): string {
  if (src.startsWith('data:') || !src.trimStart().startsWith('<')) return src;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(src)}`;
}

/** The box a picture occupies when it is fitted whole inside a slot, centred. */
export function containBox(
  slot: { x: number; y: number; w: number; h: number }, natW: number, natH: number,
): { x: number; y: number; w: number; h: number } {
  if (!(natW > 0 && natH > 0)) return slot;
  const scale = Math.min(slot.w / natW, slot.h / natH);
  const w = natW * scale, h = natH * scale;
  return { x: slot.x + (slot.w - w) / 2, y: slot.y + (slot.h - h) / 2, w, h };
}

/** The size in pixels an SVG declares (width/height, else its viewBox). */
export function svgNaturalSize(svg: string): { w: number; h: number } | null {
  const head = svg.slice(0, 600);
  const vb = /viewBox="\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)\s*"/.exec(head);
  if (vb) {
    const w = Number(vb[1]), h = Number(vb[2]);
    if (w > 0 && h > 0) return { w, h };
  }
  const w = /\bwidth="([\d.]+)(?:px)?"/.exec(head), h = /\bheight="([\d.]+)(?:px)?"/.exec(head);
  if (w && h && Number(w[1]) > 0 && Number(h[1]) > 0) return { w: Number(w[1]), h: Number(h[1]) };
  return null;
}

// ── Builders ────────────────────────────────────────────────────────────────

type TextOpts = Partial<Pick<OmTextPrim, 'color' | 'face' | 'bold' | 'italic' | 'align' | 'valign' | 'leading' | 'bullet' | 'track'>>;

/** The reference's tracking on display type: about -3.5% of the size from 21 pt up, none below. */
export function displayTrack(size: number): number {
  return size >= 21 ? -Math.round(size * 0.035 * 4) / 4 : 0;
}

export function text(
  x: number, y: number, w: number, h: number, content: string | OmRun[], size: number, opts: TextOpts = {},
): OmTextPrim {
  const track = opts.track ?? (opts.face === 'display' ? displayTrack(size) : 0);
  return {
    t: 'text', x, y, w, h, size,
    runs: typeof content === 'string' ? [{ text: content }] : content,
    color: opts.color ?? OM_INK,
    face: opts.face ?? 'body',
    ...(track ? { track } : {}),
    ...(opts.bold ? { bold: true } : {}),
    ...(opts.italic ? { italic: true } : {}),
    ...(opts.align ? { align: opts.align } : {}),
    ...(opts.valign ? { valign: opts.valign } : {}),
    ...(opts.leading ? { leading: opts.leading } : {}),
    ...(opts.bullet ? { bullet: true } : {}),
  };
}

export function rect(x: number, y: number, w: number, h: number, fill: string, alpha?: number): OmRectPrim {
  return { t: 'rect', x, y, w, h, fill, ...(alpha != null && alpha < 1 ? { alpha } : {}) };
}

export function image(
  x: number, y: number, w: number, h: number,
  media: { src: string; w?: number; h?: number }, fit: 'cover' | 'contain' = 'cover', bg?: string,
): OmImagePrim {
  const nat = media.w && media.h ? { w: media.w, h: media.h }
    : media.src.trimStart().startsWith('<') ? svgNaturalSize(media.src) : null;
  return {
    t: 'img', x, y, w, h, src: media.src, fit,
    ...(nat ? { natW: nat.w, natH: nat.h } : {}),
    ...(bg ? { bg } : {}),
  };
}

/**
 * Lines a string takes in a box, estimated from average glyph widths (Inter about 0.53 em, bold 0.57; Inter Tight
 * bold capitals about 0.6). An estimate for stacking boxes, not a measurement: callers leave slack.
 */
export function estLines(content: string, size: number, w: number, opts: { bold?: boolean; face?: OmFace } = {}): number {
  const em = opts.face === 'display' ? 0.6 : opts.bold ? 0.57 : 0.53;
  const perLine = Math.max(1, Math.floor((w * 72) / (size * em)));
  return Math.max(1, Math.ceil(content.length / perLine));
}

/** A display headline in capitals; `lead` is the part set in the accent colour (the reference's split titles). */
export function headline(
  x: number, y: number, w: number, h: number, size: number, title: string, lead?: string, color: string = OM_INK,
): OmTextPrim {
  const upper = title.toUpperCase();
  const first = lead?.toUpperCase();
  const runs: OmRun[] = first && upper.startsWith(first)
    ? [{ text: first, color: OM_ACCENT }, { text: upper.slice(first.length) }]
    : [{ text: upper }];
  return text(x, y, w, h, runs, size, { face: 'display', bold: true, color, leading: 1.12 });
}

/** A small capitals label in the accent colour above a table or a panel. */
export function sectionLabel(x: number, y: number, w: number, label: string, size = 17): OmTextPrim {
  return text(x, y, w, size / 72 * 1.35, label.toUpperCase(), size, { face: 'display', bold: true, color: OM_ACCENT });
}

export type TileTone = 'dark' | 'wash' | 'accent' | 'white';

const TILE_FILL: Record<TileTone, string> = { dark: OM_INK, wash: OM_TILE_WASH, accent: OM_ACCENT, white: OM_WHITE };

/** A figure tile: a large number over a short bold label, centred (the reference's KPI blocks). */
export function tile(
  x: number, y: number, w: number, h: number, tone: TileTone, figure: string, label: string,
  figSize: number, labelSize: number, align: OmAlign = 'center',
): OmPrim[] {
  const ink = tone === 'dark' || tone === 'accent' ? OM_WHITE : OM_INK;
  const pad = align === 'left' ? 0.14 : 0.08;
  const figH = figSize / 72 * 1.18;
  const labelH = Math.min(Math.max(labelSize / 72 * 1.3, h - figH - 0.2), labelSize / 72 * 2.7);
  const top = y + Math.max(0.06, (h - figH - labelH) / 2);
  const out: OmPrim[] = [];
  if (tone === 'white') {
    out.push({ t: 'rect', x, y, w, h, fill: OM_WHITE, line: OM_GRID, linePt: 0.75 });
  } else {
    out.push(rect(x, y, w, h, TILE_FILL[tone]));
  }
  out.push(text(x + pad, top, w - 2 * pad, figH, figure, figSize, {
    face: 'display', bold: true, color: ink, align, leading: 1.05,
  }));
  out.push(text(x + pad, top + figH + 0.02, w - 2 * pad, labelSize / 72 * 2.7, label, labelSize, {
    bold: true, color: ink, align, leading: 1.25,
  }));
  return out;
}

export interface TableSpec {
  x: number; y: number; w: number;
  colW: number[];
  rowH: number;
  size: number;
  head?: string[];
  body: string[][];
  /** Body rows (0-based) set on the wash fill: the base case, the subject. */
  washRows?: number[];
  /** Body rows set bold: totals. */
  boldRows?: number[];
  /** Columns aligned left; every other column is right-aligned. Column 0 by default. */
  leftCols?: number[];
  /** Colour of the first column's text in the body (the reference's risk names). */
  firstColColor?: string;
  /** [row, col] cells in the body set in the accent colour. */
  accentCells?: Array<[number, number]>;
}

export function table(spec: TableSpec): OmTablePrim {
  const left = new Set(spec.leftCols ?? [0]);
  const wash = new Set(spec.washRows ?? []);
  const bold = new Set(spec.boldRows ?? []);
  const accent = new Set((spec.accentCells ?? []).map(([r, c]) => `${r}:${c}`));
  const align = (c: number): OmAlign => (left.has(c) ? 'left' : 'right');
  const rows: OmCell[][] = [];
  if (spec.head) {
    rows.push(spec.head.map((h, c) => ({ text: h, bold: true, color: OM_WHITE, fill: OM_TABLE_HEAD, align: align(c) })));
  }
  spec.body.forEach((row, r) => {
    rows.push(row.map((cell, c) => ({
      text: cell,
      color: accent.has(`${r}:${c}`) ? OM_ACCENT : c === 0 && spec.firstColColor ? spec.firstColColor : OM_INK,
      align: align(c),
      ...(bold.has(r) ? { bold: true } : {}),
      ...(wash.has(r) ? { fill: OM_TILE_WASH } : {}),
    })));
  });
  return { t: 'table', x: spec.x, y: spec.y, w: spec.w, colW: spec.colW, rowH: spec.rowH, size: spec.size, rows };
}

/** The height a table takes on the sheet, inches. */
export function tableHeight(t: OmTablePrim): number {
  return t.rows.length * t.rowH;
}

/** A footnote line in the muted colour. */
export function footnote(x: number, y: number, w: number, note: string, size = 12): OmTextPrim {
  return text(x, y, w, size / 72 * 2.6, note, size, { color: OM_MUTED_TEXT, italic: true, leading: 1.25 });
}

/** A numbered step on a horizontal timeline: marker, rule, title, when, detail. */
export function timelineStep(
  x: number, y: number, w: number, step: { n: string; title: string; when: string; detail: string },
  sizes: { title: number; body: number } = { title: 14.5, body: 12.5 },
): OmPrim[] {
  const titleH = sizes.title / 72 * 1.3, bodyH = sizes.body / 72 * 1.3;
  return [
    rect(x, y + 0.045, w, 0.025, OM_INK),
    { t: 'rect', x, y, w: 0.11, h: 0.11, fill: OM_CREAM, line: OM_INK, linePt: 1.5 },
    text(x, y + 0.2, w - 0.1, titleH, `${step.n}   ${step.title}`, sizes.title, { bold: true }),
    text(x, y + 0.2 + titleH + 0.07, w - 0.1, bodyH, step.when, sizes.body, { color: OM_ACCENT }),
    text(x, y + 0.2 + titleH + 0.07 + bodyH + 0.06, w - 0.12, bodyH * 2.2, step.detail, sizes.body, { leading: 1.25 }),
  ];
}

/** Label left, value right, on one line of a dark panel. */
export function railRow(
  x: number, y: number, w: number, label: string, value: string, size: number, gold = false, bold = false,
): OmPrim[] {
  const color = gold ? OM_GOLD : OM_WHITE;
  const h = size / 72 * 1.35;
  return [
    text(x, y, w * 0.8, h, label, size, { color, bold: gold || bold }),
    text(x + w * 0.36, y, w * 0.64, h, value, size, { color, bold: gold, align: 'right' }),
  ];
}
