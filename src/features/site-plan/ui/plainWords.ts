/**
 * Engine ids in the words people read (1011 21st Ave N, live build 32daa61: the plan basis read "6 stpodium_5_over_1",
 * the fit read "Fit basis · ground-plus-repeated-typical-v1", the rezoning panel "jurisdiction_zoning_standards", the
 * hallway "5.75 ft"). The ids stay in data attributes and titles for tracing; the text says what they mean.
 */

/** "podium_5_over_1" → "5 over 1 podium"; "V-A" stays; any other id loses its underscores. */
export function constructionTypeWords(type: string | null | undefined): string | null {
  const t = (type ?? '').trim();
  if (!t) return null;
  const podium = /^podium_(\d+)_over_(\d+)$/i.exec(t);
  if (podium) return `${podium[1]} over ${podium[2]} podium`;
  const wrap = /^wrap_(\d+)_over_(\d+)$/i.exec(t);
  if (wrap) return `${wrap[1]} over ${wrap[2]} wrap`;
  return t.includes('_') ? t.replace(/_+/g, ' ').trim() : t;
}

/** Stories and construction type as one phrase: "6 stories, 5 over 1 podium". */
export function storiesWords(stories: number | null | undefined, type?: string | null): string | null {
  const kind = constructionTypeWords(type);
  const st = stories != null && Number.isFinite(stories) ? `${stories} ${stories === 1 ? 'story' : 'stories'}` : null;
  if (st && kind) return `${st}, ${kind}`;
  return st ?? kind;
}

const SOURCE_WORDS: Record<string, string> = {
  // the table's id names no jurisdiction, so neither do its words: the source line names the code section
  jurisdiction_zoning_standards: 'zoning standards table',
  'ground-plus-repeated-typical-v1': 'the ground floor plus one typical floor repeated above',
};

/** A source or method id in plain words: a known id by name, any other snake_case id with spaces. */
export function plainSource(text: string | null | undefined): string {
  if (!text) return '';
  return text.replace(/[A-Za-z0-9]+(?:[_-][A-Za-z0-9]+)+/g, id => SOURCE_WORDS[id] ?? (id.includes('_') ? id.replace(/_+/g, ' ') : id));
}

/** Feet as feet and inches, to the nearest inch: 5.75 → "5 ft 9 in", 6 → "6 ft". */
export function feetAndInches(ft: number): string {
  if (!Number.isFinite(ft)) return '—';
  let whole = Math.floor(ft), inches = Math.round((ft - whole) * 12);
  if (inches === 12) { whole += 1; inches = 0; }
  return inches ? `${whole} ft ${inches} in` : `${whole} ft`;
}
