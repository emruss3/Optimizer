import * as THREE from 'three';
import { HOME_DESIGNS, findHome } from '../../src/features/site-plan/housing/originalDesigns';
import { createGroundFrame } from '../../src/features/site-plan/scene/frame';
import { authoredHomeModelFingerprint, authoredHomeRevision } from '../../src/features/site-plan/scene/homeRenderIdentity';
import { designBounds, doorAnchors, roofHeight } from '../../src/features/site-plan/housing/drawings';
import { buildMassingData } from '../../src/features/site-plan/ui/massingData';
import { buildSiteModel, loadTreeKit } from '../../src/features/site-plan/render3d/siteScene';
import { createStage } from '../../src/features/site-plan/render3d/stage';
import { buildLanesBlock, type LanesBlockData } from '../../src/features/site-plan/housing/theLanesBlock';
import blockInput from '../../qa/sites/the-lanes/phase1-envelopes.json';
import type { Element } from '../../src/engine/types';
import brittany from '../../src/features/site-plan/api/__fixtures__/brittany-678964.json';
import { sfV1ToElements, type SfV1Response } from '../../src/features/site-plan/api/sfV1Plan';
import { commitConceptBatch } from '../../src/features/site-plan/housing/carry';
import { SUBURBAN_DESIGN_IDS } from '../../src/features/site-plan/housing/suburbanDesigns';

function suburbanSite() {
  const { elements } = sfV1ToElements(brittany.plan as unknown as SfV1Response);
  const site = brittany.siteBoundary as Element['geometry'];
  const placed = commitConceptBatch([
    { houseId: 'sfv1-pad-1', designId: SUBURBAN_DESIGN_IDS[0] },
    { houseId: 'sfv1-pad-11', designId: SUBURBAN_DESIGN_IDS[1] },
  ], elements, site);
  if (!placed.ok) throw new Error(placed.reason);
  return { elements: placed.elements, site };
}

// Camera and setting are illustrative. Building geometry goes through the same
// housingDesignId + homeOrigin + homeAxis path as a placed house on the live plan.
const frame = createGroundFrame(-9679825, 4334090);
const rectangle = (x: number, y: number, w: number, d: number) => ({
  type: 'Polygon' as const, coordinates: [[[x, y], [x + w, y], [x + w, y + d], [x, y + d], [x, y]].map(p => frame.fromFeet(p as [number, number]))],
});
const element = (id: string, type: Element['type'], name: string, geometry: Element['geometry'], properties: Element['properties'] = {}): Element => ({
  id, type, name, geometry, properties, metadata: { createdAt: '', updatedAt: '', source: 'ai-generated' },
});
Object.assign(window, {
  catalogIds: HOME_DESIGNS.map(h => h.id),
  async captureHomeModel(id: string) {
    const lanesProof = /^lot-(40|41|45|53)$/.test(id);
    const suburbanProof = /^brittany-(1|11)$/.test(id);
    const imageWidth = lanesProof || suburbanProof ? 3840 : 1920, imageHeight = lanesProof || suburbanProof ? 2160 : 1080;
    const block = lanesProof ? buildLanesBlock(blockInput as unknown as LanesBlockData) : suburbanProof ? suburbanSite() : null;
    const target = block?.elements.find(e => e.id === (lanesProof ? 'lanes-house-' + id.slice(4) : 'sfv1-pad-' + id.slice(9)));
    if (block && !target?.properties.homeOrigin) throw new Error('No placed house on ' + id);
    const home = findHome(target?.properties.housingDesignId ?? id);
    if (!home) throw new Error('Unknown home: ' + id);
    const [x, y, w, d] = designBounds(home);
    const [bx, by, bw, bd] = home.volumes[0]!.rect;
    const house = element(id, 'building', home.name, rectangle(bx, by, bw, bd), {
      house: !home.attached, townhome: !!home.attached, housingDesignId: id, homeOrigin: frame.fromFeet([0, 0]),
      housingAssetVersion: authoredHomeRevision(home), housingElevation: 'Original', housingMirror: 'none',
      homeAxis: frame.fromFeet([1, 0]), heightFt: roofHeight(home), floors: home.levels.length,
    });
    const lot = rectangle(x - 8, y - 18, w + 16, d + 32);
    const houseId = target?.id ?? id;
    // Catalog only: trees and street are an illustrative display lot, never a fit claim.
    // Place scenery beyond the projected silhouette from both opposing views.
    const catalogAz = 31 * Math.PI / 180;
    const acrossX = Math.cos(catalogAz), acrossY = Math.sin(catalogAz);
    const silhouetteHalf = (w * acrossX + d * acrossY) / 2;
    const displayTrees = [[-1, 24, 0, 3], [1, 23, 0, 3.4], [-1, 35, -27, 3.4],
      [1, 38, 26, 4], [-1, 52, 39, 4.3], [1, 54, -44, 4.3]].map(([side, margin, depth, radiusM]) => {
      const across = side! * (silhouetteHalf + margin!);
      return { at: frame.fromFeet([
        x + w / 2 + across * acrossX - depth! * acrossY,
        y + d / 2 + across * acrossY + depth! * acrossX,
      ]), radiusM: radiusM! };
    });
    const streets: Element[] = [element('display-street', 'road', 'Illustrative street', rectangle(x - 100, y - 40, w + 200, 22))];
    const routes: Element[] = [element('display-sidewalk', 'circulation', 'Walk', rectangle(x - 100, y - 18, w + 200, 4))];
    for (const door of doorAnchors(home)) {
      if (door.kind === 'garden') continue;
      const [a, b] = door.point;
      const drive = door.kind === 'garage', width = drive ? Math.max(9, door.width + 1.5) : 4;
      let run: ReturnType<typeof rectangle>;
      if (door.face === 'front') run = rectangle(a - width / 2, y - (drive ? 18 : 14), width, b - y + (drive ? 18 : 14));
      else if (door.face === 'back') {
        streets.push(element(`display-lane-${routes.length}`, 'road', 'Illustrative rear lane', rectangle(x - 100, y + d + 14, w + 200, 16)));
        run = rectangle(a - width / 2, b, width, y + d + 14 - b);
      } else {
        const sideX = door.face === 'left' ? x - 14 : x + w + 14;
        if (drive) streets.push(element(`display-side-lane-${routes.length}`, 'road', 'Illustrative side drive',
          rectangle(door.face === 'left' ? sideX - 14 : sideX, y - 18, 14, d + 35)));
        run = rectangle(Math.min(a, sideX), b - width / 2, Math.abs(a - sideX), width);
      }
      routes.push(element(`display-arrival-${routes.length}`, 'circulation', drive ? 'Driveway' : 'Walk', run,
        { kind: drive ? 'driveway' : 'walk' }));
    }
    const data = buildMassingData(block?.elements ?? [house, element('display-lot', 'other', 'Lot 1', lot), ...streets, ...routes], {
      parcelRing: block ? (block.site.coordinates as number[][][])[0]! : lot.coordinates[0],
      ...(block ? {} : { treePoints: displayTrees }),
    });
    if (!data.authoredHomes?.includes(houseId)) throw new Error('The placement model did not resolve the selected authored house');
    await loadTreeKit();
    const model = buildSiteModel(data, { noContext: true, light: true, decorativeFences: false });
    const stage = createStage(undefined, model, { width: imageWidth, height: imageHeight, pixelRatio: 1, preserve: true, light: true, residential: true });
    try {
      await Promise.all([model.ready, stage.ready]);
      const homeOrigin = data.toLocal(target ? target.properties.homeOrigin as [number, number] : frame.fromFeet([0, 0]));
      const axis = data.toLocal(target ? target.properties.homeAxis as [number, number] : frame.fromFeet([1, 0]));
      const dx = (axis[0] ?? 0) - (homeOrigin[0] ?? 0), dy = (axis[1] ?? 0) - (homeOrigin[1] ?? 0);
      const len = Math.hypot(dx, dy), ux = dx / len, uy = dy / len;
      const xc = (x + w / 2) * 0.3048, yc = (y + d / 2) * 0.3048;
      const center = [(homeOrigin[0] ?? 0) + ux * xc - uy * yc, (homeOrigin[1] ?? 0) + uy * xc + ux * yc];
      const cx = center[0] ?? 0, cy = center[1] ?? 0, mz = roofHeight(home) * 0.3048;
      const modelPoints = data.slabs.filter(s => s.id === houseId && !s.approach).flatMap(s =>
        s.polygon.flatMap(r => r.flatMap(([x = 0, y = 0, z = 0]) => [new THREE.Vector3(x, z, -y), new THREE.Vector3(x, z + s.elevation, -y)])),
      );
      for (const face of [...data.roofs, ...data.windows]) {
        if (face.id === houseId) for (const [x = 0, y = 0, z = 0] of face.polygon) modelPoints.push(new THREE.Vector3(x, z, -y));
      }
      const projected = new THREE.Vector3();
      const pictures: Record<string, string> = {};
      for (const [shot, az] of (lanesProof ? [['front', 6], ['rear', 180]] : [['front', suburbanProof ? 12 : 31], ['rear', suburbanProof ? 192 : 213]]) as Array<['front'|'rear', number]>) {
        const theta = az * Math.PI / 180, u = Math.sin(theta), v = Math.cos(theta);
        const sx = ux * u + uy * v, sy = ux * v - uy * u;
        const alleyShot = lanesProof && shot === 'rear';
        const camera = new THREE.PerspectiveCamera(alleyShot ? 82 : 34, imageWidth / imageHeight, 0.3, 1800);
        const radius = Math.hypot(w, d) * 0.1524;
        let distance = alleyShot ? d * 0.1524 + 6.25 : Math.max(16, radius * 2.33, mz * 3.05);
        for (let attempt = 0; ; attempt++) {
          camera.position.set(cx + sx * distance, alleyShot ? 2.45 : Math.max(2.0, mz * 0.31), -cy + sy * distance);
          const lookAhead = alleyShot ? d * 0.1524 : 0;
          camera.lookAt(cx + sx * lookAhead, mz * (alleyShot ? 0.35 : 0.48), -cy + sy * lookAhead);
          camera.updateMatrixWorld();
          const fits = modelPoints.every(point => {
            projected.copy(point).project(camera);
            return Math.abs(projected.x) < 0.92 && Math.abs(projected.y) < 0.88 && Math.abs(projected.z) < 1;
          });
          if (alleyShot || fits) break;
          if (attempt > 15) throw new Error('Unable to frame the full house: ' + id);
          distance *= 1.09;
        }
        stage.setSun([sx * 0.58 - sy * 0.52, -sy * 0.58 - sx * 0.52, 0.62]);
        stage.invalidateShadows();
        stage.render(camera);
        pictures[shot] = stage.renderer.domElement.toDataURL('image/webp', 0.88);
      }
      return { pictures, assemblySlabs: data.slabs.filter(s => s.id === houseId).length, floors: home.levels.length,
        fingerprint: authoredHomeModelFingerprint(home), revision: authoredHomeRevision(home), width: imageWidth, height: imageHeight };
    } finally {
      stage.dispose();
      model.dispose();
      stage.renderer.forceContextLoss();
    }
  },
});
