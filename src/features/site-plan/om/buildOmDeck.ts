/**
 * Write an audience OM / investment deck as PPTX from a deck model.
 * Client-side via pptxgenjs; figures stay preliminary / model-sourced.
 */
import PptxGenJS from 'pptxgenjs';
import { buildOmDeckModel, type OmDeckInput, type OmDeckModel, type OmSlide } from './deckModel';

const NAVY = '1B2A4A';
const SLATE = '334155';
const MUTED = '64748B';
const RULE = 'CBD5E1';
const BAND = 'F1F5F9';

function svgToDataUrl(svg: string): string {
  if (svg.startsWith('data:')) return svg;
  const encoded = typeof btoa === 'function'
    ? btoa(unescape(encodeURIComponent(svg)))
    : Buffer.from(svg, 'utf8').toString('base64');
  return `data:image/svg+xml;base64,${encoded}`;
}

function addFooter(slide: PptxGenJS.Slide, model: OmDeckModel, page: number, total: number) {
  slide.addText(
    `${model.audienceLabel} · Parcel Proforma model output · preliminary · ${page}/${total}`,
    { x: 0.4, y: 5.15, w: 9.2, h: 0.25, fontSize: 9, color: MUTED, fontFace: 'Calibri' },
  );
}

function addTitleBar(slide: PptxGenJS.Slide, title: string, subtitle?: string) {
  slide.addShape('rect', {
    x: 0, y: 0, w: 10, h: 0.85, fill: { color: NAVY },
  });
  slide.addText(title, {
    x: 0.4, y: 0.18, w: 9.2, h: 0.35,
    fontSize: 20, bold: true, color: 'FFFFFF', fontFace: 'Calibri',
  });
  if (subtitle) {
    slide.addText(subtitle, {
      x: 0.4, y: 0.5, w: 9.2, h: 0.25,
      fontSize: 11, color: 'CBD5E1', fontFace: 'Calibri',
    });
  }
}

function addCallouts(slide: PptxGenJS.Slide, callouts: NonNullable<OmSlide['callouts']>, y0: number) {
  const cols = Math.min(3, callouts.length);
  const gap = 0.2;
  const w = (9.2 - gap * (cols - 1)) / cols;
  callouts.forEach((c, i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const x = 0.4 + col * (w + gap);
    const y = y0 + row * 0.85;
    slide.addShape('roundRect', {
      x, y, w, h: 0.72, fill: { color: BAND }, rectRadius: 0.06,
    });
    slide.addText(c.label, {
      x: x + 0.12, y: y + 0.08, w: w - 0.24, h: 0.22,
      fontSize: 10, color: MUTED, fontFace: 'Calibri',
    });
    slide.addText(c.value, {
      x: x + 0.12, y: y + 0.3, w: w - 0.24, h: 0.32,
      fontSize: 16, bold: true, color: NAVY, fontFace: 'Calibri',
    });
  });
  return y0 + Math.ceil(callouts.length / cols) * 0.85 + 0.1;
}

function addBullets(slide: PptxGenJS.Slide, bullets: string[], y: number, maxH = 2.4) {
  slide.addText(
    bullets.map(b => ({ text: b, options: { bullet: true, breakLine: true } })),
    { x: 0.45, y, w: 9.1, h: maxH, fontSize: 13, color: SLATE, fontFace: 'Calibri', valign: 'top' },
  );
}

function addRows(slide: PptxGenJS.Slide, rows: Array<[string, string]>, y: number) {
  slide.addTable(
    rows.map(([k, v]) => [
      { text: k, options: { bold: true, color: SLATE } },
      { text: v, options: { color: NAVY } },
    ]),
    {
      x: 0.4, y, w: 9.2, colW: [4.2, 5],
      border: [{ type: 'solid', pt: 0.5, color: RULE }],
      fontFace: 'Calibri', fontSize: 12,
      fill: { color: 'FFFFFF' },
    },
  );
}

function addTables(slide: PptxGenJS.Slide, tables: NonNullable<OmSlide['tables']>, yStart: number) {
  let y = yStart;
  const widthEach = tables.length > 1 ? 4.5 : 9.2;
  tables.forEach((t, idx) => {
    const x = tables.length > 1 ? 0.4 + idx * 4.7 : 0.4;
    const head = t.head.map(h => ({ text: h, options: { bold: true, color: 'FFFFFF' } }));
    const body = t.body.map(row => row.map(cell => ({ text: cell, options: { color: SLATE } })));
    slide.addTable([head, ...body], {
      x, y, w: widthEach,
      colW: t.head.map(() => widthEach / t.head.length),
      border: [{ type: 'solid', pt: 0.5, color: RULE }],
      fontFace: 'Calibri', fontSize: 10,
      fill: { color: 'FFFFFF' },
      align: 'left',
      // header fill via first row color isn't a first-class API for all versions; shape band behind
    });
  });
  return y + 2.4;
}

function renderContentSlide(
  pptx: PptxGenJS,
  model: OmDeckModel,
  slideModel: OmSlide,
  page: number,
  total: number,
  media: { plan?: string | null; still?: string | null },
) {
  const slide = pptx.addSlide();
  addTitleBar(slide, slideModel.title, slideModel.subtitle);
  let y = 1.05;

  if (slideModel.callouts?.length) {
    y = addCallouts(slide, slideModel.callouts, y);
  }

  if (slideModel.tables?.length) {
    y = Math.max(y, addTables(slide, slideModel.tables, y));
  } else if (slideModel.rows?.length) {
    addRows(slide, slideModel.rows, y);
    y += Math.min(2.2, 0.28 * slideModel.rows.length + 0.4);
  }

  if (slideModel.bullets?.length) {
    addBullets(slide, slideModel.bullets, y, slideModel.note ? 1.8 : 2.2);
    y += 1.9;
  }

  if (slideModel.includePlan && media.plan) {
    try {
      slide.addImage({ data: svgToDataUrl(media.plan), x: 6.6, y: 3.35, w: 2.9, h: 1.55 });
    } catch { /* ignore bad svg */ }
  }
  if (slideModel.includeStill && media.still) {
    try {
      slide.addImage({ data: media.still, x: 6.6, y: 3.35, w: 2.9, h: 1.55 });
    } catch { /* ignore bad still */ }
  }

  if (slideModel.note) {
    slide.addText(slideModel.note, {
      x: 0.4, y: 4.75, w: 9.2, h: 0.35,
      fontSize: 10, color: MUTED, italic: true, fontFace: 'Calibri',
    });
  }

  addFooter(slide, model, page, total);
}

function renderTitleSlide(
  pptx: PptxGenJS,
  model: OmDeckModel,
  slideModel: OmSlide,
  page: number,
  total: number,
  media: { still?: string | null },
) {
  const slide = pptx.addSlide();
  slide.addShape('rect', {
    x: 0, y: 0, w: 10, h: 5.625, fill: { color: NAVY },
  });
  slide.addText(model.audienceLabel, {
    x: 0.5, y: 1.1, w: 9, h: 0.35,
    fontSize: 14, color: '94A3B8', fontFace: 'Calibri',
  });
  slide.addText(slideModel.title, {
    x: 0.5, y: 1.55, w: 9, h: 0.8,
    fontSize: 32, bold: true, color: 'FFFFFF', fontFace: 'Calibri',
  });
  if (slideModel.subtitle) {
    slide.addText(slideModel.subtitle, {
      x: 0.5, y: 2.4, w: 9, h: 0.4,
      fontSize: 14, color: 'CBD5E1', fontFace: 'Calibri',
    });
  }
  if (slideModel.bullets?.length) {
    slide.addText(
      slideModel.bullets.map(b => ({ text: b, options: { breakLine: true } })),
      { x: 0.5, y: 3.1, w: 6.2, h: 1.2, fontSize: 13, color: 'E2E8F0', fontFace: 'Calibri' },
    );
  }
  if (media.still) {
    try {
      slide.addImage({ data: media.still, x: 7.0, y: 3.2, w: 2.5, h: 1.5 });
    } catch { /* ignore */ }
  }
  addFooter(slide, model, page, total);
}

/** Build a pptxgen presentation from a deck model. */
export function createOmPresentation(
  model: OmDeckModel,
  media: { planSvg?: string | null; stillDataUrl?: string | null } = {},
): PptxGenJS {
  const pptx = new PptxGenJS();
  pptx.defineLayout({ name: 'OM_WIDE', width: 10, height: 5.625 });
  pptx.layout = 'OM_WIDE';
  pptx.author = 'Parcel Proforma';
  pptx.title = `${model.fileStem}`;
  pptx.subject = `${model.audienceLabel} (model output · preliminary)`;

  const total = model.slides.length;
  const mediaPack = { plan: media.planSvg ?? null, still: media.stillDataUrl ?? null };

  model.slides.forEach((s, i) => {
    const page = i + 1;
    if (s.kind === 'title') renderTitleSlide(pptx, model, s, page, total, mediaPack);
    else renderContentSlide(pptx, model, s, page, total, mediaPack);
  });

  if (model.gaps.length) {
    const slide = pptx.addSlide();
    addTitleBar(slide, 'Package gaps', 'Honest about what this revision could not attach');
    addBullets(slide, model.gaps, 1.1);
    addFooter(slide, model, total + 1, total + 1);
  }

  return pptx;
}

export async function buildOmDeckPptx(input: OmDeckInput): Promise<{ model: OmDeckModel; pptx: PptxGenJS }> {
  const model = buildOmDeckModel(input);
  const pptx = createOmPresentation(model, {
    planSvg: input.planSvg,
    stillDataUrl: input.stillDataUrl,
  });
  return { model, pptx };
}

export async function downloadOmDeck(input: OmDeckInput): Promise<OmDeckModel> {
  const { model, pptx } = await buildOmDeckPptx(input);
  await pptx.writeFile({ fileName: `${model.fileStem}.pptx` });
  return model;
}

/** ArrayBuffer for tests / non-DOM environments. */
export async function omDeckArrayBuffer(input: OmDeckInput): Promise<{ model: OmDeckModel; buffer: ArrayBuffer }> {
  const { model, pptx } = await buildOmDeckPptx(input);
  const buffer = await pptx.write({ outputType: 'arraybuffer' }) as ArrayBuffer;
  return { model, buffer };
}
