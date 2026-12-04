/**
 * Draws a slide's primitives (om/omPrims) into a pptxgenjs slide. The preview draws the same list in HTML
 * (OmDeckPreview), so the download and the screen are one drawing.
 */
import type PptxGenJS from 'pptxgenjs';
import type { OmSlide } from './deckModel';
import { containBox, omImageSrc, type OmImagePrim, type OmPrim, type OmTablePrim, type OmTextPrim } from './omPrims';
import { OM_BODY, OM_CREAM, OM_DISPLAY, OM_GRID, OM_H, OM_TILE_WASH, OM_W } from './omTheme';

/** Cell padding of the reference's tables, inches. */
const CELL_PAD = 0.068;

function utf8ToBase64(text: string): string {
  if (typeof Buffer !== 'undefined') return Buffer.from(text, 'utf8').toString('base64');
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]!);
  return btoa(binary);
}

/** What pptxgenjs embeds: a base64 data URL. Raw SVG is wrapped; a path it cannot read here is dropped. */
export function pptxImageData(src: string): string | null {
  const s = src.trimStart();
  if (s.startsWith('<')) return `data:image/svg+xml;base64,${utf8ToBase64(src)}`;
  if (/^data:image\/svg\+xml[;,]/i.test(s) && !/;base64,/i.test(s.slice(0, 64))) {
    const body = s.slice(s.indexOf(',') + 1);
    try { return `data:image/svg+xml;base64,${utf8ToBase64(decodeURIComponent(body))}`; } catch { return null; }
  }
  return s.startsWith('data:image/') ? src : null;
}

function drawText(slide: PptxGenJS.Slide, p: OmTextPrim) {
  const face = p.face === 'display' ? OM_DISPLAY : OM_BODY;
  const runs = p.runs.filter(r => r.text !== '' || r.br);
  if (!runs.length) return;
  const parts = runs.map((r, i) => ({
    text: r.text,
    options: {
      ...(r.bold ?? p.bold ? { bold: true } : {}),
      ...(r.italic ?? p.italic ? { italic: true } : {}),
      color: r.color ?? p.color,
      ...(r.br && i < runs.length - 1 ? { breakLine: true } : {}),
      ...(p.bullet ? { bullet: { indent: 13 } } : {}),
    },
  }));
  slide.addText(parts, {
    x: p.x, y: p.y, w: p.w, h: p.h,
    fontSize: p.size, fontFace: face, color: p.color,
    align: p.align ?? 'left', valign: p.valign ?? 'top',
    margin: 0, fit: 'none', wrap: true,
    lineSpacing: Math.round(p.size * (p.leading ?? 1.2) * 100) / 100,
    ...(p.track ? { charSpacing: p.track } : {}),
    ...(p.bullet ? { paraSpaceAfter: Math.round(p.size * 0.3) } : {}),
  });
}

function drawImage(slide: PptxGenJS.Slide, p: OmImagePrim) {
  const data = pptxImageData(p.src);
  if (p.bg || !data) {
    slide.addShape('rect', { x: p.x, y: p.y, w: p.w, h: p.h, fill: { color: p.bg ?? OM_TILE_WASH } });
  }
  if (!data) return;
  const known = !!(p.natW && p.natH && p.natW > 0 && p.natH > 0);
  if (p.fit === 'contain') {
    const box = known ? containBox(p, p.natW!, p.natH!) : p;
    slide.addImage({ data, x: box.x, y: box.y, w: box.w, h: box.h });
    return;
  }
  if (!known) {
    slide.addImage({ data, x: p.x, y: p.y, w: p.w, h: p.h });
    return;
  }
  // pptxgenjs crops from the ratio of the picture's stated size to the frame, so state it at the picture's shape
  slide.addImage({
    data, x: p.x, y: p.y, w: p.h * (p.natW! / p.natH!), h: p.h,
    sizing: { type: 'cover', w: p.w, h: p.h },
  });
}

function drawTable(slide: PptxGenJS.Slide, p: OmTablePrim) {
  const rows = p.rows.map(row => row.map(c => ({
    text: c.text,
    options: {
      color: c.color,
      align: c.align ?? 'left',
      ...(c.bold ? { bold: true } : {}),
      ...(c.fill ? { fill: { color: c.fill } } : {}),
    },
  })));
  slide.addTable(rows as PptxGenJS.TableRow[], {
    x: p.x, y: p.y, w: p.w, colW: p.colW, rowH: p.rowH,
    fontSize: p.size, fontFace: OM_BODY, valign: 'middle',
    margin: [CELL_PAD * 0.6, CELL_PAD, CELL_PAD * 0.6, CELL_PAD],
    border: { type: 'solid', pt: 1, color: OM_GRID },
  });
}

export function drawPrim(slide: PptxGenJS.Slide, p: OmPrim) {
  if (p.t === 'text') drawText(slide, p);
  else if (p.t === 'img') drawImage(slide, p);
  else if (p.t === 'table') drawTable(slide, p);
  else {
    slide.addShape(p.ellipse ? 'ellipse' : 'rect', {
      x: p.x, y: p.y, w: p.w, h: p.h,
      ...(p.fill
        ? { fill: { color: p.fill, ...(p.alpha != null && p.alpha < 1 ? { transparency: Math.round((1 - p.alpha) * 100) } : {}) } }
        : {}),
      ...(p.line ? { line: { color: p.line, width: p.linePt ?? 1 } } : {}),
    });
  }
}

/** A slide laid out in primitives: the sheet colour, then every box in order. */
export function renderPrimSlide(pptx: PptxGenJS, s: OmSlide): PptxGenJS.Slide {
  const slide = pptx.addSlide();
  slide.background = { color: s.bg ?? OM_CREAM };
  slide.addShape('rect', { x: 0, y: 0, w: OM_W, h: OM_H, fill: { color: s.bg ?? OM_CREAM } });
  for (const p of s.prims ?? []) drawPrim(slide, p);
  return slide;
}

export { omImageSrc };
