/**
 * Write an audience OM / investment deck as PPTX from a deck model.
 * Visual language follows the Callington & Carlyle LP reference: warm cream
 * field, olive ink, gold accent rules, split headlines, large callout figures.
 * Client-side via pptxgenjs; figures stay preliminary / model-sourced.
 */
import PptxGenJS from 'pptxgenjs';
import { buildOmDeckModel, type OmDeckInput, type OmDeckModel, type OmSlide } from './deckModel';

/** Callington-inspired palette (from reference theme). */
const INK = '524927';
const CREAM = 'FFFDF8';
const GOLD = 'C9A96A';
const TAUPE = '7D765B';
const WASH = 'EEEBE3';
const RULE = 'D9D4C7';
const WHITE = 'FFFFFF';

const DISPLAY = 'Georgia';
const BODY = 'Calibri';

function svgToDataUrl(svg: string): string {
  if (svg.startsWith('data:')) return svg;
  const encoded = typeof btoa === 'function'
    ? btoa(unescape(encodeURIComponent(svg)))
    : Buffer.from(svg, 'utf8').toString('base64');
  return `data:image/svg+xml;base64,${encoded}`;
}

/** Split a title on the first " & " / " — " / " - " for Callington-style stacked headlines. */
function splitHeadline(title: string): { top: string; bottom?: string } {
  for (const sep of [' & ', ' — ', ' – ', ' - ', ': ']) {
    const i = title.indexOf(sep);
    if (i > 0 && i < title.length - sep.length) {
      return { top: title.slice(0, i).trim(), bottom: title.slice(i + sep.length).trim() };
    }
  }
  const words = title.trim().split(/\s+/);
  if (words.length >= 4) {
    const mid = Math.ceil(words.length / 2);
    return { top: words.slice(0, mid).join(' '), bottom: words.slice(mid).join(' ') };
  }
  return { top: title };
}

function addFooter(slide: PptxGenJS.Slide, model: OmDeckModel, page: number, total: number) {
  slide.addShape('rect', {
    x: 0.4, y: 5.28, w: 0.55, h: 0.04, fill: { color: GOLD },
  });
  slide.addText(
    `${model.audienceLabel}  ·  Parcel Proforma model output  ·  preliminary  ·  ${page} / ${total}`,
    { x: 1.05, y: 5.18, w: 8.5, h: 0.28, fontSize: 9, color: TAUPE, fontFace: BODY },
  );
}

function addPageChrome(slide: PptxGenJS.Slide) {
  slide.addShape('rect', {
    x: 0, y: 0, w: 10, h: 5.625, fill: { color: CREAM },
  });
  // Left gold spine
  slide.addShape('rect', {
    x: 0, y: 0, w: 0.08, h: 5.625, fill: { color: GOLD },
  });
}

function addSplitTitle(slide: PptxGenJS.Slide, title: string, subtitle?: string) {
  const { top, bottom } = splitHeadline(title);
  slide.addText(top.toUpperCase(), {
    x: 0.45, y: 0.28, w: 9.1, h: 0.42,
    fontSize: 26, bold: true, color: INK, fontFace: DISPLAY, margin: 0,
  });
  let y = 0.68;
  if (bottom) {
    slide.addText(bottom.toUpperCase(), {
      x: 0.45, y: 0.68, w: 9.1, h: 0.38,
      fontSize: 22, color: GOLD, fontFace: DISPLAY, margin: 0,
    });
    y = 1.08;
  }
  slide.addShape('rect', {
    x: 0.45, y: y, w: 1.4, h: 0.035, fill: { color: GOLD },
  });
  if (subtitle) {
    slide.addText(subtitle, {
      x: 0.45, y: y + 0.1, w: 9.1, h: 0.28,
      fontSize: 12, color: TAUPE, fontFace: BODY, italic: true,
    });
    return y + 0.45;
  }
  return y + 0.22;
}

function addCallouts(slide: PptxGenJS.Slide, callouts: NonNullable<OmSlide['callouts']>, y0: number) {
  const cols = Math.min(3, callouts.length);
  const gap = 0.18;
  const w = (9.1 - gap * (cols - 1)) / cols;
  callouts.forEach((c, i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const x = 0.45 + col * (w + gap);
    const y = y0 + row * 0.92;
    slide.addShape('rect', {
      x, y, w, h: 0.82, fill: { color: WHITE },
      shadow: { type: 'outer', color: '000000', blur: 4, opacity: 0.06, offset: 1 },
    });
    slide.addShape('rect', {
      x, y, w: 0.06, h: 0.82, fill: { color: GOLD },
    });
    slide.addText(c.label.toUpperCase(), {
      x: x + 0.18, y: y + 0.1, w: w - 0.3, h: 0.22,
      fontSize: 9, color: TAUPE, fontFace: BODY, bold: true, charSpacing: 1,
    });
    slide.addText(c.value, {
      x: x + 0.18, y: y + 0.34, w: w - 0.3, h: 0.38,
      fontSize: 20, bold: true, color: INK, fontFace: DISPLAY,
    });
  });
  return y0 + Math.ceil(callouts.length / cols) * 0.92 + 0.12;
}

function addBullets(slide: PptxGenJS.Slide, bullets: string[], y: number, maxH = 2.2) {
  slide.addText(
    bullets.map(b => ({
      text: b,
      options: { bullet: { code: '25AA' }, breakLine: true, color: INK },
    })),
    {
      x: 0.5, y, w: 9.0, h: maxH,
      fontSize: 13, color: INK, fontFace: BODY, valign: 'top', paraSpacing: 6,
    },
  );
}

function addRows(slide: PptxGenJS.Slide, rows: Array<[string, string]>, y: number) {
  slide.addTable(
    rows.map(([k, v], i) => [
      {
        text: k,
        options: {
          bold: true,
          color: INK,
          fill: { color: i % 2 === 0 ? WASH : WHITE },
        },
      },
      {
        text: v,
        options: {
          color: INK,
          fill: { color: i % 2 === 0 ? WASH : WHITE },
          align: 'right',
        },
      },
    ]),
    {
      x: 0.45, y, w: 9.1, colW: [4.6, 4.5],
      border: [
        { type: 'solid', pt: 0, color: CREAM },
        { type: 'solid', pt: 0.5, color: RULE },
        { type: 'solid', pt: 0, color: CREAM },
        { type: 'solid', pt: 0.5, color: RULE },
      ],
      fontFace: BODY, fontSize: 12,
      valign: 'middle',
    },
  );
}

function addTables(slide: PptxGenJS.Slide, tables: NonNullable<OmSlide['tables']>, yStart: number) {
  let y = yStart;
  const widthEach = tables.length > 1 ? 4.45 : 9.1;
  tables.forEach((t, idx) => {
    const x = tables.length > 1 ? 0.45 + idx * 4.65 : 0.45;
    const head = t.head.map(h => ({
      text: h.toUpperCase(),
      options: { bold: true, color: WHITE, fill: { color: INK }, align: 'left' as const },
    }));
    const body = t.body.map((row, ri) => row.map(cell => ({
      text: cell,
      options: {
        color: INK,
        fill: { color: ri % 2 === 0 ? WHITE : WASH },
      },
    })));
    slide.addTable([head, ...body], {
      x, y, w: widthEach,
      colW: t.head.map(() => widthEach / t.head.length),
      border: [{ type: 'solid', pt: 0.4, color: RULE }],
      fontFace: BODY, fontSize: 10,
      valign: 'middle',
    });
  });
  return y + Math.min(2.6, 0.32 * Math.max(...tables.map(t => t.body.length + 1), 4) + 0.4);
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
  addPageChrome(slide);
  let y = addSplitTitle(slide, slideModel.title, slideModel.subtitle);

  if (slideModel.callouts?.length) {
    y = addCallouts(slide, slideModel.callouts, y);
  }

  if (slideModel.tables?.length) {
    y = Math.max(y, addTables(slide, slideModel.tables, y));
  } else if (slideModel.rows?.length) {
    addRows(slide, slideModel.rows, y);
    y += Math.min(2.15, 0.28 * slideModel.rows.length + 0.35);
  }

  if (slideModel.bullets?.length) {
    addBullets(slide, slideModel.bullets, y, slideModel.note ? 1.6 : 2.0);
    y += 1.7;
  }

  const mediaX = 6.85;
  const mediaY = 3.45;
  if (slideModel.includePlan && media.plan) {
    try {
      slide.addShape('rect', {
        x: mediaX - 0.06, y: mediaY - 0.06, w: 2.85, h: 1.5,
        fill: { color: WASH },
      });
      slide.addImage({ data: svgToDataUrl(media.plan), x: mediaX, y: mediaY, w: 2.72, h: 1.38 });
    } catch { /* ignore bad svg */ }
  } else if (slideModel.includeStill && media.still) {
    try {
      slide.addShape('rect', {
        x: mediaX - 0.06, y: mediaY - 0.06, w: 2.85, h: 1.5,
        fill: { color: WASH },
      });
      slide.addImage({ data: media.still, x: mediaX, y: mediaY, w: 2.72, h: 1.38 });
    } catch { /* ignore bad still */ }
  }

  if (slideModel.note) {
    slide.addText(slideModel.note, {
      x: 0.45, y: 4.85, w: 9.1, h: 0.28,
      fontSize: 10, color: TAUPE, italic: true, fontFace: BODY,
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
  // Full-bleed ink field (Callington dark open)
  slide.addShape('rect', {
    x: 0, y: 0, w: 10, h: 5.625, fill: { color: INK },
  });
  // Gold vertical accent
  slide.addShape('rect', {
    x: 0.45, y: 0.9, w: 0.07, h: 3.4, fill: { color: GOLD },
  });

  slide.addText(model.audienceLabel.toUpperCase(), {
    x: 0.75, y: 0.95, w: 8.5, h: 0.3,
    fontSize: 11, color: GOLD, fontFace: BODY, bold: true, charSpacing: 3,
  });

  const { top, bottom } = splitHeadline(slideModel.title);
  slide.addText(top, {
    x: 0.75, y: 1.4, w: 6.2, h: 0.7,
    fontSize: 34, bold: true, color: CREAM, fontFace: DISPLAY, margin: 0,
  });
  if (bottom) {
    slide.addText(bottom, {
      x: 0.75, y: 2.05, w: 6.2, h: 0.55,
      fontSize: 28, color: GOLD, fontFace: DISPLAY, margin: 0,
    });
  }

  if (slideModel.subtitle) {
    slide.addText(slideModel.subtitle, {
      x: 0.75, y: 2.75, w: 6.2, h: 0.4,
      fontSize: 13, color: 'D9D4C7', fontFace: BODY,
    });
  }

  if (slideModel.bullets?.length) {
    slide.addText(
      slideModel.bullets.map(b => ({ text: b, options: { breakLine: true } })),
      {
        x: 0.75, y: 3.3, w: 5.8, h: 1.2,
        fontSize: 13, color: 'EDE9DE', fontFace: BODY, paraSpacing: 4,
      },
    );
  }

  if (media.still) {
    try {
      slide.addShape('rect', {
        x: 7.05, y: 2.85, w: 2.5, h: 1.55, fill: { color: '3A3420' },
      });
      slide.addImage({ data: media.still, x: 7.1, y: 2.9, w: 2.4, h: 1.45 });
    } catch { /* ignore */ }
  }

  slide.addText(
    `Parcel Proforma  ·  preliminary model output  ·  ${page} / ${total}`,
    { x: 0.75, y: 5.15, w: 8.5, h: 0.25, fontSize: 9, color: TAUPE, fontFace: BODY },
  );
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
    addPageChrome(slide);
    addSplitTitle(slide, 'Package gaps', 'Honest about what this revision could not attach');
    addBullets(slide, model.gaps, 1.35);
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
