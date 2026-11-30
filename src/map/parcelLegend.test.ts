import { describe, expect, it } from 'vitest';
import { expression } from '@maplibre/maplibre-gl-style-spec';
import { legendClasses, legendClassExpr, legendClassOf, legendColorExpr, legendFilterExpr } from './parcelLegend';

// The map's own expression engine evaluates the classifier, so the colours on the map, the legend's entries and the
// filter are checked against the same rules (owner, 2026-11-30: filter parcels with the side legend).
const evalExpr = (expr: unknown, props: Record<string, unknown>) => {
  const e = expression.createExpression(expr);
  if (e.result !== 'success') throw new Error(JSON.stringify(e.value));
  return e.value.evaluate({ zoom: 14 }, { type: 'Polygon', properties: props, geometry: [] } as never);
};

const CODES: Array<[string, string]> = [
  ['RS7.5', 'rs'], ['RS40', 'rs'], ['RM20-A', 'rm'], ['RM2', 'rm'], ['R6', 'r'], ['R10', 'r'], ['R80', 'r'],
  ['MUL-A', 'mu'], ['MUG', 'mu'], ['DTC', 'mu'], ['AR2A', 'ag'], ['AG', 'ag'], ['OS', 'ag'], ['A', 'ag'],
  ['CS', 'c'], ['CL-NS', 'c'], ['CF', 'c'], ['OR20', 'o'], ['ORI-A', 'o'], ['OL', 'o'], ['IWD', 'i'], ['IR', 'i'], ['IG', 'i'],
  ['SP', 'sp'], ['RA', 'other'], ['RB', 'other'], ['HDRPUD', 'other'], ['D1', 'other'], ['EB', 'other'], ['', 'other'],
];

describe('the map legend (one definition for colours, entries and filter)', () => {
  it('classifies zoning codes on the map exactly as the code does', () => {
    for (const [zoning, want] of CODES) {
      expect(legendClassOf('zoning', { zoning }), zoning).toBe(want);
      expect(evalExpr(legendClassExpr('zoning'), { zoning }), zoning).toBe(want);
    }
    expect(evalExpr(legendClassExpr('zoning'), {}), 'no zoning').toBe('other');
  });
  it('classifies sizes on the map exactly as the code does', () => {
    for (const [sqft, want] of [[500, 'tiny'], [1000, 'small'], [4999, 'medium'], [5000, 'large'], [19999, 'large'], [20000, 'huge'], ['87120', 'huge']] as const) {
      expect(legendClassOf('size', { sqft }), String(sqft)).toBe(want);
      expect(evalExpr(legendClassExpr('size'), { sqft }), String(sqft)).toBe(want);
    }
  });
  it('paints each class the colour its legend entry shows', () => {
    for (const mode of ['zoning', 'size'] as const) {
      const color = legendColorExpr(mode);
      for (const c of legendClasses(mode)) {
        const sample = mode === 'zoning' ? CODES.find(([, k]) => k === c.id)![0] : { tiny: 1, small: 1500, medium: 3000, large: 9000, huge: 50000 }[c.id];
        const got = evalExpr(color, mode === 'zoning' ? { zoning: sample } : { sqft: sample }) as string | { r: number; g: number; b: number };
        const hex = typeof got === 'string' ? got : '#' + [got.r, got.g, got.b].map(v => Math.round(v * 255).toString(16).padStart(2, '0')).join('');
        expect(hex, `${mode}:${c.id}`).toBe(c.color);
      }
    }
  });
  it('filters to the classes still shown: all, some, none', () => {
    expect(legendFilterExpr('zoning', [])).toBe(true);
    const f = legendFilterExpr('zoning', ['rs', 'r']);
    expect(evalExpr(f, { zoning: 'RS5' })).toBe(false);
    expect(evalExpr(f, { zoning: 'R8' })).toBe(false);
    expect(evalExpr(f, { zoning: 'RM20' })).toBe(true);
    expect(evalExpr(f, { zoning: 'HDRPUD' })).toBe(true);
    const none = legendFilterExpr('size', legendClasses('size').map(c => c.id));
    expect(evalExpr(none, { sqft: 100 })).toBe(false);
  });
});
