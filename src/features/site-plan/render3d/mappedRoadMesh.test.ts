/**
 * Ground mesh step 8: mapped public street ribbons are finishes of the mesh at the plan's height,
 * not separate put() sheets on a lattice / roadAt-5 in lift.
 */
import fs from 'fs';
import path from 'path';
import { beforeAll, describe, expect, it } from 'vitest';
import { buildMassingData } from '../ui/massingData';
import { buildSiteModel } from './siteScene';

beforeAll(() => {
  const image = (w = 1, h = 1) => ({ width: w, height: h, data: new Uint8ClampedArray(Math.max(1, w * h) * 4) });
  const ctx: object = new Proxy({}, {
    get: (_t, k) => k === 'createImageData' || k === 'getImageData' ? (a: number, b: number, c?: number, d?: number) => image(c ?? a, d ?? b)
      : k === 'measureText' ? () => ({ width: 1 })
      : k === 'createLinearGradient' || k === 'createRadialGradient' || k === 'createPattern' ? () => ({ addColorStop: () => {} })
      : k === 'canvas' ? undefined : () => {},
    set: () => true,
  });
  HTMLCanvasElement.prototype.getContext = (() => ctx) as unknown as HTMLCanvasElement['getContext'];
});

const harnessPlan = () => {
  const file = path.resolve('docs/audit/2026-12-10/grade-harness/plans/mf553602.json');
  const cap = JSON.parse(fs.readFileSync(file, 'utf8')) as { elements: unknown[]; opts: Parameters<typeof buildMassingData>[1] };
  const data = buildMassingData(cap.elements as never, cap.opts);
  data.trees = [];
  return data;
};

describe('mapped public streets on the single ground mesh (step 8)', () => {
  it('draws mapped road asphalt as a mesh finish, and no longer as a separate put() ribbon sheet', () => {
    const data = harnessPlan();
    expect(data.roads.length).toBeGreaterThan(0);
    const meshed = buildSiteModel(data, { keepParts: true, light: true, groundMesh: true });
    const sheets = buildSiteModel(data, { keepParts: true, light: true, groundMesh: false });
    try {
      expect(meshed.groundMesh).toBeTruthy();
      const meshStreet = meshed.groundMesh!.regions.filter(r => r.owner.startsWith('street:') && r.slot.startsWith('asphalt'));
      expect(meshStreet.length).toBeGreaterThan(0);
      // Off the mesh, the old path kept asphalt ribbon parts under street:<id>.
      const sheetRibbons = sheets.parts.filter(p => /^street:[^:]+$/.test(p.owner) && p.slot === 'asphalt');
      expect(sheetRibbons.length).toBeGreaterThan(0);
      expect(sheets.groundMesh).toBeNull();
      // On the mesh, street asphalt parts are the drawn mesh groups — no extra put() ribbon on top.
      const meshAsphaltGroups = meshed.groundMesh!.mesh.groups.filter(g =>
        g.owner.startsWith('street:') && g.slot.startsWith('asphalt') && !g.face && g.index.length > 0);
      const meshAsphaltParts = meshed.parts.filter(p => /^street:[^:]+$/.test(p.owner) && p.slot === 'asphalt');
      expect(meshAsphaltGroups.length).toBeGreaterThan(0);
      // No streetDetails asphalt sheet (owner street:<id>:asphalt) on the mesh path.
      expect(meshed.parts.filter(p => /^street:[^:]+:asphalt$/.test(p.owner)).length).toBe(0);
      // Parts under street:<id> asphalt are only the mesh groups (same owners), never an extra put() ribbon.
      const groupOwners = new Set(meshAsphaltGroups.map(g => g.owner));
      const partOwners = meshAsphaltParts.map(p => p.owner);
      expect(partOwners.every(o => groupOwners.has(o))).toBe(true);
      expect(new Set(partOwners).size).toBe(groupOwners.size);
      // Sample along each mapped road centre line: finish is a street asphalt region of the mesh.
      const g = meshed.groundMesh!.mesh;
      let n = 0;
      for (const road of data.roads.slice(0, 6)) {
        const a = road.path[0], b = road.path[Math.min(1, road.path.length - 1)];
        if (!a || !b) continue;
        const ax = ((a[0] ?? 0) + (b[0] ?? 0)) / 2, ay = ((a[1] ?? 0) + (b[1] ?? 0)) / 2;
        const at = g.finishAt(ax, ay);
        if (at < 0) continue;
        const owner = meshed.groundMesh!.regions[at]?.owner ?? '';
        if (!owner.startsWith('street:')) continue;
        expect(Number.isFinite(g.heightAt(ax, ay))).toBe(true);
        n++;
      }
      expect(n).toBeGreaterThan(0);
    } finally {
      meshed.root.traverse(o => { const g = (o as { geometry?: { dispose: () => void } }).geometry; g?.dispose(); });
      sheets.root.traverse(o => { const g = (o as { geometry?: { dispose: () => void } }).geometry; g?.dispose(); });
    }
  });
});
