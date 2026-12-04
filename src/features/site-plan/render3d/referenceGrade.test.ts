import { describe, expect, it } from 'vitest';
import { DoubleSide, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three';
import { buildMassingData, type MassingData } from '../ui/massingData';
import { pointInPolygon } from '../scene/frame';
import { lanesReferenceBlock } from '../housing/theLanesRoute';
import { buildSiteModel } from './siteScene';
import { GROUND } from './groundLayers';
import type { RenderSlab } from '../ui/renderModel';
import { approachGeometry, extendApproachOnPaving } from './streetDetails';
import { gradeMassingSite, latticeHeight, type Terrain } from './terrain';

const terrain: Terrain = {
  heightAt: (x, y) => x * 0.04 - y * 0.02,
  elevationFt: (x, y) => 435 + (x * 0.04 - y * 0.02) / 0.3048,
  outside: () => 0, zeroFt: 435, source: 'interpolated proposed design', samples: 25, rangeFt: [432, 440],
};
const apron: NonNullable<RenderSlab['approach']> = {
  start: [0, 0], end: [0.28, 0], width: 3, threshold: 0.1, pavement: 0.3, kind: 'apron',
};
const walk: NonNullable<RenderSlab['approach']> = {
  start: [0, 0], end: [0.73, 0], width: 1.07, threshold: 0.3, pavement: 0.3, kind: 'walk',
};

describe('source-controlled reference grade', () => {
  it('keeps the proposed surface and seats a known garage threshold without running the grading solver', () => {
    const data = {
      referenceGrade: { terrain, garageFloorFt: { a: 437.5 } },
      polygons: [{ id: 'a', building: true, polygon: [[[2, 1, 0]]] }, { id: 'b', building: true, polygon: [[[5, 1, 0]]] }],
      slabs: [{ id: 'a', approach: apron }],
    } as unknown as MassingData;
    const grade = gradeMassingSite(data)!;
    expect(grade.terrain).toBe(terrain);
    expect(grade.grading).toBeNull();
    expect(grade.padList).toEqual([]);
    const padZ = grade.pads.get('a')!;
    expect(terrain.zeroFt + (padZ + apron.threshold) / 0.3048).toBeCloseTo(437.5, 5);
    expect(grade.pads.get('b')).toBeCloseTo(terrain.heightAt(5, 1));
    const gradeAt = (x: number, y: number) => latticeHeight(terrain, x, y, 6);
    const m = approachGeometry('a-apron', 'a', apron, padZ, gradeAt);
    expect(m.anchor.connection[2]).toBeCloseTo(gradeAt(...apron.end) + apron.pavement);
    expect(m.anchor.threshold[2]).toBeCloseTo(padZ + apron.threshold);
    m.concrete?.dispose();
    m.joints?.dispose();
  });

  it('extends into accepted paving, makes real steps with sufficient run, and stops before a gap', () => {
    const covered = (x: number, y: number) => Math.abs(y) <= 0.55 && x >= 0.6 && (x < 2.2 || x > 2.55);
    const long = extendApproachOnPaving(walk, covered, 2.2);
    expect(long.end[0]).toBeGreaterThan(1.8);
    expect(long.end[0]).toBeLessThan(2.2);
    expect(extendApproachOnPaving(walk, (_x, y) => Math.abs(y) < 0.1, 2.2)).toBe(walk);
    const m = approachGeometry('a-walk', 'a', long, 0.65, () => 0);
    expect(m.anchor.threshold[2]).toBeCloseTo(0.95);
    expect(m.anchor.connection[2]).toBeCloseTo(0.3);
    expect(m.joints).toBeNull(); // real risers, not scored concrete painted to look like stairs
    m.concrete?.dispose();
  });
});

it('connects all 20 reference stoops across the removed legacy walk band and meets the draped walk', async () => {
  const reference = await lanesReferenceBlock();
  const data = buildMassingData(reference.elements);
  const model = buildSiteModel(data, { keepParts: true, noContext: true, light: true });
  try {
    const grade = gradeMassingSite(data)!;
    const civil = data.polygons.filter(p => p.kind === 'walk' && p.id?.startsWith('lanes-final-sp-walk-'));
    const bed = model.parts.find(p => p.owner === 'reference-lawn-bed');
    expect(bed?.slot).toBe('grass');
    const entries = model.ground.approaches.filter(a => a.kind === 'walk');
    expect(entries).toHaveLength(20);
    for (const a of entries) {
      const paths = data.polygons.filter(p => p.kind === 'walk' && p.id?.startsWith(a.building + '-home-path-'));
      const [x, y] = a.connection, [sx, sy] = a.threshold;
      const dx = x - sx, dy = y - sy, length = Math.hypot(dx, dy);
      const ux = dx / length, uy = dy / length;
      const side = .635;
      const onCivil = (d: number, w: number) => civil.some(p =>
        pointInPolygon(sx + ux * d - uy * w, sy + uy * d + ux * w, p.polygon));
      expect(Array.from({ length: 38 }, (_, i) => .3 + i * .05).some(d =>
        d > length && onCivil(d, -side) && onCivil(d, side)), a.building).toBe(true);
      for (let d = .30; d <= length; d += .025) {
        expect(onCivil(d, -side) && onCivil(d, side), a.building).toBe(false);
      }
      for (let d = 1.2; d <= 4.35; d += .05) {
        expect(paths.some(p => pointInPolygon(sx + ux * d, sy + uy * d, p.polygon)), a.building).toBe(true);
      }
      const positions = model.parts.find(p => p.owner === a.id && p.slot === 'concrete')!.geometry.getAttribute('position');
      let left = false, right = false, center = false;
      for (let i = 0; i < positions.count; i++) {
        const px = positions.getX(i), py = positions.getY(i), z = positions.getZ(i);
        const along = (px - x) * ux + (py - y) * uy;
        if (Math.abs(along) > 1e-4 || z < model.groundAt(px, py) + .20) continue;
        const cross = (py - y) * ux - (px - x) * uy;
        expect(z, a.building).toBeCloseTo(model.groundAt(px, py) + GROUND.pavement, 3);
        if (cross < -.53) right = true;
        if (cross > .53) left = true;
        if (Math.abs(cross) < 1e-4) center = true;
      }
      expect([left, center, right], a.building).toEqual([true, true, true]);
      const slab = data.slabs.find(s => s.id === a.building && s.approach?.kind === 'walk')!;
      expect(a.threshold[2]).toBeCloseTo(grade.pads.get(a.building)! + slab.approach!.threshold, 5);
    }
  } finally {
    model.dispose();
  }
});

it('keeps both tire paths continuous from each garage threshold to the shared alley', async () => {
  const r = await lanesReferenceBlock();
  const data = buildMassingData(r.elements);
  const grade = gradeMassingSite(data)!;
  const model = buildSiteModel(data, { keepParts: true, noContext: true, light: true });
  const material = new MeshBasicMaterial({ side: DoubleSide });
  try {
    const aprons = model.ground.approaches.filter(a => a.kind === 'apron');
    expect(aprons).toHaveLength(20);
    const alley = model.parts.find(p => p.owner === 'pavement:lanes-alley' && p.slot === 'asphalt')!;
    expect(alley).toBeDefined();
    const ray = new Raycaster();
    const origin = new Vector3();
    const down = new Vector3(0, 0, -1);
    for (const a of aprons) {
      const slab = data.slabs.find(s => s.id === a.building && s.approach?.kind === 'apron')!.approach!;
      const [sx, sy, z] = a.threshold;
      const dx = a.connection[0] - sx, dy = a.connection[1] - sy, length = Math.hypot(dx, dy);
      const ux = dx / length, uy = dy / length;
      const parts = model.parts.filter(p => p.owner === a.id || p.owner.startsWith(`driveway:${a.building}-home-path-`));
      const meshes = [...parts, alley].map(p => new Mesh(p.geometry, material));
      expect(z).toBeCloseTo(grade.pads.get(a.building)! + slab.threshold, 5);
      for (const w of [-.38, -.18, 0, .18, .38]) {
        // Use both wheel paths on each bay, and the center datum.
        const across = slab.width * w;
        const xyz = (t: number) => [sx + ux * t - uy * across, sy + uy * t + ux * across] as const;
        const topAt = (t: number) => {
          const [x, y] = xyz(t);
          ray.set(origin.set(x, y, z + 4), down);
          const hit = ray.intersectObjects(meshes, false)[0];
          expect(hit, `${a.building} at ${t.toFixed(2)} m, w=${w}`).toBeDefined();
          return hit!.point.z;
        };
        expect(topAt(.002), a.building).toBeCloseTo(z, 3);
        expect(Math.abs(topAt(length - .002) - topAt(length + .002)), a.building).toBeLessThan(.002);
        for (let t = length + .002; t < 1.85; t += .02) {
          expect(Math.abs(topAt(t) - model.groundAt(...xyz(t)) - GROUND.pavement), a.building).toBeLessThan(.002);
        }
      }
    }
  } finally {
    material.dispose();
    model.dispose();
  }
});

it('omits speculative lot fences from the reference and still draws them for an ordinary scheme', async () => {
  const reference = await lanesReferenceBlock();
  const data = buildMassingData(reference.elements);
  const containsFence = (source: MassingData) => {
    const model = buildSiteModel(source, { keepParts: true, noContext: true, light: true });
    try {
      return model.parts.some(p => p.owner.startsWith('lot:') && p.slot === 'wood');
    } finally {
      model.dispose();
    }
  };
  expect(data.referenceGrade).toBeDefined();
  expect(containsFence(data)).toBe(false);
  const ungraded = {...data};
  delete ungraded.referenceGrade;
  expect(containsFence(ungraded)).toBe(true);
});

it('separates the reference sidewalk finish from its base without changing the grade', async () => {
  const reference = await lanesReferenceBlock();
  const data = buildMassingData(reference.elements);
  const walk = data.polygons.find(p => p.kind === 'walk' && p.id)!;
  const model = buildSiteModel(data, { keepParts: true, noContext: true, light: true });
  try {
    const parts = model.parts.filter(p => p.owner === `pavement:${walk.id}`);
    expect(parts.map(p => p.slot)).toEqual(['soil', 'concrete']);
    const surface = parts[1]!.geometry.getAttribute('position');
    expect(surface.count).toBeGreaterThan(0);
    let finish = -Infinity;
    for (let i = 0; i < surface.count; i++) {
      finish = Math.max(finish, surface.getZ(i) - model.groundAt(surface.getX(i), surface.getY(i)));
    }
    expect(finish).toBeCloseTo(GROUND.pavement, 3);
    const curb = model.parts.find(p => p.owner.startsWith('curb-joints:'));
    expect(curb?.geometry.getAttribute('position').count).toBeGreaterThan(0);
    const verge = model.parts.find(p => p.owner.startsWith('curb-verge:'))!;
    expect(verge).toBeDefined();
    const turf = verge.geometry.getAttribute('position');
    let offset = -Infinity;
    for (let i = 0; i < turf.count; i++) offset = Math.max(offset,turf.getZ(i)-model.groundAt(turf.getX(i),turf.getY(i)));
    expect(offset).toBeCloseTo(GROUND.referenceLotLawn, 3);
    expect(model.parts.some(p => p.owner.startsWith('curb-verge-blades:'))).toBe(true);
    const scoring = model.parts.filter(p => p.owner.startsWith('walk-joints:'));
    expect(scoring.length).toBeGreaterThan(0);
    for (const piece of scoring.slice(0,20)) {
      const p = piece.geometry.getAttribute('position');
      for (let i = 0; i < p.count; i++) {
        expect(p.getZ(i) - model.groundAt(p.getX(i),p.getY(i))).toBeCloseTo(GROUND.pavement,2);
      }
    }
  } finally {
    model.dispose();
  }
});


if (process.env.ROAD_B_PROOF_DIR) it('exports the actual reference curb at wheel height', async () => {
  const [THREE, {mkdir,writeFile}, {webcrypto}, {buildDrawingScene}, { buildRenderJob, cameraFromLiveView, withLiveViewCamera }] = await Promise.all([
    import('three'), import('node:fs/promises'), import('node:crypto'), import('../scene/buildScene'), import('./exportJob'),
  ]);
  if (!globalThis.crypto?.subtle) Object.defineProperty(globalThis, 'crypto', { configurable:true, value:webcrypto });
  const reference = await lanesReferenceBlock();
  const data = buildMassingData(reference.elements);
  const scene = buildDrawingScene({ elements:reference.elements, parcelId:'2518-w-heiman', schemeId:'phase-1-reference-road-b' })!;
  const run = data.referenceCurbRuns![0]!;
  const [a,b] = run.back, dx = b[0]-a[0], dy=b[1]-a[1], len=Math.hypot(dx,dy);
  const ux=dx/len, uy=dy/len, sign=run.outside === 'left' ? 1 : -1;
  const vx=-uy*sign, vy=ux*sign;
  const x=a[0]+dx*.42, y=a[1]+dy*.42;
  const elevation = (p: number, q: number) => data.referenceGrade!.terrain.heightAt(p,q);
  const x0=x-vx*1.8-ux*3.6, y0=y-vy*1.8-uy*3.6;
  const tx=x+vx*.65+ux*2.4, ty=y+vy*.65+uy*2.4;
  const cam = new THREE.PerspectiveCamera(48,16/9,.09,1600);
  const target = new THREE.Vector3(tx,elevation(tx,ty)+.51,-ty);
  cam.position.set(x0,elevation(x0,y0)+1.02,-y0);
  cam.lookAt(target);
  const {glb,job}=await buildRenderJob(data,scene,{style:'infill',housingProofLook:{noContext:true,light:true,omitParkedCars:true}});
  expect(job.mesh_groups.some(g=>g.owner.startsWith('walk-joints:'))).toBe(true);
  expect(job.mesh_groups.some(g=>g.owner.startsWith('curb-joints:'))).toBe(true);
  const output=process.env.ROAD_B_PROOF_DIR!;
  await mkdir(output,{recursive:true});
  await writeFile(`${output}/scene.glb`,new Uint8Array(glb));
  // The subject here is the pavement beside the camera, not a distant
  // building whose offscreen corners can project millions of pixels away.
  const anchors = [[x,y],[tx,ty],[tx+ux,ty+uy],[x+ux*3,y+uy*3]].map(([e,n],i) => ({
    id:`road-b-contact-${i}`, position_ft:[e!/.3048,n!/.3048,elevation(e!,n!)/.3048] as [number,number,number], expected_px:{},
  }));
  const captured = withLiveViewCamera({...job,cameras:[],anchors},cameraFromLiveView(cam,target,3840,2160));
  const visible = captured.anchors.filter(a => {
    const [u,v] = a.expected_px['live-view']!;
    return u >= 0 && u < 3840 && v >= 0 && v < 2160;
  });
  expect(visible.length).toBeGreaterThanOrEqual(3);
  await writeFile(`${output}/render-job.json`,JSON.stringify({...captured,anchors:visible},null,2));
},90_000);

if (process.env.STOOP_PROOF_DIR) it('exports close views of the D and B2 stoop joins', async () => {
  const [THREE, { mkdir, writeFile, copyFile }, { webcrypto }, { buildDrawingScene }, { buildRenderJob, withLiveViewCamera, cameraFromLiveView }] = await Promise.all([
    import('three'), import('node:fs/promises'), import('node:crypto'), import('../scene/buildScene'), import('./exportJob'),
  ]);
  if (!globalThis.crypto?.subtle) Object.defineProperty(globalThis, 'crypto', { configurable: true, value: webcrypto });
  const r = await lanesReferenceBlock();
  const data = buildMassingData(r.elements);
  const scene = buildDrawingScene({ elements: r.elements, parcelId: '2518-w-heiman', schemeId: 'phase-1-stoop-join' })!;
  const model = buildSiteModel(data, { keepParts: true, light: true, noContext: true });
  try {
    const { glb, job } = await buildRenderJob(data, scene, { style: 'infill', housingProofLook: { noContext: true, light: true, omitParkedCars: true } });
    const root = process.env.STOOP_PROOF_DIR!;
    for (const index of [37, 41]) {
      const a = model.ground.approaches.find(a => a.building === `lanes-house-${index}` && a.kind === 'walk')!;
      const [x, y, z] = a.connection, [sx, sy, sz] = a.threshold;
      const l = Math.hypot(x - sx, y - sy), ux = (x - sx) / l, uy = (y - sy) / l;
      const px = x + ux * 2.3 - uy * 1.45, py = y + uy * 2.3 + ux * 1.45;
      const cam = new THREE.PerspectiveCamera(54, 16 / 9, .09, 1600);
      const target = new THREE.Vector3((x + sx) / 2, (z + sz) / 2 + .28, -(y + sy) / 2);
      cam.position.set(px, model.groundAt(px, py) + GROUND.pavement + 1.28, -py);
      cam.lookAt(target);
      const anchors = [a.connection, a.threshold, [x + uy * .45, y - ux * .45, z], [x - uy * .45, y + ux * .45, z]]
        .map((p, i) => ({ id: `stoop-${i}`, position_ft: p.map(t => t / .3048) as [number, number, number], expected_px: {} }));
      const captured = withLiveViewCamera({ ...job, cameras: [], anchors }, cameraFromLiveView(cam, target, 3840, 2160));
      for (const anchor of captured.anchors) {
        const [u, v] = anchor.expected_px['live-view']!;
        expect(u).toBeGreaterThan(0); expect(u).toBeLessThan(3840);
        expect(v).toBeGreaterThan(0); expect(v).toBeLessThan(2160);
      }
      const output = `${root}/${index}`;
      await mkdir(output, { recursive: true });
      if (index === 37) await writeFile(`${output}/scene.glb`, new Uint8Array(glb));
      else await copyFile(`${root}/37/scene.glb`, `${output}/scene.glb`);
      await writeFile(`${output}/render-job.json`, JSON.stringify(captured, null, 2));
    }
  } finally {
    model.dispose();
  }
}, 90_000);

if (process.env.GARAGE_PROOF_DIR) it('exports the reference D garage and alley at wheel height', async () => {
  const [{ PerspectiveCamera }, { mkdir, writeFile }, { webcrypto }, { buildDrawingScene }, { buildRenderJob, withLiveViewCamera, cameraFromLiveView }] = await Promise.all([
    import('three'), import('node:fs/promises'), import('node:crypto'), import('../scene/buildScene'), import('./exportJob'),
  ]);
  if (!globalThis.crypto?.subtle) Object.defineProperty(globalThis, 'crypto', { configurable: true, value: webcrypto });
  const r = await lanesReferenceBlock();
  const data = buildMassingData(r.elements);
  const scene = buildDrawingScene({ elements: r.elements, parcelId: '2518-w-heiman', schemeId: 'phase-1-garage-alley' })!;
  const model = buildSiteModel(data, { keepParts: true, light: true, noContext: true });
  try {
    const a = model.ground.approaches.find(a => a.building === 'lanes-house-37' && a.kind === 'apron')!;
    const [x, y, z] = a.connection, [sx, sy, sz] = a.threshold;
    const l = Math.hypot(x - sx, y - sy), ux = (x - sx) / l, uy = (y - sy) / l;
    const px = sx + ux * 5.1 - uy * 3.25, py = sy + uy * 5.1 + ux * 3.25;
    const cam = new PerspectiveCamera(51, 16 / 9, .09, 1600);
    const target = new Vector3(x - uy * .20, (z + sz) / 2 + .74, -(y + ux * .20));
    cam.position.set(px, model.groundAt(px, py) + GROUND.pavement + 1.18, -py);
    cam.lookAt(target);
    const anchors = [a.connection, a.threshold, [x - uy * 1.45, y + ux * 1.45, z], [x + uy * 1.45, y - ux * 1.45, z]]
      .map((p, i) => ({ id: `garage-${i}`, position_ft: p.map(t => t / .3048) as [number, number, number], expected_px: {} }));
    const { glb, job } = await buildRenderJob(data, scene, { style: 'infill', housingProofLook: { noContext: true, light: true, omitParkedCars: true } });
    const captured = withLiveViewCamera({ ...job, cameras: [], anchors }, cameraFromLiveView(cam, target, 3840, 2160));
    for (const anchor of captured.anchors) {
      const [u, v] = anchor.expected_px['live-view']!;
      expect(u).toBeGreaterThan(0); expect(u).toBeLessThan(3840);
      expect(v).toBeGreaterThan(0); expect(v).toBeLessThan(2160);
    }
    const output = process.env.GARAGE_PROOF_DIR!;
    await mkdir(output, { recursive: true });
    await writeFile(`${output}/scene.glb`, new Uint8Array(glb));
    await writeFile(`${output}/render-job.json`, JSON.stringify(captured, null, 2));
  } finally {
    model.dispose();
  }
}, 90_000);
