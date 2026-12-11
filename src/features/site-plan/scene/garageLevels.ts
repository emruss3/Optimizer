/**
 * One level list for a garage, read the same way by Building stack, Section A–A and the Code Compliance schedule
 * (audit 12-10, 1023 21st Ave N: the stack showed a ground level and a below-grade level, the section drew one
 * parking level, and Code Compliance read "1 parking level + 5 residential").
 */

/** Floor to floor of a parking level, feet: the height Building stack gives each one. */
export const GARAGE_LEVEL_FT = 10;

export interface GarageLevelCounts {
  /** parking levels at and above grade (P1 is on grade); at least 1 */
  aboveGrade: number;
  /** parking levels below grade (B1 is the first one down) */
  belowGrade: number;
}

const whole = (v: unknown): number => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  return Number.isFinite(n) ? Math.round(n) : 0;
};

/** The levels a structured-parking element carries: `levels` at and above grade, `belowGradeLevels` under it. */
export function garageLevelCounts(properties: Record<string, unknown> | null | undefined): GarageLevelCounts {
  return { aboveGrade: Math.max(1, whole(properties?.levels) || 1), belowGrade: Math.max(0, whole(properties?.belowGradeLevels)) };
}

/** The levels by name, lowest first, as Building stack lists them: B2, B1, P1, P2. */
export function garageLevelNames(c: GarageLevelCounts): string[] {
  return [
    ...Array.from({ length: c.belowGrade }, (_, i) => `B${c.belowGrade - i}`),
    ...Array.from({ length: c.aboveGrade }, (_, i) => `P${i + 1}`),
  ];
}

/** "2 parking levels (1 below grade)": every level counted once, the ones below grade said. */
export function garageLevelsText(c: GarageLevelCounts): string {
  const total = c.aboveGrade + c.belowGrade;
  return `${total} parking level${total === 1 ? '' : 's'}${c.belowGrade > 0 ? ` (${c.belowGrade} below grade)` : ''}`;
}
