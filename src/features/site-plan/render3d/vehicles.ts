import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { CarSpot } from './cars';
import { vehicleGlass } from './textures';

interface VehiclePart {
  geometry: THREE.BufferGeometry;
  material: THREE.MeshStandardMaterial;
  paint: boolean;
  glass: boolean;
}

export interface Vehicle {
  parts: VehiclePart[];
  width: number;
  length: number;
}

const sources = { sedan: 'sedan-v2.glb', suv: 'suv-v2.glb' };
type Style = keyof typeof sources;
const models = new Map<Style, Promise<Vehicle>>();
// The fleet assets point −X in glTF, Y up. Rotate to site +X nose, Z up.
const toModel = new THREE.Matrix4().set(-1, 0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 1);

function vehicle(style: Style): Promise<Vehicle> {
  const cached = models.get(style);
  if (cached) return cached;
  const download = new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/site/${sources[style]}`).then(({ scene }) => {
    scene.updateMatrixWorld(true);
    const bounds = new THREE.Box3();
    const buckets = new Map<THREE.MeshStandardMaterial, THREE.BufferGeometry[]>();
    const imported = new Set<THREE.BufferGeometry>();
    scene.traverse(node => {
      const mesh = node as THREE.Mesh;
      if (!mesh.isMesh || Array.isArray(mesh.material) || !(mesh.material as THREE.MeshStandardMaterial).isMeshStandardMaterial) return;
      imported.add(mesh.geometry);
      const shape = mesh.geometry.clone();
      shape.applyMatrix4(mesh.matrixWorld).applyMatrix4(toModel);
      for (const attribute of Object.keys(shape.attributes)) {
        if (attribute !== 'position' && attribute !== 'normal') shape.deleteAttribute(attribute);
      }
      shape.computeBoundingBox();
      if (shape.boundingBox) bounds.union(shape.boundingBox);
      const material = mesh.material as THREE.MeshStandardMaterial;
      const parts = buckets.get(material) ?? [];
      parts.push(shape);
      buckets.set(material, parts);
    });
    imported.forEach(geometry => geometry.dispose());
    const centre = bounds.getCenter(new THREE.Vector3());
    const size = bounds.getSize(new THREE.Vector3());
    const parts = [...buckets].flatMap(([material, shapes]) => {
      const geometry = mergeGeometries(shapes);
      shapes.forEach(shape => shape.dispose());
      if (!geometry) return [];
      geometry.translate(-centre.x, -centre.y, -bounds.min.z);
      const paint = material.name === 'paint';
      const glass = material.name.startsWith('glass');
      if (paint) {
        material.color.set(0xffffff);
        material.roughness = 0.32;
        material.metalness = 0.22;
      } else if (material.name.startsWith('rubber')) {
        material.color.set(0x242527);
        material.roughness = 0.91;
        material.metalness = 0;
      }
      // Cabin glass uses the shared MF clear-glazing treatment (Fresnel + HDR), not opaque paint.
      if (glass) material.dispose();
      return [{ geometry, material: glass ? vehicleGlass() : material, paint, glass }];
    });
    if (!parts.length || size.x <= 0 || size.y <= 0) throw new Error(`Invalid ${style} model`);
    return { parts, length: size.x, width: size.y };
  }).catch(err => { models.delete(style); throw err; });
  models.set(style, download);
  return download;
}

export function vehicleFits(spot: CarSpot, model: Pick<Vehicle, 'width' | 'length'>): boolean {
  return model.length <= spot.length + 0.001 && model.width <= spot.width + 0.001;
}

export function vehicleTransform(spot: CarSpot): THREE.Matrix4 {
  return new THREE.Matrix4().makeTranslation(spot.x, spot.y, spot.z)
    .multiply(new THREE.Matrix4().makeRotationZ(spot.heading))
    .multiply(new THREE.Matrix4().makeRotationY(-Math.atan(spot.pitch ?? 0)))
    .multiply(new THREE.Matrix4().makeRotationX(Math.atan(spot.roll ?? 0)));
}

// Under-body bounce occlusion for the interactive view. The offline GLB
// exporter omits this non-PBR mesh; Cycles casts its own contact shadows.
let contact: THREE.MeshBasicMaterial | null = null;
function shadowMaterial(): THREE.MeshBasicMaterial {
  if (contact) return contact;
  const size = 32, data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = Math.abs((x + 0.5) * 2 / size - 1), v = Math.abs((y + 0.5) * 2 / size - 1);
    const a = Math.max(0, 1 - u ** 4 - v ** 4);
    const p = (y * size + x) * 4;
    data[p] = data[p + 1] = data[p + 2] = 255;
    data[p + 3] = Math.round(a ** 1.5 * 255);
  }
  const map = new THREE.DataTexture(data, size, size);
  map.minFilter = map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  contact = new THREE.MeshBasicMaterial({ map, color: 0x191a18, opacity: 0.33,
    depthWrite: false, transparent: true, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
  return contact;
}

/** Keep the assets at native scale. A narrow space or a failed asset gets no placeholder. */
export async function parkedVehicles(spots: CarSpot[]): Promise<THREE.Group> {
  const group = new THREE.Group();
  const styles: Style[] = ['sedan', 'suv'];
  const loaded = await Promise.allSettled(styles.map(vehicle));
  const bins = styles.flatMap((style, i) => {
    const result = loaded[i];
    return result?.status === 'fulfilled' ? [{ style, model: result.value, places: [] as CarSpot[] }] : [];
  });
  for (const spot of spots) {
    const preferred = spot.seed % 5 < 3 ? 'sedan' : 'suv';
    const bin = bins.find(b => b.style === preferred && vehicleFits(spot, b.model))
      ?? bins.find(b => vehicleFits(spot, b.model));
    bin?.places.push(spot);
  }
  for (const { style, model, places } of bins) {
    if (!places.length) continue;
    const transforms = places.map(vehicleTransform);
    const shadowGeometry = new THREE.PlaneGeometry(model.length * 1.03, model.width * 1.03);
    shadowGeometry.translate(0, 0, 0.008);
    const shadow = new THREE.InstancedMesh(shadowGeometry, shadowMaterial(), places.length);
    transforms.forEach((transform, i) => shadow.setMatrixAt(i, transform));
    shadow.name = 'vehicle-contact';
    shadow.userData.noOcclusion = true;
    shadow.computeBoundingSphere();
    group.add(shadow);
    for (const [partIndex, part] of model.parts.entries()) {
      const mesh = new THREE.InstancedMesh(part.geometry.clone(), part.material, places.length);
      // `-glass` in the part id lets the offline worker apply the same thin-glass Fresnel as building glazing.
      mesh.userData = { partId: `${style}-${part.glass ? 'glass' : partIndex}`, spots: places.map(spot => spot.seed) };
      transforms.forEach((transform, i) => mesh.setMatrixAt(i, transform));
      if (part.paint) places.forEach((spot, i) => mesh.setColorAt(i, new THREE.Color().setRGB(
        (spot.color[0] ?? 128) / 255, (spot.color[1] ?? 128) / 255, (spot.color[2] ?? 128) / 255, THREE.SRGBColorSpace,
      )));
      mesh.castShadow = !part.glass;
      mesh.receiveShadow = true;
      if (part.glass) mesh.renderOrder = 2;
      mesh.computeBoundingSphere();
      group.add(mesh);
    }
  }
  group.userData.occupancy = new Set(bins.flatMap(bin => bin.places.map(spot => spot.seed)));
  group.name = 'parked-vehicles';
  return group;
}
