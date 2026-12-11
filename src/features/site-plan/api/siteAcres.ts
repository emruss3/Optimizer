/**
 * The site's acreage, one record with each figure named (site audit 12-10, NUM-10a).
 *
 * Three figures are true of one parcel and each view printed one of them with no name: 2400 W Heiman St read 13.18 ac
 * in the header, 13.15 on the Grading tab and 10.99 in the pro forma, and "3.91 du/ac gross" divided the lots by the
 * 10.99 acres left after the flood hold. A view picks one by name and says which.
 *
 *   deeded    the assessor's record
 *   mapped    the parcel polygon on the sheet, measured on the ground. The gross site: headers, sheets, the workbook.
 *   planning  what the layout is planned on: the site less the land held out of it (a flood hold). The engine's
 *             site_acres, and the acreage the pro forma prices a subdivision on.
 */
export interface SiteAcres {
  deeded: number | null;
  mapped: number | null;
  planning: number | null;
  /** the land held out of the layout, acres; null when the plan holds none or there is no plan */
  held: number | null;
}

const pos = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null);
const two = (v: number) => (Math.round(v * 100) / 100).toFixed(2);

export function siteAcres(i: { deeded?: unknown; mapped?: unknown; planning?: unknown; held?: unknown }): SiteAcres {
  return { deeded: pos(i.deeded), mapped: pos(i.mapped), planning: pos(i.planning), held: pos(i.held) };
}

/** The gross site: the mapped parcel, or the deed when no polygon is mapped; and which of the two it is. */
export function grossAcres(s: SiteAcres): { acres: number; basis: 'mapped' | 'deeded' } | null {
  return s.mapped != null ? { acres: s.mapped, basis: 'mapped' } : s.deeded != null ? { acres: s.deeded, basis: 'deeded' } : null;
}

/** "13.18 ac mapped": the gross site with its name. */
export function grossAcresText(s: SiteAcres): string | null {
  const g = grossAcres(s);
  return g ? `${two(g.acres)} ac ${g.basis}` : null;
}

/** Whether the layout is planned on less than the whole site. */
export const planningIsNet = (s: SiteAcres): boolean => s.held != null && s.planning != null;

/**
 * Density with its basis: "3.26 du/ac on 13.18 ac gross; 3.91 on 10.99 ac net". With no land held out there is one
 * density, and it is the engine's own figure where the engine gave one, so a plan never shows two gross densities.
 */
export function densityText(homes: number | null | undefined, s: SiteAcres, engineDuAc?: number | null, unit = 'du/ac'): string | null {
  if (!homes || !(homes > 0)) return null;
  const g = grossAcres(s);
  if (planningIsNet(s)) {
    const net = `${engineDuAc ?? two(homes / s.planning!)} ${g ? '' : `${unit} `}on ${two(s.planning!)} ac net`;
    return g ? `${two(homes / g.acres)} ${unit} on ${two(g.acres)} ac gross; ${net}` : `${net} of held land`;
  }
  if (engineDuAc != null) return `${engineDuAc} ${unit} gross`;
  return g ? `${two(homes / g.acres)} ${unit} on ${two(g.acres)} ac gross` : null;
}

/** The two figures of a plan on a held site, for a strip that shows them as two numbers; null when there is one. */
export function grossAndNetDensity(homes: number | null | undefined, s: SiteAcres, engineDuAc?: number | null): { gross: number; net: number } | null {
  const g = grossAcres(s);
  if (!homes || !(homes > 0) || !g || !planningIsNet(s)) return null;
  return { gross: Math.round((homes / g.acres) * 100) / 100, net: engineDuAc ?? Math.round((homes / s.planning!) * 100) / 100 };
}
