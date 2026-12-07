/**
 * Audience OM / investment deck as PPTX.
 * Formatting copied from Callington & Carlyle LP Investment Deck:
 * 13.33×7.5, Inter Tight / Inter, scheme #524927 / #FFFDF8 / #AF8D6E,
 * accent-then-ink split headlines, dark right rail, white table heads.
 */
import PptxGenJS from 'pptxgenjs';
import { buildOmDeckModel, type OmDeckInput, type OmDeckModel, type OmSlide } from './deckModel';
import { embedPortableOmMedia } from './omPortableMedia';
import { renderPrimSlide } from './omPrimsPptx';
import {
  OM_ACCENT as ACCENT,
  OM_BODY as BODY,
  OM_CREAM as CREAM,
  OM_DISPLAY as DISPLAY,
  OM_GOLD as GOLD,
  OM_H as H,
  OM_INK as INK,
  OM_M as M,
  OM_RAIL_BG as RAIL_BG,
  OM_RULE as RULE,
  OM_TABLE_HEAD as TABLE_HEAD,
  OM_TAUPE as TAUPE,
  OM_W as W,
  OM_WASH as WASH,
  OM_WHITE as WHITE,
} from './omTheme';

function utf8ToBase64(text: string): string {
  if (typeof Buffer !== 'undefined') return Buffer.from(text, 'utf8').toString('base64');
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]!);
  return btoa(binary);
}

function svgToDataUrl(svg: string): string {
  if (svg.startsWith('data:')) return svg;
  return `data:image/svg+xml;base64,${utf8ToBase64(svg)}`;
}

function creamSlide(pptx: PptxGenJS): PptxGenJS.Slide {
  const slide = pptx.addSlide();
  slide.addShape('rect', { x: 0, y: 0, w: W, h: H, fill: { color: CREAM } });
  return slide;
}

function addFooter(slide: PptxGenJS.Slide, model: OmDeckModel, page: number, total: number, note?: string) {
  if (note) {
    slide.addText(note, {
      x: M, y: H - 0.52, w: W - 2 * M, h: 0.26,
      fontSize: 12, color: INK, fontFace: BODY,
    });
  }
  slide.addText(
    `${model.audienceLabel}  ·  Parcel Proforma  ·  Confidential  ·  Preliminary  ·  ${page} / ${total}`,
    {
      x: M, y: H - 0.28, w: W - 2 * M, h: 0.2,
      fontSize: 10, color: TAUPE, fontFace: BODY,
    },
  );
}

/**
 * Callington split headline: first line ACCENT (#AF8D6E), second line INK (#524927),
 * Inter Tight bold — e.g. "SOURCES" / "& USES" at 42pt, or single 48pt ink title.
 */
function addSplitHeadline(slide: PptxGenJS.Slide, title: string, line2?: string, y = 0.28, size = 42): number {
  let top = title.toUpperCase();
  let bottom = line2?.toUpperCase();
  if (!bottom && title.includes(' & ')) {
    const parts = title.split(' & ');
    top = parts[0].toUpperCase();
    bottom = `& ${parts.slice(1).join(' & ')}`.toUpperCase();
  }

  if (bottom) {
    slide.addText(top, {
      x: M, y, w: W - 2 * M, h: size / 72 + 0.15,
      fontSize: size, bold: true, color: ACCENT, fontFace: DISPLAY, margin: 0,
    });
    const next = y + size / 72 + 0.02;
    slide.addText(bottom, {
      x: M, y: next, w: W - 2 * M, h: size / 72 + 0.15,
      fontSize: size, bold: true, color: INK, fontFace: DISPLAY, margin: 0,
    });
    return next + size / 72 + 0.12;
  }

  slide.addText(top, {
    x: M, y, w: W - 2 * M, h: size / 72 + 0.2,
    fontSize: size, bold: true, color: INK, fontFace: DISPLAY, margin: 0,
  });
  return y + size / 72 + 0.18;
}

function addNarrative(slide: PptxGenJS.Slide, text: string, y: number, w = W - 2 * M): number {
  // Callington overview body is ~15.5pt Inter; S&U lede is 14pt bold Inter
  slide.addText(text, {
    x: M, y, w, h: 0.95,
    fontSize: 14, bold: true, color: INK, fontFace: BODY, valign: 'top',
  });
  return y + 1.0;
}

function kvTable(
  slide: PptxGenJS.Slide,
  head: string[],
  body: string[][],
  x: number,
  y: number,
  w: number,
) {
  const n = Math.max(1, head.length);
  const colW = n === 2
    ? [w * 0.58, w * 0.42]
    : n === 3
      ? [w * 0.46, w * 0.32, w * 0.22]
      : head.map(() => w / n);
  const rows = [
    head.map(h => ({
      text: h,
      options: { bold: true, color: WHITE, fill: { color: TABLE_HEAD }, align: 'left' as const },
    })),
    ...body.map((row, ri) => row.map(cell => ({
      text: cell,
      options: {
        color: INK,
        fill: { color: ri % 2 === 0 ? CREAM : WASH },
        align: 'left' as const,
      },
    }))),
  ];
  slide.addTable(rows, {
    x, y, w, colW,
    border: [{ type: 'solid', pt: 0.5, color: 'CBCAC6' }],
    fontFace: BODY, fontSize: 14, valign: 'middle',
  });
}

function renderSectionBreak(
  pptx: PptxGenJS,
  model: OmDeckModel,
  s: OmSlide,
  page: number,
  total: number,
  media: { still?: string | null },
) {
  // Callington CF section is a full-bleed image under a short split title.
  if (media.still && s.includeStill !== false) {
    const slide = pptx.addSlide();
    try {
      slide.addImage({ data: media.still, x: 0, y: 0, w: W, h: H });
    } catch {
      slide.addShape('rect', { x: 0, y: 0, w: W, h: H, fill: { color: CREAM } });
    }
    slide.addShape('rect', { x: 0, y: 0, w: W, h: 1.35, fill: { color: CREAM } });
    slide.addText(s.title.toUpperCase(), {
      x: M, y: 0.22, w: W - 2 * M, h: 0.5,
      fontSize: 36, bold: true, color: ACCENT, fontFace: DISPLAY, margin: 0,
    });
    if (s.titleLine2) {
      slide.addText(s.titleLine2.toUpperCase(), {
        x: M, y: 0.68, w: W - 2 * M, h: 0.45,
        fontSize: 36, bold: true, color: INK, fontFace: DISPLAY, margin: 0,
      });
    }
    addFooter(slide, model, page, total);
    return;
  }
  const slide = creamSlide(pptx);
  slide.addShape('rect', { x: M, y: 2.4, w: 0.08, h: 2.2, fill: { color: GOLD } });
  slide.addText(s.title.toUpperCase(), {
    x: M + 0.35, y: 2.5, w: 10, h: 0.7,
    fontSize: 42, bold: true, color: ACCENT, fontFace: DISPLAY, margin: 0,
  });
  if (s.titleLine2) {
    slide.addText(s.titleLine2.toUpperCase(), {
      x: M + 0.35, y: 3.2, w: 10, h: 0.6,
      fontSize: 42, bold: true, color: INK, fontFace: DISPLAY, margin: 0,
    });
  }
  if (s.narrative) {
    slide.addText(s.narrative, {
      x: M + 0.35, y: 4.0, w: 8, h: 0.5,
      fontSize: 14, color: TAUPE, fontFace: BODY,
    });
  }
  addFooter(slide, model, page, total);
}

function renderInvestmentTerms(
  pptx: PptxGenJS,
  model: OmDeckModel,
  s: OmSlide,
  page: number,
  total: number,
) {
  const slide = creamSlide(pptx);
  let y = addSplitHeadline(slide, s.title, s.titleLine2, 0.22, 36);
  if (s.narrative) {
    slide.addText(s.narrative, {
      x: M, y: y + 0.02, w: W - 2 * M, h: 0.7,
      fontSize: 14.5, color: INK, fontFace: BODY, valign: 'top',
    });
    y += 0.8;
  }

  if (s.steps?.length) {
    const stepW = (W - 2 * M - 0.25) / s.steps.length;
    s.steps.forEach((step, i) => {
      const x = M + i * (stepW + 0.05);
      slide.addText(`${step.n}   ${step.title}`, {
        x, y: y + 0.05, w: stepW, h: 0.32,
        fontSize: 14, bold: true, color: INK, fontFace: BODY,
      });
      slide.addText(step.when, {
        x, y: y + 0.4, w: stepW, h: 0.26,
        fontSize: 12, color: ACCENT, fontFace: BODY, bold: true,
      });
      slide.addText(step.detail, {
        x, y: y + 0.7, w: stepW - 0.08, h: 0.55,
        fontSize: 12, color: TAUPE, fontFace: BODY,
      });
    });
    y += 1.45;
  }

  // Callington large equity / hold figures under the timeline
  if (s.callouts?.length) {
    const cw = (W - 2 * M) / s.callouts.length;
    s.callouts.forEach((c, i) => {
      const x = M + i * cw;
      slide.addText(c.value, {
        x, y: y + 0.1, w: cw - 0.15, h: 0.7,
        fontSize: 32, bold: true, color: INK, fontFace: DISPLAY, margin: 0,
      });
      slide.addText(c.label, {
        x, y: y + 0.85, w: cw - 0.15, h: 0.35,
        fontSize: 12, color: INK, fontFace: BODY,
      });
    });
    y += 1.4;
  }

  if (s.rows?.length) {
    slide.addText('INVESTOR TERMS', {
      x: M, y, w: 6, h: 0.28,
      fontSize: 13, bold: true, color: INK, fontFace: DISPLAY,
    });
    const colW = (W - 2 * M) / Math.min(5, s.rows.length);
    s.rows.slice(0, 5).forEach((row, i) => {
      const x = M + i * colW;
      slide.addText(row[0], {
        x, y: y + 0.35, w: colW - 0.12, h: 0.28,
        fontSize: 11, color: TAUPE, fontFace: BODY,
      });
      slide.addText(row[1], {
        x, y: y + 0.65, w: colW - 0.12, h: 0.35,
        fontSize: 13, bold: true, color: INK, fontFace: BODY,
      });
    });
  }

  addFooter(slide, model, page, total, s.note);
}

function renderModuleGap(
  pptx: PptxGenJS,
  model: OmDeckModel,
  s: OmSlide,
  page: number,
  total: number,
) {
  const slide = creamSlide(pptx);
  let y = addSplitHeadline(slide, s.title, s.titleLine2, 0.32);
  // Intentional gap banner
  slide.addShape('rect', {
    x: M, y: y + 0.05, w: W - 2 * M, h: 0.55, fill: { color: WASH },
  });
  slide.addText('MODULE NOT YET WIRED TO THIS REVISION — SHOWN SO THE PACKAGE STAYS INSTITUTIONALLY COMPLETE', {
    x: M + 0.2, y: y + 0.15, w: W - 2 * M - 0.4, h: 0.35,
    fontSize: 12, bold: true, color: INK, fontFace: BODY,
  });
  y += 0.75;
  if (s.narrative) y = addNarrative(slide, s.narrative, y);
  if (s.bullets?.length) {
    slide.addText(
      s.bullets.map(b => ({ text: b, options: { bullet: { code: '25AA' }, breakLine: true } })),
      {
        x: M, y, w: 7.5, h: 2.4,
        fontSize: 14, color: INK, fontFace: BODY, valign: 'top', paraSpacing: 8,
      },
    );
  }
  if (s.rows?.length) {
    slide.addTable(
      s.rows.map(([k, v], i) => [
        { text: k, options: { bold: true, color: INK, fill: { color: i % 2 === 0 ? WASH : WHITE } } },
        { text: v, options: { color: TAUPE, fill: { color: i % 2 === 0 ? WASH : WHITE } } },
      ]),
      {
        x: 8.3, y: y, w: 4.5, colW: [2.4, 2.1],
        border: [{ type: 'solid', pt: 0.4, color: RULE }],
        fontFace: BODY, fontSize: 12, valign: 'middle',
      },
    );
  }
  addFooter(slide, model, page, total, s.note);
}

function renderTitleSlide(
  pptx: PptxGenJS,
  model: OmDeckModel,
  s: OmSlide,
  page: number,
  total: number,
  media: { still?: string | null },
) {
  const slide = pptx.addSlide();
  // Callington title: full-bleed photo when available; cream institutional cover otherwise
  // (empty ink void without photography reads unfinished).
  const photo = !!media.still;
  if (photo) {
    try {
      slide.addImage({ data: media.still!, x: 0, y: 0, w: W, h: H });
      slide.addShape('rect', { x: 0, y: 0, w: W, h: H, fill: { color: INK }, transparency: 42 });
    } catch {
      slide.addShape('rect', { x: 0, y: 0, w: W, h: H, fill: { color: CREAM } });
    }
  } else {
    slide.addShape('rect', { x: 0, y: 0, w: W, h: H, fill: { color: CREAM } });
  }
  const ink = photo ? WHITE : INK;
  const soft = photo ? 'EDE9DE' : TAUPE;
  slide.addShape('rect', { x: 4.0, y: 1.55, w: 0.07, h: 3.7, fill: { color: GOLD } });

  slide.addText(s.bullets?.[0] || model.audienceLabel, {
    x: 4.22, y: 1.55, w: 8, h: 0.35,
    fontSize: 15, color: soft, fontFace: BODY,
  });

  // 72pt Inter Tight bold — Callington display size
  slide.addText(s.title, {
    x: 4.22, y: 1.95, w: 8.5, h: 1.1,
    fontSize: 72, bold: true, color: ink, fontFace: DISPLAY, margin: 0,
  });
  if (s.titleLine2) {
    slide.addText(s.titleLine2, {
      x: 4.22, y: 3.05, w: 8.5, h: 1.0,
      fontSize: 72, bold: true, color: ink, fontFace: DISPLAY, margin: 0,
    });
  }

  if (s.subtitle) {
    slide.addText(s.subtitle, {
      x: 4.22, y: 4.25, w: 8.5, h: 0.35,
      fontSize: 15, color: soft, fontFace: BODY,
    });
  }
  if (s.narrative) {
    slide.addText(s.narrative, {
      x: 4.22, y: 4.7, w: 8.2, h: 0.95,
      fontSize: 16, color: photo ? 'EDE9DE' : INK, fontFace: BODY,
    });
  }

  slide.addText(
    `Presented by Parcel Proforma  ·  Confidential  ·  ${page} / ${total}`,
    { x: 4.22, y: H - 0.4, w: 8.5, h: 0.25, fontSize: 12, color: TAUPE, fontFace: BODY },
  );
}

/** Callington acquisition-pricing: three giant figures with arrows + captions. */
function renderPricingBand(
  pptx: PptxGenJS,
  model: OmDeckModel,
  s: OmSlide,
  page: number,
  total: number,
) {
  const slide = creamSlide(pptx);
  let y = addSplitHeadline(slide, s.title, s.titleLine2, 0.35, 36);
  if (s.narrative) {
    slide.addText(s.narrative, {
      x: M, y: y + 0.05, w: W - 2 * M, h: 0.95,
      fontSize: 15.5, color: INK, fontFace: BODY, valign: 'top',
    });
    y += 1.1;
  }
  const bands = s.callouts ?? [];
  const caps = s.bullets ?? [];
  // Arrows only for basis progression (Land → All-in → Exit). Unit-mix shares stay flat.
  const showArrows = caps.length > 0 && caps.every(c => /^a unit/i.test(c.trim()));
  const maxBands = showArrows ? 3 : 4;
  const shown = bands.slice(0, maxBands);
  const n = shown.length || 1;
  const gap = showArrows ? 0.55 : 0.35;
  const colW = (W - 2 * M - gap * (n - 1)) / n;
  const figureSize = n >= 4 ? 42 : 54;
  shown.forEach((c, i) => {
    const x = M + i * (colW + gap);
    slide.addText(c.label, {
      x, y: y + 0.1, w: colW, h: 0.32,
      fontSize: 14, bold: true, color: INK, fontFace: BODY,
    });
    slide.addText(c.value, {
      x, y: y + 0.42, w: colW, h: showArrows ? 1.2 : 0.95,
      fontSize: figureSize, bold: true, color: INK, fontFace: DISPLAY, margin: 0, valign: 'middle',
    });
    slide.addText(caps[i] ?? '', {
      x, y: y + (showArrows ? 1.75 : 1.45), w: colW, h: 0.55,
      fontSize: 13, color: INK, fontFace: BODY,
    });
    if (showArrows && i < shown.length - 1) {
      slide.addText('→', {
        x: x + colW + 0.05, y: y + 0.75, w: 0.45, h: 0.6,
        fontSize: 28, color: ACCENT, fontFace: DISPLAY, align: 'center',
      });
    }
  });
  y += showArrows ? 2.55 : 2.15;
  // Optional mix / detail table under the giant figures (Callington UNIT MIX).
  if (s.tables?.[0]) {
    const t = s.tables[0];
    const tw = W - 2 * M;
    const head = t.head.map(h => ({
      text: h,
      options: { bold: true, color: WHITE, fill: { color: TABLE_HEAD } },
    }));
    const body = t.body.map((row, ri) => row.map(cell => ({
      text: cell,
      options: { color: INK, fill: { color: ri % 2 === 0 ? CREAM : WASH } },
    })));
    slide.addTable([head, ...body], {
      x: M, y, w: tw,
      colW: t.head.map(() => tw / t.head.length),
      border: [{ type: 'solid', pt: 0.5, color: 'CBCAC6' }],
      fontFace: BODY, fontSize: 13, valign: 'middle',
    });
  }
  addFooter(slide, model, page, total, s.note);
}

/** Callington current-conditions: prose + optional hero still/plan + bottom KPI strip. */
function renderKpiBand(
  pptx: PptxGenJS,
  model: OmDeckModel,
  s: OmSlide,
  page: number,
  total: number,
  media: { still?: string | null; plan?: string | null },
) {
  const slide = creamSlide(pptx);
  let y = addSplitHeadline(slide, s.title, s.titleLine2, 0.28, 36);
  if (s.narrative) {
    slide.addText(s.narrative, {
      x: M, y: y + 0.02, w: W - 2 * M, h: 0.7,
      fontSize: 15, color: INK, fontFace: BODY, valign: 'top',
    });
    y += 0.8;
  }
  const hero = media.still
    || (s.includePlan !== false && media.plan ? svgToDataUrl(media.plan) : null)
    || (media.plan ? svgToDataUrl(media.plan) : null);
  if (hero) {
    try {
      slide.addImage({ data: hero, x: M, y: y, w: W - 2 * M, h: 3.15 });
      y += 3.3;
    } catch { /* ignore */ }
  } else {
    // Reserve a wash plate so the KPI strip still sits at the bottom like Callington.
    slide.addShape('rect', {
      x: M, y: y, w: W - 2 * M, h: 2.6, fill: { color: WASH },
    });
    y += 2.75;
  }
  const callouts = s.callouts ?? [];
  const cw = (W - 2 * M) / Math.max(1, callouts.length);
  callouts.forEach((c, i) => {
    const x = M + i * cw;
    slide.addText(c.value, {
      x, y: Math.min(y, 5.55), w: cw - 0.12, h: 0.55,
      fontSize: 26, bold: true, color: INK, fontFace: DISPLAY, margin: 0,
    });
    slide.addText(c.label, {
      x, y: Math.min(y, 5.55) + 0.5, w: cw - 0.12, h: 0.4,
      fontSize: 12, color: INK, fontFace: BODY,
    });
  });
  addFooter(slide, model, page, total, s.note);
}

/** Location / property hero: large still or plan + short fact rows. */
function renderHeroMedia(
  pptx: PptxGenJS,
  model: OmDeckModel,
  s: OmSlide,
  page: number,
  total: number,
  media: { plan?: string | null; still?: string | null },
) {
  const slide = creamSlide(pptx);
  let y = addSplitHeadline(slide, s.title, s.titleLine2, 0.28, 40);
  if (s.narrative) {
    slide.addText(s.narrative, {
      x: M, y: y + 0.02, w: W - 2 * M, h: 0.7,
      fontSize: 15, color: INK, fontFace: BODY, valign: 'top',
    });
    y += 0.85;
  }
  const wantStill = s.includeStill !== false && !!media.still;
  const wantPlan = s.includePlan === true && !!media.plan;
  const img = wantStill
    ? media.still!
    : wantPlan
      ? svgToDataUrl(media.plan!)
      : (media.still || (media.plan ? svgToDataUrl(media.plan) : null));
  const hasRows = !!s.rows?.length;
  // Callington LOCATION is image-dominant; facts sit in a narrow right column.
  const imgW = hasRows ? 8.55 : W - 2 * M;
  const imgH = hasRows ? 4.55 : 4.85;
  if (img) {
    try {
      slide.addImage({ data: img, x: M, y: y, w: imgW, h: imgH });
    } catch { /* ignore */ }
  } else {
    slide.addShape('rect', {
      x: M, y: y, w: imgW, h: imgH, fill: { color: WASH },
    });
  }
  if (s.rows?.length) {
    const rx = M + 8.85;
    let ry = y + 0.1;
    s.rows.forEach(([k, v], i) => {
      slide.addText(k, {
        x: rx, y: ry, w: 3.5, h: 0.28,
        fontSize: 11, color: TAUPE, fontFace: BODY,
      });
      slide.addText(v, {
        x: rx, y: ry + 0.26, w: 3.5, h: 0.34,
        fontSize: 15, bold: true, color: INK, fontFace: BODY,
      });
      ry += 0.72;
      if (i === s.rows!.length - 1) return;
      slide.addShape('rect', {
        x: rx, y: ry - 0.12, w: 3.5, h: 0.01, fill: { color: RULE },
      });
    });
  }
  addFooter(slide, model, page, total, s.note);
}

/** Floor-plan / elevation plate grid. */
function renderMediaPlates(
  pptx: PptxGenJS,
  model: OmDeckModel,
  s: OmSlide,
  page: number,
  total: number,
) {
  const slide = creamSlide(pptx);
  let y = addSplitHeadline(slide, s.title, s.titleLine2, 0.28, 36);
  if (s.narrative) {
    slide.addText(s.narrative, {
      x: M, y: y + 0.02, w: W - 2 * M, h: 0.55,
      fontSize: 14, color: INK, fontFace: BODY, valign: 'top',
    });
    y += 0.65;
  }
  const plates = (s.plates ?? []).slice(0, 6);
  const cols = plates.length <= 2 ? plates.length || 1 : plates.length <= 4 ? 2 : 3;
  const rows = Math.ceil(plates.length / cols) || 1;
  const gap = 0.28;
  const cellW = (W - 2 * M - gap * (cols - 1)) / cols;
  const cellH = Math.min(4.0, (5.35 - y) / rows - 0.38);
  plates.forEach((p, i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const x = M + col * (cellW + gap);
    const py = y + row * (cellH + 0.35);
    slide.addShape('rect', {
      x, y: py, w: cellW, h: cellH, fill: { color: WASH },
    });
    const data = p.image
      || (p.svg ? svgToDataUrl(p.svg) : null);
    if (data) {
      try {
        slide.addImage({
          data,
          x: x + 0.08, y: py + 0.08, w: cellW - 0.16, h: cellH - 0.16,
        });
      } catch { /* ignore */ }
    }
    slide.addText(p.label, {
      x, y: py + cellH + 0.04, w: cellW, h: 0.28,
      fontSize: 11, color: INK, fontFace: BODY, align: 'center',
    });
  });
  addFooter(slide, model, page, total, s.note);
}

function renderOverviewSlide(
  pptx: PptxGenJS,
  model: OmDeckModel,
  s: OmSlide,
  page: number,
  total: number,
  media: { plan?: string | null },
) {
  const slide = creamSlide(pptx);
  // Callington overview title is single-line 48pt Inter Tight ink
  let y = addSplitHeadline(slide, s.title, undefined, 0.18, 48);
  if (s.narrative) {
    slide.addText(s.narrative, {
      x: M, y: y + 0.02, w: 8.6, h: 1.05,
      fontSize: 15.5, color: INK, fontFace: BODY, valign: 'top',
    });
    y += 1.15;
  }

  // Left: Sources / Uses — accent Inter Tight 17pt labels (exact Callington)
  if (s.tables?.length) {
    slide.addText('SOURCES', {
      x: M, y: y + 0.05, w: 4.35, h: 0.3,
      fontSize: 17, bold: true, color: ACCENT, fontFace: DISPLAY,
    });
    slide.addText('USES', {
      x: M + 4.5, y: y + 0.05, w: 4.35, h: 0.3,
      fontSize: 17, bold: true, color: ACCENT, fontFace: DISPLAY,
    });
    const sources = s.tables.find(t => /source/i.test(t.head[0])) ?? s.tables[0];
    const uses = s.tables.find(t => /use/i.test(t.head[0])) ?? s.tables[1] ?? s.tables[0];
    kvTable(slide, sources.head, sources.body, M, y + 0.4, 4.35);
    kvTable(slide, uses.head, uses.body, M + 4.5, y + 0.4, 4.35);
  }

  // Business plan — accent label + numbered steps
  if (s.steps?.length) {
    const sy = 5.15;
    slide.addText('BUSINESS PLAN', {
      x: M, y: sy, w: 8.8, h: 0.3,
      fontSize: 17, bold: true, color: ACCENT, fontFace: DISPLAY,
    });
    const stepW = 2.15;
    s.steps.forEach((step, i) => {
      const x = M + i * (stepW + 0.12);
      slide.addText(`${step.n}   ${step.title}`, {
        x, y: sy + 0.35, w: stepW, h: 0.28,
        fontSize: 14.5, bold: true, color: INK, fontFace: BODY,
      });
      slide.addText(step.when, {
        x, y: sy + 0.65, w: stepW, h: 0.24,
        fontSize: 12.5, color: INK, fontFace: BODY,
      });
      slide.addText(step.detail, {
        x, y: sy + 0.92, w: stepW, h: 0.55,
        fontSize: 12.5, color: INK, fontFace: BODY,
      });
    });
  }

  // Right rail — exact Callington: full-height #524927 panel, white Inter Tight heads
  const railX = 9.45;
  slide.addShape('rect', {
    x: 9.33, y: 0.11, w: 3.89, h: 7.28, fill: { color: RAIL_BG },
  });
  let ry = 0.36;
  (s.rails ?? []).forEach(rail => {
    slide.addText(rail.title.toUpperCase(), {
      x: railX, y: ry, w: 3.5, h: 0.34,
      fontSize: 19, bold: true, color: WHITE, fontFace: DISPLAY,
    });
    ry += 0.4;
    rail.rows.forEach(([k, v]) => {
      slide.addText(k, {
        x: railX, y: ry, w: 1.7, h: 0.28,
        fontSize: 13, color: 'D9D4C7', fontFace: BODY,
      });
      slide.addText(v, {
        x: railX + 1.55, y: ry, w: 1.95, h: 0.28,
        fontSize: 13, color: WHITE, fontFace: BODY, align: 'right',
        bold: /IRR|multiple/i.test(k),
      });
      ry += 0.3;
    });
    ry += 0.28;
  });

  if (media.plan) {
    try {
      slide.addImage({ data: svgToDataUrl(media.plan), x: railX, y: Math.min(ry, 5.5), w: 3.4, h: 1.35 });
    } catch { /* ignore */ }
  }

  addFooter(slide, model, page, total, s.note);
}

function renderReturnsSlide(
  pptx: PptxGenJS,
  model: OmDeckModel,
  s: OmSlide,
  page: number,
  total: number,
) {
  const slide = creamSlide(pptx);
  // Callington: "PROJECTED RETURNS" accent + "& EXIT" ink at 36pt
  let y = addSplitHeadline(slide, s.title, s.titleLine2 ?? '& exit', 0.32, 36);
  if (s.subtitle) {
    slide.addText(s.subtitle, {
      x: M, y: y, w: W - 2 * M, h: 0.35,
      fontSize: 13, color: INK, fontFace: BODY,
    });
    y += 0.4;
  }

  // Giant KPI row — 33pt Inter Tight (exact Callington returns band)
  const callouts = s.callouts ?? [];
  const gap = 0.2;
  const cw = (W - 2 * M - gap * (callouts.length - 1)) / Math.max(1, callouts.length);
  // Dark band behind first two + LP pair like Callington alternating ink panels
  callouts.forEach((c, i) => {
    const x = M + i * (cw + gap);
    const onInk = i === 0 || i === 1 || i === 4 || i === 5;
    if (onInk) {
      slide.addShape('rect', {
        x, y: y + 0.05, w: cw, h: 1.15, fill: { color: INK },
      });
    }
    slide.addText(c.value, {
      x: x + 0.1, y: y + 0.2, w: cw - 0.2, h: 0.55,
      fontSize: 33, bold: true, color: onInk ? WHITE : INK, fontFace: DISPLAY, align: 'left', margin: 0,
    });
    slide.addText(c.label, {
      x: x + 0.1, y: y + 0.8, w: cw - 0.2, h: 0.3,
      fontSize: 12, color: onInk ? 'D9D4C7' : TAUPE, fontFace: BODY,
    });
  });
  y += 1.45;

  if (s.tables?.[0]) {
    slide.addText('EXIT CAP RATE SENSITIVITY', {
      x: M, y, w: 8, h: 0.3,
      fontSize: 14, bold: true, color: ACCENT, fontFace: DISPLAY,
    });
    const t = s.tables[0];
    const head = t.head.map(h => ({
      text: h,
      options: { bold: true, color: WHITE, fill: { color: TABLE_HEAD } },
    }));
    const body = t.body.map((row, ri) => row.map(cell => ({
      text: cell,
      options: { color: INK, fill: { color: ri % 2 === 0 ? CREAM : WASH } },
    })));
    slide.addTable([head, ...body], {
      x: M, y: y + 0.35, w: 9.5,
      colW: t.head.map(() => 9.5 / t.head.length),
      border: [{ type: 'solid', pt: 0.5, color: 'CBCAC6' }],
      fontFace: BODY, fontSize: 13, valign: 'middle',
    });
  }

  addFooter(slide, model, page, total, s.note);
}

function renderRisksSlide(
  pptx: PptxGenJS,
  model: OmDeckModel,
  s: OmSlide,
  page: number,
  total: number,
) {
  const slide = creamSlide(pptx);
  // Callington risks: single large ~58pt Inter Tight ink title
  let y = addSplitHeadline(slide, s.title, s.titleLine2, 0.4, 40);
  if (s.narrative) {
    slide.addText(s.narrative, {
      x: M, y: y + 0.05, w: W - 2 * M, h: 0.35,
      fontSize: 15, bold: true, color: INK, fontFace: BODY,
    });
    y += 0.5;
  }

  const head = ['Risk', 'Underwriting assumption', 'Mitigation / outstanding diligence'].map(h => ({
    text: h,
    options: { bold: true, color: WHITE, fill: { color: TABLE_HEAD } },
  }));
  const body = (s.riskTable ?? []).map((row, ri) => row.map(cell => ({
    text: cell,
    options: { color: INK, fill: { color: ri % 2 === 0 ? CREAM : WASH }, valign: 'top' as const },
  })));
  slide.addTable([head, ...body], {
    x: M, y: y + 0.1, w: W - 2 * M,
    colW: [3.6, 4.2, 4.67],
    border: [{ type: 'solid', pt: 0.5, color: 'CBCAC6' }],
    fontFace: BODY, fontSize: 13, valign: 'top',
  });

  addFooter(slide, model, page, total, s.note);
}

function renderSourcesUsesSlide(
  pptx: PptxGenJS,
  model: OmDeckModel,
  s: OmSlide,
  page: number,
  total: number,
) {
  const slide = creamSlide(pptx);
  // Callington S&U: 42pt ACCENT / INK split
  let y = addSplitHeadline(slide, s.title, s.titleLine2 ?? '& uses', 0.35, 42);
  if (s.narrative) y = addNarrative(slide, s.narrative, y + 0.05);

  if (s.tables?.length) {
    const widthEach = (W - 2 * M - 0.35) / Math.min(2, s.tables.length);
    s.tables.forEach((t, idx) => {
      const x = M + idx * (widthEach + 0.35);
      kvTable(slide, t.head, t.body, x, y + 0.1, widthEach);
    });
  }

  addFooter(slide, model, page, total, s.note);
}

function renderGenericContent(
  pptx: PptxGenJS,
  model: OmDeckModel,
  s: OmSlide,
  page: number,
  total: number,
  media: { plan?: string | null; still?: string | null },
) {
  const slide = creamSlide(pptx);
  let y = addSplitHeadline(slide, s.title, s.titleLine2, 0.28);
  if (s.subtitle) {
    slide.addText(s.subtitle, {
      x: M, y, w: W - 2 * M, h: 0.3,
      fontSize: 13, color: TAUPE, fontFace: BODY, italic: true,
    });
    y += 0.35;
  }
  if (s.narrative) y = addNarrative(slide, s.narrative, y);

  if (s.callouts?.length) {
    const cols = Math.min(3, s.callouts.length);
    const gap = 0.2;
    const cw = (W - 2 * M - gap * (cols - 1)) / cols;
    s.callouts.forEach((c, i) => {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const x = M + col * (cw + gap);
      const cy = y + row * 1.05;
      slide.addShape('rect', { x, y: cy, w: cw, h: 0.9, fill: { color: WHITE } });
      slide.addShape('rect', { x, y: cy, w: 0.07, h: 0.9, fill: { color: ACCENT } });
      slide.addText(c.label.toUpperCase(), {
        x: x + 0.2, y: cy + 0.12, w: cw - 0.35, h: 0.22,
        fontSize: 10, color: TAUPE, fontFace: BODY, bold: true,
      });
      slide.addText(c.value, {
        x: x + 0.2, y: cy + 0.38, w: cw - 0.35, h: 0.4,
        fontSize: 22, bold: true, color: INK, fontFace: DISPLAY,
      });
    });
    y += Math.ceil(s.callouts.length / cols) * 1.05 + 0.15;
  }

  if (s.tables?.length) {
    const widthEach = s.tables.length > 1 ? (W - 2 * M - 0.3) / s.tables.length : W - 2 * M;
    s.tables.forEach((t, idx) => {
      const x = M + idx * (widthEach + 0.3);
      const head = t.head.map(h => ({
        text: h,
        options: { bold: true, color: WHITE, fill: { color: TABLE_HEAD } },
      }));
      const body = t.body.map((row, ri) => row.map(cell => ({
        text: cell,
        options: { color: INK, fill: { color: ri % 2 === 0 ? CREAM : WASH } },
      })));
      slide.addTable([head, ...body], {
        x, y, w: widthEach,
        colW: t.head.map(() => widthEach / t.head.length),
        border: [{ type: 'solid', pt: 0.5, color: 'CBCAC6' }],
        fontFace: BODY, fontSize: 13, valign: 'middle',
      });
    });
    y += 2.4;
  } else if (s.rows?.length) {
    slide.addTable(
      s.rows.map(([k, v], i) => [
        { text: k, options: { bold: true, color: INK, fill: { color: i % 2 === 0 ? WASH : WHITE } } },
        { text: v, options: { color: INK, align: 'right' as const, fill: { color: i % 2 === 0 ? WASH : WHITE } } },
      ]),
      {
        x: M, y, w: 8.5, colW: [4.2, 4.3],
        border: [{ type: 'solid', pt: 0.4, color: RULE }],
        fontFace: BODY, fontSize: 13, valign: 'middle',
      },
    );
    y += Math.min(3.2, 0.32 * s.rows.length + 0.4);
  }

  if (s.bullets?.length) {
    slide.addText(
      s.bullets.map(b => ({ text: b, options: { bullet: { code: '25AA' }, breakLine: true } })),
      {
        x: M, y, w: W - 2 * M, h: 1.8,
        fontSize: 14, color: INK, fontFace: BODY, valign: 'top', paraSpacing: 6,
      },
    );
  }

  if (s.includePlan && media.plan) {
    try {
      slide.addImage({ data: svgToDataUrl(media.plan), x: 9.6, y: 4.6, w: 3.2, h: 1.6 });
    } catch { /* ignore */ }
  } else if (s.includeStill && media.still) {
    try {
      slide.addImage({ data: media.still, x: 9.6, y: 4.6, w: 3.2, h: 1.6 });
    } catch { /* ignore */ }
  }

  addFooter(slide, model, page, total, s.note);
}

function renderDisclaimer(
  pptx: PptxGenJS,
  model: OmDeckModel,
  s: OmSlide,
  page: number,
  total: number,
) {
  const slide = creamSlide(pptx);
  addSplitHeadline(slide, s.title, s.titleLine2, 0.5);
  slide.addText(
    (s.bullets ?? []).map(b => ({ text: b, options: { bullet: { code: '25AA' }, breakLine: true } })),
    {
      x: M, y: 2.0, w: W - 2 * M, h: 4.2,
      fontSize: 15, color: INK, fontFace: BODY, valign: 'top', paraSpacing: 10,
    },
  );
  addFooter(slide, model, page, total);
}

/** Build a pptxgen presentation from a deck model. */
export function createOmPresentation(
  model: OmDeckModel,
  media: { planSvg?: string | null; stillDataUrl?: string | null } = {},
): PptxGenJS {
  const pptx = new PptxGenJS();
  pptx.defineLayout({ name: 'OM_CALLINGTON', width: W, height: H });
  pptx.layout = 'OM_CALLINGTON';
  pptx.author = 'Parcel Proforma';
  pptx.title = `${model.fileStem}`;
  pptx.subject = `${model.audienceLabel} (preliminary)`;
  // Callington theme typefaces
  try {
    (pptx as unknown as { theme?: { headFontFace?: string; bodyFontFace?: string } }).theme = {
      headFontFace: DISPLAY,
      bodyFontFace: BODY,
    };
  } catch { /* older pptxgenjs */ }

  const total = model.slides.length;
  const mediaPack = { plan: media.planSvg ?? null, still: media.stillDataUrl ?? null };

  model.slides.forEach((s, i) => {
    const page = i + 1;
    if (s.prims) renderPrimSlide(pptx, s);
    else if (s.kind === 'title') renderTitleSlide(pptx, model, s, page, total, mediaPack);
    else if (s.kind === 'overview' && (s.rails?.length || s.steps?.length)) {
      renderOverviewSlide(pptx, model, s, page, total, mediaPack);
    } else if (s.kind === 'pricing_band') renderPricingBand(pptx, model, s, page, total);
    else if (s.kind === 'kpi_band') renderKpiBand(pptx, model, s, page, total, mediaPack);
    else if (s.kind === 'hero_media') renderHeroMedia(pptx, model, s, page, total, mediaPack);
    else if (s.kind === 'floor_plans' || s.kind === 'elevations') {
      renderMediaPlates(pptx, model, s, page, total);
    }
    else if (s.kind === 'returns') renderReturnsSlide(pptx, model, s, page, total);
    else if (s.kind === 'risks' && s.riskTable?.length) renderRisksSlide(pptx, model, s, page, total);
    else if (s.kind === 'sources_uses') renderSourcesUsesSlide(pptx, model, s, page, total);
    else if (s.kind === 'section_break') renderSectionBreak(pptx, model, s, page, total, mediaPack);
    else if (s.kind === 'investment_terms') renderInvestmentTerms(pptx, model, s, page, total);
    else if (s.kind === 'module_gap') renderModuleGap(pptx, model, s, page, total);
    else if (s.kind === 'disclaimer') renderDisclaimer(pptx, model, s, page, total);
    else renderGenericContent(pptx, model, s, page, total, mediaPack);
  });

  // Gaps stay on the model for the Documents UI — do not append an engineering
  // "outstanding items" page to the institutional PPTX (Callington has none).

  return pptx;
}

export async function buildOmDeckPptx(input: OmDeckInput): Promise<{ model: OmDeckModel; pptx: PptxGenJS }> {
  const { resolveElevationDataUrls } = await import('./omMedia');
  const elevations = input.elevations?.length
    ? await resolveElevationDataUrls(input.elevations)
    : input.elevations ?? null;
  const resolved: OmDeckInput = { ...input, elevations };
  const model = buildOmDeckModel(resolved);
  const pptx = createOmPresentation(await embedPortableOmMedia(model), {
    planSvg: resolved.planSvg,
    stillDataUrl: resolved.stillDataUrl,
  });
  return { model, pptx };
}

export async function downloadOmDeck(input: OmDeckInput, assertCurrent?: () => void): Promise<OmDeckModel> {
  const { model, pptx } = await buildOmDeckPptx(input);
  if (assertCurrent) {
    const blob = await pptx.write({ outputType: 'blob' }) as Blob;
    assertCurrent();
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${model.fileStem}.pptx`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  } else {
    await pptx.writeFile({ fileName: `${model.fileStem}.pptx` });
  }
  return model;
}

/** ArrayBuffer for tests / non-DOM environments. */
export async function omDeckArrayBuffer(input: OmDeckInput): Promise<{ model: OmDeckModel; buffer: ArrayBuffer }> {
  const { model, pptx } = await buildOmDeckPptx(input);
  const buffer = await pptx.write({ outputType: 'arraybuffer' }) as ArrayBuffer;
  return { model, buffer };
}
