/**
 * Institutional copy helpers for OM decks — turn engine product codes and
 * unit-type tokens into LP-facing language driven by the deal under evaluation.
 */

/** Map proforma / model product codes to institutional phrasing. */
export function humanizeProduct(raw: string | null | undefined): string {
  if (!raw) return 'multifamily development';
  const key = raw.trim().toLowerCase().replace(/[-\s]+/g, '_');
  if (
    key === 'mf'
    || key === 'mf_rental'
    || key === 'proforma'
    || key === 'apartments'
    || key === 'multifamily'
  ) return 'multifamily development';
  if (key === 'mf_garden' || key === 'garden') return 'garden multifamily';
  if (key === 'mf_podium' || key === 'podium') return 'podium multifamily';
  if (key === 'townhome' || key === 'townhomes' || key === 'th' || key === 'attached') {
    return 'townhome development';
  }
  if (key === 'single_family' || key === 'sf' || key === 'detached') {
    return 'single-family development';
  }
  return raw.replace(/_/g, ' ').trim();
}

/** Normalize unit-program labels (1br → 1 bed, studio → Studio). */
export function humanizeUnitType(raw: string | null | undefined): string {
  if (!raw) return '—';
  const t = raw.trim();
  const key = t.toLowerCase().replace(/\s+/g, '');
  if (key === 'studio' || key === 'studios') return 'Studio';
  const bed = key.match(/^(\d+)\s*(?:br|bed|beds|bedroom|bedrooms)$/);
  if (bed) return `${bed[1]} bed`;
  const bedBath = key.match(/^(\d+)\/(\d+)$/);
  if (bedBath) return `${bedBath[1]} bed / ${bedBath[2]} bath`;
  // "2 bed / 2 bath" already readable
  if (/\d\s*bed/i.test(t)) return t.replace(/\bbeds?\b/i, m => (m.toLowerCase().startsWith('beds') ? 'beds' : 'bed'));
  return t;
}

/** Title-case a street address for display without inventing a new place name. */
export function formatOmAddress(raw: string | null | undefined): string {
  if (!raw?.trim()) return 'Parcel';
  return raw
    .trim()
    .split(/\s+/)
    .map(part => {
      if (/^\d+[A-Za-z]?$/.test(part)) return part.toUpperCase();
      if (/^(NE|NW|SE|SW|N|S|E|W)$/i.test(part)) return part.toUpperCase();
      if (/^(blvd|st|ave|rd|dr|ln|ct|hwy|pkwy|ter|pl)$/i.test(part)) {
        const map: Record<string, string> = {
          blvd: 'Blvd', st: 'St', ave: 'Ave', rd: 'Rd', dr: 'Dr',
          ln: 'Ln', ct: 'Ct', hwy: 'Hwy', pkwy: 'Pkwy', ter: 'Ter', pl: 'Pl',
        };
        return map[part.toLowerCase()] ?? part;
      }
      return part.charAt(0).toUpperCase() + part.slice(1).toLowerCase();
    })
    .join(' ');
}

/** Institutional scheme label — drop the planner UI placeholder from the title slide. */
export function formatOmSchemeName(raw: string | null | undefined): string {
  const s = raw?.trim() || '';
  if (!s || /current plan \(not a saved option\)/i.test(s)) return 'Proposed layout';
  return s;
}

/** Market line from parcel + optional proforma sources — never invent a metro. */
export function dealMarketLabel(input: {
  municipalityName?: string | null;
  county?: string | null;
  address?: string | null;
  compSubmarket?: string | null;
}): string | null {
  const muni = input.municipalityName?.trim() || null;
  if (muni) return muni;
  const sub = input.compSubmarket?.trim() || null;
  if (sub) return sub;
  const county = input.county?.trim() || null;
  if (county) return /county$/i.test(county) ? county : `${county} County`;
  // Trailing ", City, ST" on the address if present
  const addr = input.address?.trim() || '';
  const m = addr.match(/,\s*([^,]+),\s*([A-Z]{2})\s*$/);
  if (m) return `${m[1].trim()}, ${m[2]}`;
  return null;
}
