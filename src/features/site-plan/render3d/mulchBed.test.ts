import { describe, expect, it } from 'vitest';
import { mulchMound } from './siteScene';
import { GROUND } from './groundLayers';
import catalog from './siteAssets.json';

describe('a planting bed as it is laid (audit 99ebcc9: the Lanes doorstep bed read as a flat card)', () => {
  const g = mulchMound(10, 20, 0.6, 12345);
  const pos = g.getAttribute('position'), nrm = g.getAttribute('normal'), uv = g.getAttribute('uv');
  const zs = Array.from({ length: pos.count }, (_, i) => pos.getZ(i));
  const edgeZ = GROUND.lotLawn + 0.005;
  it('meets the lawn at its edge and mounds a few centimetres at the plant', () => {
    expect(Math.min(...zs)).toBeCloseTo(edgeZ, 3);
    expect(Math.max(...zs) - Math.min(...zs)).toBeGreaterThan(0.04);
    expect(Math.max(...zs) - Math.min(...zs)).toBeLessThan(0.08);
  });
  it('sits at the synthetic lawn elevation instead of hovering above the pavement', () => {
    const display = mulchMound(10, 20, 0.6, 12345, 0);
    const positions = display.getAttribute('position');
    const heights = Array.from({ length: positions.count }, (_, i) => positions.getZ(i));
    expect(Math.min(...heights)).toBeCloseTo(0.005, 4);
    expect(Math.max(...heights)).toBeCloseTo(0.065, 4);
    display.dispose();
  });
  it('faces up everywhere and has an irregular edge, not a regular polygon', () => {
    for (let i = 0; i < nrm.count; i++) expect(nrm.getZ(i)).toBeGreaterThan(0.5);
    const edge = Array.from({ length: pos.count }, (_, i) => i).filter(i => Math.abs(pos.getZ(i) - edgeZ) < 1e-4)
      .map(i => Math.hypot(pos.getX(i) - 10, (pos.getY(i) - 20) / 0.86));
    expect(Math.max(...edge) - Math.min(...edge)).toBeGreaterThan(0.06);
  });
  it('maps the photographed mulch in metres, from the shared render kit', () => {
    for (let i = 0; i < uv.count; i++) { expect(uv.getX(i)).toBeCloseTo(pos.getX(i), 5); expect(uv.getY(i)).toBeCloseTo(pos.getY(i), 5); }
    expect(catalog.textures.mulch).toMatchObject({ license: 'CC0', color: 'mulch.jpg', normal: 'mulch_n.jpg', tile_m: [2, 2] });
  });
});
