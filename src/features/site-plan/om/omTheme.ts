/**
 * Callington & Carlyle LP Investment Deck theme — shared by PPTX builder and HTML preview.
 * Keep in sync with the uploaded reference PPTX scheme/fonts.
 */

export const OM_INK = '524927';
export const OM_CREAM = 'FFFDF8';
export const OM_ACCENT = 'AF8D6E';
export const OM_GOLD = 'C9A96A';
export const OM_TAUPE = '7D765B';
export const OM_WASH = 'EEEBE3';
export const OM_RULE = 'D9D4C7';
export const OM_WHITE = 'FFFFFF';
export const OM_RAIL_BG = '524927';
export const OM_TABLE_HEAD = '443D23';
export const OM_MUTED = 'D9D4C7';
export const OM_TITLE_SUB = 'EDE9DE';
/** The reference's light tile and highlighted table row. */
export const OM_TILE_WASH = 'EDE9DE';
/** The reference's table grid. */
export const OM_GRID = 'CBCAC6';
/** The reference's captions, sources and footnotes. */
export const OM_MUTED_TEXT = '6B6555';

export const OM_DISPLAY = 'Inter Tight';
export const OM_BODY = 'Inter';

/** Widescreen inches (Callington). */
export const OM_W = 13.333;
export const OM_H = 7.5;
export const OM_M = 0.44;

export const OM_FONT_HREF =
  'https://fonts.googleapis.com/css2?family=Inter+Tight:wght@400;600;700&family=Inter:wght@400;600;700&display=swap';

export const omCssVars = {
  '--om-ink': `#${OM_INK}`,
  '--om-cream': `#${OM_CREAM}`,
  '--om-accent': `#${OM_ACCENT}`,
  '--om-gold': `#${OM_GOLD}`,
  '--om-taupe': `#${OM_TAUPE}`,
  '--om-wash': `#${OM_WASH}`,
  '--om-rule': `#${OM_RULE}`,
  '--om-white': `#${OM_WHITE}`,
  '--om-rail': `#${OM_RAIL_BG}`,
  '--om-table-head': `#${OM_TABLE_HEAD}`,
  '--om-muted': `#${OM_MUTED}`,
  '--om-title-sub': `#${OM_TITLE_SUB}`,
  '--om-display': `"${OM_DISPLAY}", "Inter", system-ui, sans-serif`,
  '--om-body': `"${OM_BODY}", system-ui, sans-serif`,
} as const;
