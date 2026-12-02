import * as THREE from 'three';
import { TilesRenderer } from '3d-tiles-renderer/three';
import { GoogleCloudAuthPlugin } from '3d-tiles-renderer/core/plugins';
import { GLTFExtensionsPlugin } from '3d-tiles-renderer/three/plugins';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';

type XY = [number, number];
const MAX_RING = 128;
const DOWN = new THREE.Vector3(0, -1, 0);

export function enuFromEcef(latDeg: number, lonDeg: number, hM: number): THREE.Matrix4 {
  const lat = THREE.MathUtils.degToRad(latDeg), lon = THREE.MathUtils.degToRad(lonDeg);
  const s = Math.sin(lat), c = Math.cos(lat), sl = Math.sin(lon), cl = Math.cos(lon);
  const e2 = 6.6943799901413165e-3, n = 6378137 / Math.sqrt(1 - e2 * s * s);
  const origin = new THREE.Vector3((n + hM) * c * cl, (n + hM) * c * sl, (n * (1 - e2) + hM) * s);
  const east = new THREE.Vector3(-sl, cl, 0);
  const north = new THREE.Vector3(-s * cl, -s * sl, c);
  const up = new THREE.Vector3(c * cl, c * sl, s);
  return new THREE.Matrix4().set(
    east.x, east.y, east.z, -east.dot(origin),
    north.x, north.y, north.z, -north.dot(origin),
    up.x, up.y, up.z, -up.dot(origin),
    0, 0, 0, 1,
  );
}

export function pointInClipRing(x: number, y: number, ring: readonly XY[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, ay] = ring[j]!, [bx, by] = ring[i]!;
    if ((ay > y) !== (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax) inside = !inside;
  }
  return inside;
}

function dist2(p: XY, a: XY, b: XY): number {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
  return (p[0] - a[0] - t * dx) ** 2 + (p[1] - a[1] - t * dy) ** 2;
}

export function clipRing(points: readonly number[][]): XY[] {
  const ring: XY[] = [];
  for (const p of points) {
    const x = p[0], y = p[1];
    if (x == null || y == null || !Number.isFinite(x) || !Number.isFinite(y)) return [];
    const last = ring[ring.length - 1];
    if (!last || dist2([x, y], last, last) > 1e-8) ring.push([x, y]);
  }
  const last = ring[ring.length - 1];
  if (ring.length > 1 && last && dist2(ring[0]!, last, last) <= 1e-8) ring.pop();
  // Only drop locally redundant points. Never take large shortcuts across a parcel or public street.
  while (ring.length > MAX_RING) {
    let best = -1, error = 0.01;
    ring.forEach((p, i) => {
      const d = dist2(p, ring[(i + ring.length - 1) % ring.length]!, ring[(i + 1) % ring.length]!);
      if (d < error) { error = d; best = i; }
    });
    if (best < 0) return [];
    ring.splice(best, 1);
  }
  const area = ring.reduce((sum, [x, y], i) => {
    const [nx, ny] = ring[(i + 1) % ring.length]!;
    return sum + x * ny - y * nx;
  }, 0);
  return Math.abs(area) > 0.1 ? ring : [];
}

export function calibrationMedian(values: readonly number[], minHits = 5): number | null {
  const good = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (good.length < minHits) return null;
  const middle = Math.floor(good.length / 2);
  return (good[middle]! + good[Math.floor((good.length - 1) / 2)]!) / 2;
}

function perimeterSamples(ring: XY[]): XY[] {
  const lengths = ring.map(([x, y], i) => {
    const [nx, ny] = ring[(i + 1) % ring.length]!;
    return Math.hypot(nx - x, ny - y);
  });
  const perimeter = lengths.reduce((a, b) => a + b, 0);
  const samples: XY[] = [];
  for (let i = 0; i < 20; i++) {
    let d = (i + 0.5) * perimeter / 20, edge = 0;
    while (edge < lengths.length - 1 && d > lengths[edge]!) d -= lengths[edge++]!;
    const [x, y] = ring[edge]!, [nx, ny] = ring[(edge + 1) % ring.length]!;
    const len = lengths[edge]!, dx = (nx - x) / len, dy = (ny - y) / len;
    const a = x + dx * d, b = y + dy * d;
    const side = pointInClipRing(a - dy * 0.25, b + dx * 0.25, ring) ? -1 : 1;
    const sample: XY = [a - dy * 2 * side, b + dx * 2 * side];
    if (!pointInClipRing(...sample, ring)) samples.push(sample);
  }
  return samples;
}

export function patchTileCutout(material: THREE.Material, ring: XY[]): void {
  const previous = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  const vectors = ring.map(([x, y]) => new THREE.Vector2(x, y));
  const xs = ring.map(p => p[0]), ys = ring.map(p => p[1]);
  const bounds = new THREE.Vector4(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys));
  material.customProgramCacheKey = () => key + '|pp-google-parcel-' + ring.length;
  material.onBeforeCompile = function (shader, renderer) {
    previous.call(this, shader, renderer);
    shader.uniforms.ppParcel = { value: vectors };
    shader.uniforms.ppParcelBounds = { value: bounds };
    shader.vertexShader = 'varying vec2 ppSite;\n' + shader.vertexShader.replace('#include <project_vertex>', `
      #include <project_vertex>
      vec3 ppWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
      ppSite = vec2(ppWorld.x, -ppWorld.z);
    `);
    shader.fragmentShader = `
      varying vec2 ppSite;
      uniform vec2 ppParcel[${ring.length}];
      uniform vec4 ppParcelBounds;
      bool ppInside(vec2 p) {
        if (any(lessThan(p, ppParcelBounds.xy)) || any(greaterThan(p, ppParcelBounds.zw))) return false;
        bool inside = false;
        vec2 a = ppParcel[${ring.length - 1}];
        for (int i = 0; i < ${ring.length}; i++) {
          vec2 b = ppParcel[i];
          if ((a.y > p.y) != (b.y > p.y)) {
            if (p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x) inside = !inside;
          }
          a = b;
        }
        return inside;
      }
    ` + shader.fragmentShader.replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nif (ppInside(ppSite)) discard;');
  };
}

export function createGoogleTiles(options: {
  key: string;
  lat: number;
  lon: number;
  ring: XY[];
  surveyZeroFt: number | undefined;
  groundAt: (x: number, y: number) => number;
  request: () => void;
  ready: (attribution: string) => void;
  fail: (reason: string) => void;
}) {
  const { key, lat, lon, ring, groundAt, surveyZeroFt, request, ready, fail } = options;
  const tiles = new TilesRenderer();
  const decoder = new DRACOLoader().setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.7/');
  tiles.registerPlugin(new GoogleCloudAuthPlugin({ apiToken: key, autoRefreshToken: true }));
  tiles.registerPlugin(new GLTFExtensionsPlugin({ dracoLoader: decoder, autoDispose: false }));
  tiles.fetchOptions = { cache: 'no-store' };
  const root = new THREE.Group();
  root.name = 'google-3d-surroundings';
  root.visible = false;
  const stageFromEnu = new THREE.Matrix4().makeRotationX(-Math.PI / 2);
  // In Nashville the ellipsoidal height is roughly NAVD88 minus 30 m. Actual
  // visual seating is refined in memory below; none of this goes into grading.
  const initial = surveyZeroFt == null ? 0 : surveyZeroFt * 0.3048 - 30;
  tiles.group.matrix.copy(stageFromEnu.multiply(enuFromEcef(lat, lon, initial)));
  tiles.group.matrixAutoUpdate = false;
  tiles.group.matrixWorldNeedsUpdate = true;
  root.add(tiles.group);
  const patched = new WeakSet<THREE.Material>();
  const ray = new THREE.Raycaster();
  const samples = perimeterSamples(ring);
  // A separate downward camera resolves the parcel perimeter when the live
  // view starts at street level, or is below the mesh before alignment.
  const calibrationCamera = new THREE.PerspectiveCamera(42, 1, 1, 8000);
  const cx = ring.reduce((sum, p) => sum + p[0], 0) / ring.length;
  const cy = ring.reduce((sum, p) => sum + p[1], 0) / ring.length;
  const radius = Math.max(30, ...ring.map(([x, y]) => Math.hypot(x - cx, y - cy)));
  const eye = surveyZeroFt == null ? Math.max(1850, radius * 3) : Math.max(200, radius * 3);
  calibrationCamera.position.set(cx, eye, -cy);
  calibrationCamera.up.set(0, 0, -1);
  calibrationCamera.lookAt(cx, 0, -cy);
  calibrationCamera.updateMatrixWorld();
  tiles.setCamera(calibrationCamera);
  tiles.setResolution(calibrationCamera, 1100, 1100);
  const start = performance.now();
  let camera: THREE.PerspectiveCamera | undefined;
  let calibrated = false, visible = false, dirty = true, lastCredits: string | undefined;
  let lastCal = -Infinity;
  const timeout = setTimeout(() => { if (!visible || !calibrated) fail('Could not align Google 3D with the parcel.'); }, 22000);

  tiles.addEventListener('load-model', ({ scene }) => {
    scene.traverse(node => {
      if (!(node instanceof THREE.Mesh)) return;
      for (const mat of Array.isArray(node.material) ? node.material : [node.material]) {
        if (patched.has(mat)) continue;
        patched.add(mat);
        patchTileCutout(mat, ring);
      }
    });
    request();
  });
  tiles.addEventListener('needs-update', request);
  tiles.addEventListener('tile-visibility-change', () => { dirty = true; request(); });
  tiles.addEventListener('tiles-load-end', () => { dirty = true; request(); });
  tiles.addEventListener('load-error', ({ tile, error }) => {
    // Do not pass raw error text or a URL to the UI since it can carry credentials.
    const status = error.message.match(/\b(400|401|403|429)\b/)?.[1];
    if (!tile || (status && !visible)) fail(status === '429'
      ? 'Google 3D quota was exceeded.'
      : status ? 'Google denied the tiles request. Check the API key, allowed referrers, API and billing.'
        : 'Google 3D tiles could not be opened.');
  });

  return {
    group: root,
    update(view: THREE.PerspectiveCamera, renderer: THREE.WebGLRenderer, moving: boolean) {
      if (camera !== view) {
        if (camera) tiles.deleteCamera(camera);
        camera = view;
        tiles.setCamera(view);
      }
      tiles.errorTarget = !calibrated ? 8 : moving ? 26 : 16;
      view.updateMatrixWorld();
      root.updateMatrixWorld();
      tiles.setResolutionFromRenderer(view, renderer);
      tiles.update();
      if (!dirty || !tiles.visibleTiles.size) return;
      const now = performance.now();
      if (!calibrated && now - lastCal > 250) {
        lastCal = now;
        root.updateMatrixWorld(true);
        const hits: number[] = [];
        for (const [x, y] of samples) {
          ray.set(new THREE.Vector3(x, (surveyZeroFt == null ? 1800 : 260), -y), DOWN);
          ray.far = surveyZeroFt == null ? 3000 : 520;
          const hit = ray.intersectObject(tiles.group, false)[0];
          if (hit) hits.push(groundAt(x, y) - hit.point.y);
        }
        const dz = calibrationMedian(hits);
        if (dz != null && (surveyZeroFt == null || Math.abs(dz) < 100) && (tiles.loadProgress > 0.88 || now - start > 5000)) {
          tiles.group.matrix.elements[13]! += dz;
          tiles.group.matrixWorldNeedsUpdate = true;
          calibrated = true;
        } else if (surveyZeroFt != null && now - start > 12000) {
          // A steep or occluded edge may not yield valid hits. Keep a surveyed parcel
          // on its datum rather than jumping to a single tile hit.
          calibrated = true;
        } else {
          request();
          return;
        }
      }
      if (!calibrated) { request(); return; }
      if (!visible) tiles.deleteCamera(calibrationCamera);
      visible = true;
      root.visible = true;
      dirty = false;
      clearTimeout(timeout);
      const credits = tiles.getAttributions().filter(a => a.type === 'string' && typeof a.value === 'string')
        .flatMap(a => (a.value as string).split(';')).map(a => a.trim()).filter(Boolean);
      const line = [...new Set(credits)].sort().join(' · ');
      if (line !== lastCredits) { lastCredits = line; ready(line); }
    },
    dispose() {
      clearTimeout(timeout);
      root.removeFromParent();
      tiles.dispose();
      decoder.dispose();
    },
  };
}

