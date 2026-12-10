import { describe, expect, it } from 'vitest';
import { biogardenPlanting, rainGardenProfile } from './biogarden';
import { pointInPolygon } from '../scene/frame';
import { buildMassingData } from '../ui/massingData';
import { buildSiteModel } from './siteScene';
import type { Element } from '../../../engine/types';

const rect = (x: number, y: number, w: number, d: number) =>
  [[x, y], [x + w, y], [x + w, y + d], [x, y + d], [x, y]];

describe('biogarden landscape render', () => {
  it('is deterministic and keeps full plant envelopes inside a bed with holes, on the supplied surface', () => {
    const polygon = [rect(0, 0, 18, 11), rect(4, 3, 6, 5)];
    const tall = biogardenPlanting(polygon, (x, y) => x * .05 + y * .02, 'bed')!;
    const flat = biogardenPlanting(polygon, () => 0, 'bed')!;
    const light = biogardenPlanting(polygon, () => 0, 'bed', true)!;
    const position = flat.getAttribute('position'), graded = tall.getAttribute('position');
    expect(position.count).toBeGreaterThan(600);
    expect(light.getAttribute('position').count).toBeLessThan(position.count);
    expect(graded.count).toBe(position.count);
    const roots = (geometry: typeof flat) => {
      const p = geometry.getAttribute('position');
      const xy = new Set<string>();
      // A root is counted by individual plant vertices; the first blades
      // are identical in both tiers and the light tier only omits later ones.
      for (let i = 0; i < p.count; i++) if (p.getZ(i) === 0) {
        const key = `${p.getX(i)},${p.getY(i)}`;
        xy.add(key);
      }
      return xy;
    };
    const fullRoots = roots(flat);
    expect([...roots(light)].every(root => fullRoots.has(root))).toBe(true);
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
      expect(pointInPolygon(x, y, polygon)).toBe(true);
      expect(graded.getX(i)).toBe(x);
      expect(graded.getY(i)).toBe(y);
      expect(Math.abs(graded.getZ(i) - z - (x * .05 + y * .02))).toBeLessThan(.03);
    }
    expect(new Set(flat.getAttribute('groundTint').array).size).toBeGreaterThan(12);
    for (const g of [tall, flat, light]) g.dispose();
  });

  it('gives landscape basins a recessed center and narrow street beds a tighter section', () => {
    const broad = rainGardenProfile([rect(0, 0, 21, 8)], () => .14);
    const street = rainGardenProfile([rect(0, 0, 21, 2.2)], () => .14);
    expect(broad.curbside).toBe(false);
    expect(street.curbside).toBe(true);
    expect(broad.channelBands).toHaveLength(1);
    expect(street.channelBands).toHaveLength(2);
    expect(street.channelBands.every(band => !pointInPolygon(10.5, 1.1, band))).toBe(true);
    expect(broad.z(10.5, 4)).toBeLessThan(-.35);
    expect(street.z(10.5, 1.1)).toBeGreaterThan(-.2);
    expect(broad.z(10.5, 0)).toBe(.14);
    const verified = rainGardenProfile([rect(0, 0, 21, 8)], (x, y) => x * .04 - y * .05, true);
    expect(verified.z(10.5, 4)).toBeCloseTo(.22);
  });

  it('plants only a designated bed, clips pavement, and preserves the source and review plan', () => {
    const x = -9660000, y = 4310000;
    const el = (id: string, type: Element['type'], ring: number[][], props: Record<string, unknown>) =>
      ({ id, type, name: id, geometry: { type: 'Polygon', coordinates: [ring] }, properties: props }) as Element;
    const bed = el('biogarden', 'greenspace', rect(x, y, 24, 14), { kind: 'bioretention' });
    const reserve = el('future-hold', 'greenspace', rect(x + 28, y, 18, 12), { kind: 'pond' });
    const walk = el('walk', 'circulation', rect(x + 10, y - 2, 4, 18), { kind: 'sidewalk' });
    const elements = [bed, reserve, walk];
    const source = JSON.stringify(elements);
    const data = buildMassingData(elements);
    const model = buildSiteModel(data, { keepParts: true, noContext: true });
    const lite = buildSiteModel(data, { keepParts: true, noContext: true, light: true });
    const review = buildSiteModel(data, { keepParts: true, noContext: true, review: true });
    try {
      expect(data.polygons.find(p => p.id === bed.id)?.stormwaterRole).toBe('basin-footprint');
      expect(data.polygons.find(p => p.id === reserve.id)?.stormwaterRole).toBe('reservation');
      const plants = model.parts.filter(p => p.owner.startsWith('stormwater:biogarden:') && p.owner.endsWith(':planting'));
      const path = data.polygons.find(p => p.id === walk.id)!.polygon;
      const edge = model.parts.find(p => p.owner.endsWith(':turf-edge'));
      expect(edge).toBeDefined();
      const blades = edge!.geometry.getAttribute('position');
      expect(blades.count).toBeGreaterThan(0);
      expect(blades.count).toBeLessThanOrEqual(3300);
      for (let i = 0; i < blades.count; i++) expect(pointInPolygon(blades.getX(i), blades.getY(i), path)).toBe(false);
      expect(lite.parts.some(p => p.owner.endsWith(':turf-edge'))).toBe(false);
      expect(plants.length).toBeGreaterThanOrEqual(2);
      const channels = model.parts.filter(p => p.owner.endsWith(':channel'));
      expect(channels.length).toBeGreaterThan(0);
      const channelsXY = channels.flatMap(({ geometry }) => {
        const points = geometry.getAttribute('position');
        return Array.from({ length: points.count }, (_, i) => [points.getX(i), points.getY(i), points.getZ(i)]);
      });
      expect(channelsXY.some(([, , z]) => z! < -.20)).toBe(true);
      expect(channelsXY.every(([x, y]) => !pointInPolygon(x!, y!, path) ||
        // polygon boundary points from the exact clipping may count as in.
        path[0]!.some(a => Math.abs(a[0]! - x!) < 1e-5))).toBe(true);
      const ground = model.parts.find(p => p.owner === 'ground')!.geometry.getAttribute('position');
      const outline = data.polygons.find(p => p.id === bed.id)!.polygon;
      for (let i = 0; i < ground.count; i += 3) {
        const x = (ground.getX(i) + ground.getX(i + 1) + ground.getX(i + 2)) / 3;
        const y = (ground.getY(i) + ground.getY(i + 1) + ground.getY(i + 2)) / 3;
        expect(!pointInPolygon(x, y, outline) || pointInPolygon(x, y, path)).toBe(true);
      }
      expect(model.parts.some(p => p.owner.endsWith(':bank') && p.slot === 'grass')).toBe(true);
      for (const { geometry } of plants) {
        const points = geometry.getAttribute('position');
        for (let i = 0; i < points.count; i++) expect(pointInPolygon(points.getX(i), points.getY(i), path)).toBe(false);
      }
      expect(model.parts.some(p => p.owner.startsWith('stormwater:future-hold:') && p.owner.endsWith(':planting'))).toBe(false);
      expect(model.parts.some(p => p.owner.startsWith('stormwater:') && p.slot === 'water')).toBe(false);
      expect(review.parts.some(p => p.owner.endsWith(':planting'))).toBe(false);
      // Plan lines on: the rendered pond keeps its mulch, stone and planting (owner, 12-10: "I thought we previously made the
      // bio pond look photoreal?"); it used to be swapped for a flat plan fill
      const lined = buildSiteModel(data, { keepParts: true, noContext: true, planLines: true });
      try {
        expect(lined.parts.some(p => p.owner.startsWith('stormwater:biogarden:') && p.owner.endsWith(':planting'))).toBe(true);
        expect(lined.parts.some(p => p.owner.startsWith('stormwater:biogarden:') && p.owner.endsWith(':media'))).toBe(true);
      } finally { lined.dispose(); }
      expect(JSON.stringify(elements)).toBe(source);
    } finally { model.dispose(); lite.dispose(); review.dispose(); }
  });
});

if (process.env.BIOGARDEN_PROOF_DIR) it('exports a biogarden beside a street and walk', async () => {
  const [{ PerspectiveCamera, Vector3 }, { mkdir, writeFile }, { webcrypto }, { buildDrawingScene },
    { buildRenderJob, withLiveViewCamera, cameraFromLiveView }] = await Promise.all([
    import('three'), import('node:fs/promises'), import('node:crypto'), import('../scene/buildScene'), import('./exportJob'),
  ]);
  if (!globalThis.crypto?.subtle) Object.defineProperty(globalThis, 'crypto', { configurable: true, value: webcrypto });
  const x = -9660000, y = 4310000;
  const make = (id: string, type: Element['type'], pos: [number, number, number, number], properties: Record<string, unknown>) =>
    ({ id, type, name: id, geometry: { type: 'Polygon', coordinates: [rect(x + pos[0], y + pos[1], pos[2], pos[3])] }, properties }) as Element;
  const narrow = process.env.BIOGARDEN_FIXTURE === 'curbside';
  const width = narrow ? 3.2 : 8.5;
  const elements = [
    make('Biogarden', 'greenspace', [0, 0, 24, width], { kind: 'bioretention' }),
    make('Sidewalk', 'circulation', [-8, width, 40, 2.7], { kind: 'sidewalk' }),
    make('Road', 'road', [-12, -10, 48, 9.93], {}),
    make('Home 1', 'building', [0, 15, 11, 12], { floors: 2, buildingUse: 'house' }),
    make('Home 2', 'building', [16, 15, 11, 12], { floors: 2, buildingUse: 'house' }),
  ];
  const bounds = rect(x - 12, y - 2, 48, 38);
  const parcelGeometry = { type: 'Polygon' as const, coordinates: [bounds] };
  const scene = buildDrawingScene({ elements, parcelId: 'biogarden-fixture', schemeId: narrow ? 'curbside-bed' : 'landscape-swale', parcelGeometry })!;
  const data = buildMassingData(elements, { parcelRing: bounds });
  const local = (a: number, b: number) => data.toLocal([x + a, y + b]);
  const [px, py] = local(-2.1, narrow ? -.5 : -1.7), [tx, ty] = local(10.5, width * .46);
  const camera = new PerspectiveCamera(52, 16 / 9, .10, 1600);
  const target = new Vector3(tx, .06, -ty);
  camera.position.set(px, narrow ? 1.85 : 2.65, -py);
  camera.lookAt(target);
  const { glb, job } = await buildRenderJob(data, scene, { style: 'infill', housingProofLook: { noContext: true, omitParkedCars: true } });
  expect(job.mesh_groups.some(group => group.owner.endsWith(':turf-edge'))).toBe(true);
  const anchors = [[5, width * .36], [8, width * .52], [12, width * .6], [16, width * .7]].map(([e, n], i) => {
    const [a, b] = local(e!, n!);
    return { id: `bed-${i}`, position_ft: [a! / .3048, b! / .3048, -.24 / .3048] as [number, number, number], expected_px: {} };
  });
  const captured = withLiveViewCamera({ ...job, cameras: [], anchors }, cameraFromLiveView(camera, target, 3840, 2160));
  const visible = captured.anchors.filter(a => {
    const [u, v] = a.expected_px['live-view']!;
    return u >= 0 && u < 3840 && v >= 0 && v < 2160;
  });
  expect(visible.length).toBeGreaterThanOrEqual(3);
  const output = process.env.BIOGARDEN_PROOF_DIR!;
  await mkdir(output, { recursive: true });
  await writeFile(`${output}/scene.glb`, new Uint8Array(glb));
  await writeFile(`${output}/render-job.json`, JSON.stringify({ ...captured, anchors: visible }, null, 2));
}, 90_000);
