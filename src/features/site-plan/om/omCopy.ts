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
      const bare = part.replace(/,$/, '');
      const comma = part.endsWith(',') ? ',' : '';
      if (/^\d+[A-Za-z]?$/.test(bare)) return bare.toUpperCase() + comma;
      if (/^(blvd|st|ave|rd|dr|ln|ct|hwy|pkwy|ter|pl)$/i.test(bare)) {
        const map: Record<string, string> = {
          blvd: 'Blvd', st: 'St', ave: 'Ave', rd: 'Rd', dr: 'Dr',
          ln: 'Ln', ct: 'Ct', hwy: 'Hwy', pkwy: 'Pkwy', ter: 'Ter', pl: 'Pl',
        };
        return (map[bare.toLowerCase()] ?? bare) + comma;
      }
      // Keep 2-letter state / compass tokens ALL CAPS (TN, NW, …).
      if (/^[A-Za-z]{2}$/.test(bare)) return bare.toUpperCase() + comma;
      // Mc-/Mac- surnames: keep the following capital (McGavock).
      const mc = bare.match(/^(Ma?c)([a-zA-Z].*)$/i);
      if (mc) {
        return mc[1].charAt(0).toUpperCase() + mc[1].slice(1).toLowerCase()
          + mc[2].charAt(0).toUpperCase() + mc[2].slice(1).toLowerCase()
          + comma;
      }
      return bare.charAt(0).toUpperCase() + bare.slice(1).toLowerCase() + comma;
    })
    .join(' ');
}

/** Inventory phrase: "12 × 1 bed", "5 × Studio". */
export function formatUnitInventoryLine(
  units: number | null | undefined,
  unitType: string,
): string {
  const label = humanizeUnitType(unitType);
  if (units == null) return `— × ${label}`;
  return `${units} × ${label}`;
}

/** Institutional scheme label — drop the planner UI placeholder from the title slide. */
export function formatOmSchemeName(raw: string | null | undefined): string {
  const s = raw?.trim() || '';
  if (!s || /current plan \(not a saved option\)/i.test(s)) return 'Proposed layout';
  return s;
}

/**
 * Market line from parcel + optional proforma sources — never invent a metro.
 * A rent comp's submarket is the comp's, not the subject's (1710 Meharry Blvd is not in the Gulch): it is never used.
 */
export function dealMarketLabel(input: {
  municipalityName?: string | null;
  county?: string | null;
  address?: string | null;
  /** The metro the proforma's market statistics are filed under ("nashville"). */
  metro?: string | null;
  /** @deprecated ignored: a comp's submarket does not locate the subject. */
  compSubmarket?: string | null;
}): string | null {
  const muni = input.municipalityName?.trim() || null;
  if (muni) return muni;
  // Trailing ", City, ST" on the address if present
  const addr = input.address?.trim() || '';
  const m = addr.match(/,\s*([^,]+),\s*([A-Z]{2})\s*$/);
  if (m) return `${m[1]!.trim()}, ${m[2]}`;
  const metro = input.metro?.trim() || null;
  if (metro) return metro.split(/[\s_]+/).map(w => (w ? w[0]!.toUpperCase() + w.slice(1).toLowerCase() : w)).join(' ');
  const county = input.county?.trim() || null;
  if (county) return /county$/i.test(county) ? county : `${county} County`;
  return null;
}

/** The place name alone, for a headline: "Nashville, TN" -> "Nashville". */
export function marketShortName(label: string | null | undefined): string | null {
  const s = label?.split(',')[0]?.trim();
  return s || null;
}

/** A file-name stem from a street address: "1710 MEHARRY BLVD" -> "1710-Meharry-Blvd". */
export function omFilePlace(address: string | null | undefined): string {
  const street = formatOmAddress(address).split(',')[0] ?? '';
  return street.replace(/[^\w ]+/g, '').trim().replace(/\s+/g, '-') || 'Parcel';
}
