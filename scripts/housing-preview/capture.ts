import * as THREE from 'three';
import { HOME_DESIGNS, findHome } from '../../src/features/site-plan/housing/originalDesigns';
import { buildDrawingScene } from '../../src/features/site-plan/scene/buildScene';
import { buildRenderJob, cameraFromLiveView, withLiveViewCamera, type JobCamera } from '../../src/features/site-plan/render3d/exportJob';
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
import { envelopeFixture } from './envelopeFixture';
import { pilotFixtures, pilotSite } from './photorealPilot';
import { catalogFrontFinish, catalogGround, catalogSurfaces } from './catalogGround';
import { SUBURBAN_DESIGN_IDS } from '../../src/features/site-plan/housing/suburbanDesigns';

const infillStudies: Readonly<Record<string, string>> = {
  'brittany-court': 'tn-court-cottage-v1',
  'brittany-lantern': 'tn-lantern-narrow-v1',
};
function suburbanSite(id: string) {
  const { elements } = sfV1ToElements(brittany.plan as unknown as SfV1Response);
  const site = brittany.siteBoundary as Element['geometry'];
  const infill = infillStudies[id];
  const placed = commitConceptBatch(infill
    ? [{ houseId: 'sfv1-pad-1', designId: infill }]
    : [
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
  async captureHomeModel(id: string, offline = false) {
    const trace = (message: string) => { if (new URLSearchParams(location.search).has('trace')) console.info('[housing-capture]', id, message); };
    trace('building display fixture');
    const pairProof = id === 'lanes-ag';
    const lanesProof = pairProof || /^lot-(37|38|39|40|41|42|43|44|45|46|47|48|49|53|55|56)$/.test(id);
    const suburbanProof = /^brittany-(1|11)$/.test(id) || !!infillStudies[id];
    const pilot = id.startsWith('envelope-') ? envelopeFixture(id.slice('envelope-'.length))
      : Object.prototype.hasOwnProperty.call(pilotFixtures, id) ? pilotSite(id as keyof typeof pilotFixtures) : null;
    const placed = lanesProof || suburbanProof || !!pilot;
    const imageWidth = placed ? 3840 : 1920, imageHeight = placed ? 2160 : 1080;
    const block = pilot ?? (lanesProof ? buildLanesBlock(blockInput as unknown as LanesBlockData) : suburbanProof ? suburbanSite(id) : null);
    const target = block?.elements.find(e => e.id === (pilot?.targetId ?? (lanesProof ? 'lanes-house-' + (pairProof ? '56' : id.slice(4)) : 'sfv1-pad-' + (infillStudies[id] ? '1' : id.slice(9)))));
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
    const doors = doorAnchors(home);
    const frontGarage = doors.find(a => a.kind === 'garage' && a.face === 'front');
    // Put a front-load garage's driveway in the foreground, not at the far cropped edge.
    const frontAz = home.exteriorDetail?.depthFinish && frontGarage && frontGarage.point[0] < x + w / 2 - 1 ? -28 : 31;
    const catalogFrontAz = home.exteriorDetail?.pilot === 'court' ? 65 : home.bStreetPhoto ? 5 : home.bFrontDetail ? -31 : home.lanesPhotoFacade ? 11 : frontAz;
    // These two rear angles had foreground landscape masking the authored house.
    const clearRear = !block && (id === 'tn-crossfield-v1' || id === 'tn-lantern-narrow-v1');
    const catalogAz = catalogFrontAz * Math.PI / 180;
    const acrossX = Math.cos(catalogAz), acrossY = Math.sin(catalogAz);
    const silhouetteHalf = (w * Math.abs(acrossX) + d * Math.abs(acrossY)) / 2;
    const displayTrees = [[-1, 24, 0, 3], [1, 23, 0, 3.4], [-1, 35, -27, 3.4],
      [1, 38, 26, 4], [-1, 52, 39, 4.3], [1, 54, -44, 4.3]].map(([side, margin, depth, radiusM]) => {
      const across = side! * (silhouetteHalf + margin! + (clearRear ? 42 : 0));
      return { at: frame.fromFeet([
        x + w / 2 + across * acrossX - depth! * acrossY,
        y + d / 2 + across * acrossY + depth! * acrossX,
      ]), radiusM: radiusM! };
    });
    // A broken, layered tree line, kept well behind either catalog camera.
    // Recorded site proofs retain only their own inferred or recorded context.
    for (const sign of [-1, 1]) for (let i = 0; i < 6; i++) {
      const across = (i - 2.5) * 49 + 9 * Math.sin(i * 2.87 + sign);
      const depth = sign * (133 + 55 * (0.5 + 0.5 * Math.cos(i * 2.13 + sign)) + d / 2);
      displayTrees.push({
        at: frame.fromFeet([x + w / 2 + across * acrossX - depth * acrossY, y + d / 2 + across * acrossY + depth * acrossX]),
        radiusM: 4.2 + 3.0 * (0.5 + 0.5 * Math.sin(i * 3.42 + sign)),
      });
    }
    const profile = home.exteriorDetail?.pilot;
    const garageWing = profile === 'court' ? home.volumes.find(v => v.rect[0] + v.rect[2] === x + w)?.rect : undefined;
    const display = catalogGround([x, y, w, d], doors, {
      cottagePad: profile === 'cottage' || (!!home.exteriorDetail?.envelopeFinish && home.parking === 'pad'),
      ...(garageWing ? { motorCourt: [x + w, garageWing[1], 28, garageWing[3]] } : {}),
    });
    const streets = display.streets.map(({ face, rect }) =>
      element('display-road-' + face, 'road', 'Illustrative ' + face + ' street', rectangle(...rect)));
    const routes = display.paths.map(({ kind, rect }, i) =>
      element('display-arrival-' + i, 'circulation', kind === 'driveway' ? 'Driveway' : 'Walk', rectangle(...rect), { kind }));
    const elements = block?.elements ?? [house, element('display-lot', 'other', 'Lot 1', lot), ...streets, ...routes];
    const parcelGeometry = block?.site ?? lot;
    const data = buildMassingData(elements, {
      parcelRing: (parcelGeometry.coordinates as number[][][])[0]!,
      reviewHomeIds: new Set([home.id, ...elements.flatMap(el =>
        typeof el.properties.housingDesignId === 'string' ? [el.properties.housingDesignId] : [])]),
      ...(block ? {} : { treePoints: displayTrees }),
    });
    if (!block) data.polygons = catalogSurfaces(data.polygons);
    if (!data.authoredHomes?.includes(houseId)) throw new Error('The placement model did not resolve the selected authored house');
    await loadTreeKit();
    const finish = catalogFrontFinish(display);
    const visualRings = (rects: typeof finish.curb) => rects.map(rect => rectangle(...rect).coordinates[0]!.map(p => data.toLocal(p)));
    const look = { ...(block ? {} : { displayStreetFinish: { curbs: visualRings(finish.curb), joints: visualRings(finish.joints) } }), noContext: true, light: true, decorativeFences: false, omitParkedCars: !block, flatDisplayGround: !block };
    const model = buildSiteModel(data, look);
    const stage = createStage(undefined, model, { width: imageWidth, height: imageHeight, pixelRatio: 1, preserve: true, light: true, residential: true });
    try {
      await Promise.all([model.ready, stage.ready]);
      trace('textures and lighting ready');
      const homeOrigin = data.toLocal(target ? target.properties.homeOrigin as [number, number] : frame.fromFeet([0, 0]));
      const axis = data.toLocal(target ? target.properties.homeAxis as [number, number] : frame.fromFeet([1, 0]));
      const dx = (axis[0] ?? 0) - (homeOrigin[0] ?? 0), dy = (axis[1] ?? 0) - (homeOrigin[1] ?? 0);
      const len = Math.hypot(dx, dy), ux = dx / len, uy = dy / len;
      const xc = (x + w / 2) * 0.3048, yc = (y + d / 2) * 0.3048;
      const center = [(homeOrigin[0] ?? 0) + ux * xc - uy * yc, (homeOrigin[1] ?? 0) + uy * xc + ux * yc];
      const mateId = pairProof ? 'lanes-house-55' : null;
      const mate = mateId && block?.elements.find(e => e.id === mateId);
      if (pairProof && (!mate || !data.authoredHomes?.includes('lanes-house-55'))) throw new Error('The adjacent G did not resolve');
      const mateOrigin = mate ? data.toLocal(mate.properties.homeOrigin as [number,number]) : null;
      const cx = (center[0] ?? 0) + (mateOrigin ? .41*((mateOrigin[0] ?? 0)-(homeOrigin[0] ?? 0)) : 0);
      const cy = (center[1] ?? 0) + (mateOrigin ? .41*((mateOrigin[1] ?? 0)-(homeOrigin[1] ?? 0)) : 0);
      const mz = roofHeight(home) * 0.3048;
      const subject = (id: string) => id === houseId || id === mateId;
      const modelPoints = data.slabs.filter(s => subject(s.id) && !s.approach).flatMap(s =>
        s.polygon.flatMap(r => r.flatMap(([x = 0, y = 0, z = 0]) => [new THREE.Vector3(x, z, -y), new THREE.Vector3(x, z + s.elevation, -y)])),
      );
      for (const face of [...data.roofs, ...data.windows]) {
        if (subject(face.id)) for (const [x = 0, y = 0, z = 0] of face.polygon) modelPoints.push(new THREE.Vector3(x, z, -y));
      }
      const projected = new THREE.Vector3();
      const pictures: Record<string, string> = {};
      const proofViews: Record<string, { camera: JobCamera; sun: [number, number, number] }> = {};
      // Include the receiving edge in fixture QA without adding a road or extending a drive.
      const routeProof = id === 'pilot-motor-court' || id === 'envelope-tn-stonegate-two-story-v1';
      const routePoints = routeProof ? elements.flatMap(e => {
        if (!e.id.startsWith(houseId + '-home-') || e.properties.kind !== 'driveway' || e.geometry.type !== 'Polygon') return [];
        return (e.geometry.coordinates as number[][][])[0]!.map(p => {
          const [a = 0, b = 0] = data.toLocal(p);
          return new THREE.Vector3(a, .06, -b);
        });
      }) : [];
      const vehicle = target?.properties.homeVehicle3857 as [number, number] | undefined;
      const garage = vehicle ? data.toLocal(vehicle) : undefined;
      if (routeProof && (!routePoints.length || !garage)) throw new Error('No placed driveway geometry for ' + id);
      const departure = garage ? new THREE.Vector3(garage[0], .06, -garage[1]) : null;
      const edge = departure && routePoints.length
        ? routePoints.reduce((a, b) => a.distanceToSquared(departure) >= b.distanceToSquared(departure) ? a : b) : null;
      const roadSide = edge && departure ? edge.clone().sub(departure).normalize().multiplyScalar(2).add(edge) : null;
      const views: Array<['front' | 'rear' | 'side' | 'arrival', number]> = lanesProof
        ? [['front', pairProof ? -34 : home.lanesPhotoFacade === 'A' || home.lanesPhotoFacade === 'G' ? -20 : home.fStreetPhoto ? 13 : 6], ['rear', 180]]
        : [['front', id === 'pilot-alley-row' ? 10 : suburbanProof ? 12 : catalogFrontAz], ['rear', id === 'pilot-alley-row' ? 185 : suburbanProof ? 192 : clearRear ? catalogFrontAz + 180 : 213]];
      if (pilot || infillStudies[id]) views.push(['side', id === 'pilot-motor-court' ? 83 : id === 'pilot-alley-row' ? -49 : -44]);
      if (routeProof) views.push(['arrival', id === 'pilot-motor-court' ? 60 : catalogFrontAz]);
      for (const [shot, az] of views) {
        const theta = az * Math.PI / 180, u = Math.sin(theta), v = Math.cos(theta);
        const sx = ux * u + uy * v, sy = ux * v - uy * u;
        const alleyShot = lanesProof && shot === 'rear';
        const depthStudy = !home.id.startsWith('tn-west-heiman-');
        const sunlight: [number, number, number] = depthStudy
          ? [sx * .32 - sy * .79, -sy * .32 - sx * .79, .56]
          : [sx * .58 - sy * .52, -sy * .58 - sx * .52, .62];
        // Frame the camera-facing parking/garage approach as well as the house.
        // This is the catalog display lot only, never a frontage or fit claim.
        const arrivalPoints = shot === 'arrival' && roadSide ? [...routePoints, roadSide]
          : !block && depthStudy ? display.paths.flatMap(p => {
          if (p.kind !== 'driveway') return [];
          const [px, py, pw, pd] = p.rect;
          const viewing = py + pd <= y + .01 ? v > .45 : py >= y + d - .01 ? v < -.45
            : px >= x + w - .01 ? u > .45 : px + pw <= x + .01 && u < -.45;
          if (!viewing) return [];
          return rectangle(...p.rect).coordinates[0]!.map(p => {
            const [a = 0, b = 0] = data.toLocal(p);
            return new THREE.Vector3(a, .06, -b);
          });
        }) : [];
        const camera = new THREE.PerspectiveCamera(alleyShot ? 82 : pairProof ? 43 : 34, imageWidth / imageHeight, 0.3, 1800);
        const radius = Math.hypot(w, d) * 0.1524;
        let distance = alleyShot ? d * 0.1524 + 6.25 : Math.max(16, radius * 2.33, mz * (pairProof ? 2.22 : 3.05));
        for (let attempt = 0; ; attempt++) {
          camera.position.set(cx + sx * distance, shot === 'arrival' ? Math.max(mz * .7, distance * .20) : alleyShot ? 2.45 : pairProof ? 1.62 : block ? Math.max(2.0, mz * 0.31) : arrivalPoints.length ? 2.95 : 1.72, -cy + sy * distance);
          const lookAhead = alleyShot ? d * 0.1524 : arrivalPoints.length ? 1.4 : 0;
          const aim = new THREE.Vector3(cx + sx * lookAhead, mz * (alleyShot ? 0.35 : arrivalPoints.length ? .42 : .48), -cy + sy * lookAhead);
          if (shot === 'arrival' && roadSide) {
            aim.x += (roadSide.x - cx) * .23;
            aim.z += (roadSide.z + cy) * .23;
          }
          camera.lookAt(aim);
          if (offline) proofViews[shot] = { camera: cameraFromLiveView(camera, aim, 3840, 2160), sun: sunlight };
          camera.updateMatrixWorld();
          const fits = modelPoints.every(point => {
            projected.copy(point).project(camera);
            return Math.abs(projected.x) < 0.92 && Math.abs(projected.y) < 0.88 && Math.abs(projected.z) < 1;
          });
          const showsApproach = arrivalPoints.every(point => {
            projected.copy(point).project(camera);
            return Math.abs(projected.x) < .96 && projected.y > -.96 && projected.z < 1;
          });
          if (alleyShot || fits && (showsApproach || (shot !== 'arrival' && attempt >= 2))) break;
          if (attempt > 15) throw new Error('Unable to frame the full house: ' + id);
          distance *= 1.09;
        }
        stage.setSun(sunlight);
        stage.invalidateShadows();
        trace('drawing ' + shot);
        stage.render(camera);
        pictures[shot] = stage.renderer.domElement.toDataURL('image/webp', 0.88);
      }
      let proof;
      if (offline) {
        const scene = buildDrawingScene({ parcelId: id, schemeId: block ? 'recorded-or-fit-study' : 'illustrative-catalog', elements, parcelGeometry });
        if (!scene) throw new Error('Cannot export a proof without its plan scene');
        trace('serializing offline scene');
        const { job, glb } = await buildRenderJob(data, scene, { style: 'housing-proof', housingProofLook: look });
        if (!job.home_models?.some(m => m.building_id === houseId && m.status === 'plan-model' && m.fingerprint === authoredHomeModelFingerprint(home)))
          throw new Error('Housing proof would export a different model');
        const mateHome = mate ? findHome(mate.properties.housingDesignId) : null;
        if (pairProof && (!mateHome || !job.home_models?.some(m => m.building_id === mateId && m.status === 'plan-model'
          && m.fingerprint === authoredHomeModelFingerprint(mateHome)))) throw new Error('The adjacent G is missing from the export');
        const jobs = Object.fromEntries(Object.entries(proofViews).map(([shot, { camera, sun }]) => {
          const bearing = (Math.atan2(sun[0], sun[1]) * 180 / Math.PI + 360) % 360;
          const altitude = Math.atan2(sun[2], Math.hypot(sun[0], sun[1])) * 180 / Math.PI;
          const matched = withLiveViewCamera(job, camera);
          return [shot, { ...matched, cameras: [camera], lighting: { ...job.lighting, sun_azimuth_deg: bearing, sun_altitude_deg: altitude } }];
        }));
        const bytes = new Uint8Array(glb);
        let binary = '';
        for (let i = 0; i < bytes.length; i += 16384) binary += String.fromCharCode(...bytes.subarray(i, i + 16384));
        proof = { glbBase64: btoa(binary), jobs };
        trace('offline scene ready');
      }
      return { pictures, proof, assemblySlabs: data.slabs.filter(s => s.id === houseId).length, floors: home.levels.length,
        fingerprint: authoredHomeModelFingerprint(home), revision: authoredHomeRevision(home), width: imageWidth, height: imageHeight };
    } finally {
      stage.dispose();
      model.dispose();
      stage.renderer.forceContextLoss();
    }
  },
});
