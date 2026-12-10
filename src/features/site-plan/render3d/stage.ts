// The stage a site model is lit and photographed on: a physical sky, a sun
// that casts soft shadows, light from the sky itself, ambient occlusion where
// things meet, and a film-like tone curve.
import * as THREE from 'three';
import { fitDepthRange, SCENE_TOP_MARGIN_M } from './depthRange';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { buildOrRelease, disposeChain } from './composerLifecycle';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import type { RenderDiagnostics } from './renderDiagnostics';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import siteAssets from './siteAssets.json';
import { motionBuffer } from './interactionBudget';
import { stillVerticalFov, UHD_STILL } from './nativeStill';

// The last touch, after the tone curve: a little more contrast and colour,
// warm lights against cool shadows, and the corners let fall away.
const GRADE = {
  uniforms: { tDiffuse: { value: null }, amount: { value: 1 }, vignette: { value: 0.32 } },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float amount; uniform float vignette; varying vec2 vUv;
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      vec3 g = c.rgb;
      float l = dot(g, vec3(0.2126, 0.7152, 0.0722));
      g = mix(vec3(l), g, 1.0 + 0.06 * amount);                       // saturation
      g = mix(g, g * g * (3.0 - 2.0 * g), 0.28 * amount);             // a soft S curve
      g += (vec3(0.018, 0.008, -0.02) * smoothstep(0.45, 1.0, l) + vec3(-0.012, 0.0, 0.02) * (1.0 - smoothstep(0.0, 0.45, l))) * amount;
      vec2 d = vUv - 0.5;
      g *= 1.0 - vignette * smoothstep(0.25, 0.95, dot(d, d) * 2.2);
      gl_FragColor = vec4(clamp(g, 0.0, 1.0), c.a);
    }`,
};
import type { SiteModel } from './siteScene';

export interface Stage {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  ready: Promise<void>;
  /** Point the sun: a unit vector from the ground toward it, model axes (x east, y north, z up). */
  setSun(toSun: [number, number, number]): void;
  invalidateShadows(): void;
  setSize(width: number, height: number): void;
  render(camera: THREE.Camera, moving?: boolean): void;
  /** Re-render this scene at native UHD without upscaling the viewport. */
  capture4k(camera: THREE.PerspectiveCamera): Promise<Blob>;
  /** What is being drawn and how (renderDiagnostics): sizes, attachments, passes, color path, the last mode. */
  diagnostics(): Omit<RenderDiagnostics, 'frames'>;
  /** The moving pass: straight to the canvas, or through the settled pass's output chain without occlusion. */
  setMovingPath(path: 'direct' | 'composer'): void;
  /** True while the contact shadows are still fading in after the camera stopped: draw another frame. */
  settling(): boolean;
  dispose(): void;
}

export interface StageOptions {
  width: number;
  height: number;
  pixelRatio?: number;
  /** Keep the drawing buffer, so the canvas can be saved as a picture. */
  preserve?: boolean;
  /** A plain pale ground and sky, for a plan seen from straight above. */
  studio?: boolean;
  /** Ambient occlusion. On unless the device cannot. */
  occlusion?: boolean;
  /** A lighter stage for a device that draws on its processor: a smaller shadow map and no ambient occlusion. */
  light?: boolean;
  residential?: boolean;
  /** Fit the camera's near plane to its height above the scene on every frame (depthRange.ts). Off where other things
   *  are drawn above the model (Google's 3D tiles). */
  depthFit?: boolean;
  /** Interactive large-site viewport only. Wait for idle before uploading the sky probe. */
  waitForCameraIdle?: () => Promise<boolean>;
}

export function createStage(canvas: HTMLCanvasElement | undefined, model: SiteModel, opts: StageOptions): Stage {
  const progressive = !!opts.waitForCameraIdle;
  const renderer = new THREE.WebGLRenderer({ ...(canvas ? { canvas } : {}), antialias: true, preserveDrawingBuffer: !!opts.preserve, powerPreference: 'high-performance' });
  // Only the interactive viewport is scaled. Export stages and native captures retain their own resolution.
  const fullRatio = opts.pixelRatio ?? Math.min(progressive && opts.light ? 1 : 2, window.devicePixelRatio || 1);
  renderer.setPixelRatio(fullRatio);
  renderer.setSize(opts.width, opts.height, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = opts.studio ? THREE.ACESFilmicToneMapping : THREE.NeutralToneMapping;
  renderer.toneMappingExposure = opts.studio ? 0.8 : 0.99;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;

  const scene = new THREE.Scene();
  scene.add(model.root);
  const E = model.extent;
  // the highest thing drawn, for the near plane (depthRange.ts)
  const sceneTop = opts.depthFit ? new THREE.Box3().setFromObject(model.root).max.y + SCENE_TOP_MARGIN_M : NaN;

  const sky = new Sky();
  sky.scale.setScalar(20000);
  const u = sky.material.uniforms as Record<string, { value: unknown }>;
  (u.turbidity as { value: number }).value = 3.2;
  (u.rayleigh as { value: number }).value = 2.1;
  (u.mieCoefficient as { value: number }).value = 0.003;
  (u.mieDirectionalG as { value: number }).value = 0.8;
  // What the camera sees of the sky: a dome with a blue that deepens overhead,
  // a pale haze at the horizon, a warm glow round the sun and drifting cloud.
  // (The physical sky above only lights the model; shown through the tone
  // curve it burns out to white.)
  const skyUniforms = { sunDir: { value: new THREE.Vector3(0.4, 0.5, 0.3) } };
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(E * 36, 48, 24),
    new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false, uniforms: skyUniforms,
      vertexShader: 'varying vec3 vDir; void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `
        uniform vec3 sunDir; varying vec3 vDir;
        float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y); }
        float fbm(vec2 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 6; i++) { s += a * noise(p); p = p * 2.03 + vec2(17.3, 9.1); a *= 0.5; } return s; }
        void main() {
          vec3 d = normalize(vDir);
          float h = max(d.y, 0.0);
          vec3 zenith = vec3(0.07, 0.22, 0.56), mid = vec3(0.24, 0.46, 0.80), horizon = vec3(0.66, 0.76, 0.84);
          vec3 sky = mix(horizon, mid, smoothstep(0.0, 0.2, h));
          sky = mix(sky, zenith, smoothstep(0.16, 0.85, h));
          float sd = max(dot(d, normalize(sunDir)), 0.0);
          sky += vec3(1.0, 0.62, 0.3) * (pow(sd, 5.0) * 0.16 + pow(sd, 48.0) * 0.35);
          vec2 uv = d.xz / (d.y + 0.14);
          float c = fbm(uv * 1.15 + vec2(3.1, 1.7));
          float c2 = fbm(uv * 3.3 - vec2(1.3, 4.2));
          float cover = smoothstep(0.5, 0.74, c * 0.78 + c2 * 0.3) * smoothstep(0.015, 0.11, d.y);
          float under = smoothstep(0.35, 0.85, fbm(uv * 2.1 + 0.4));
          vec3 cloud = mix(vec3(0.92, 0.91, 0.89), vec3(0.5, 0.55, 0.63), under * 0.55);
          cloud += vec3(1.0, 0.72, 0.42) * pow(sd, 3.0) * 0.2;
          vec3 col = mix(sky, cloud, cover * 0.9);
          col = mix(col, horizon, smoothstep(0.09, 0.0, d.y) * 0.8);
          gl_FragColor = vec4(col, 1.0);
        }`,
    }),
  );
  if (!opts.studio) scene.add(dome);
  else scene.background = new THREE.Color(0xe9ebe2);
  if (!opts.studio) scene.fog = new THREE.Fog(new THREE.Color().setRGB(0.66, 0.76, 0.84), E * 3.5, E * 22);

  const hemi = new THREE.HemisphereLight(0xdbe8f7, opts.studio ? 0x9a9c86 : 0xb3a896, opts.studio ? 1.0 : 0.85);
  const sun = new THREE.DirectionalLight(0xfff1dd, opts.studio ? 4.2 : 4.6);
  sun.castShadow = true;
  const shadowSize = opts.light ? (progressive ? 1024 : 2048) : 4096;
  sun.shadow.mapSize.set(shadowSize, shadowSize);
  const focus = opts.studio ? { x: 0, y: 0, radius: E } : model.built;
  // A single house does not need its shadow texels spread across a whole subdivision.
  const closeResidential = !!opts.residential && !opts.studio && focus.radius < 32;
  const span = opts.studio ? E * 1.9 : Math.max(closeResidential ? 18 : 38, focus.radius * 1.45);
  const cam = sun.shadow.camera;
  cam.left = -span; cam.right = span; cam.top = span; cam.bottom = -span;
  cam.near = 1; cam.far = E * 12;
  sun.shadow.bias = opts.studio ? -0.0005 : -0.00018;
  sun.shadow.normalBias = opts.studio ? 0.06 : closeResidential ? 0.014 : 0.028;
  sun.shadow.radius = 5;
  sun.shadow.blurSamples = 16;
  scene.add(hemi, sun, sun.target);

  // the sky lights the model too: its own picture, blurred, as the environment
  const pmrem = new THREE.PMREMGenerator(renderer);
  let env: THREE.WebGLRenderTarget | null = null;
  let daylight: THREE.DataTexture | null = null;
  let disposed = false;
  const skyOnly = new THREE.Scene();
  const direction = new THREE.Vector3(0.4, 0.5, 0.3).normalize();
  const lightScene = () => {
    const lift = Math.min(1, direction.y / 0.6);
    sun.color.setRGB(1, 0.86 + 0.1 * lift, 0.7 + 0.22 * lift);
    const residential = opts.residential && !opts.studio;
    sun.intensity = (opts.studio ? 4.2 : daylight ? residential ? 3.75 : 3.25 : 4.6) * (0.6 + 0.4 * lift);
    hemi.intensity = opts.studio ? 1 : daylight ? residential ? 0.36 : 0.50 : 0.85;
    scene.environmentIntensity = opts.studio ? 0.55 : daylight ? residential ? 0.78 : 0.88 : 0.76;
    renderer.toneMappingExposure = opts.studio ? 0.8 : daylight ? residential ? 1.02 : 1.13 : 0.99;
    if (!daylight) return;
    // The sky probe has its solar hotspot capped. The one directional light
    // drives shadows at the study time. A low sun dims the sky.
    scene.backgroundIntensity = 0.8 + 0.5 * lift;
    scene.environmentIntensity *= 0.65 + 0.35 * lift;
  };
  const setSun = (toSun: [number, number, number]) => {
    const started = performance.now();
    // model (x east, y north, z up) to stage (x east, y up, z south)
    const d = direction.set(toSun[0], toSun[2], -toSun[1]).normalize();
    if (d.y < 0.03) d.y = 0.03;
    (u.sunPosition as { value: THREE.Vector3 }).value.copy(d);
    skyUniforms.sunDir.value.copy(d);
    sun.target.position.set(focus.x, 0, -focus.y);
    sun.position.copy(sun.target.position).addScaledVector(d, E * 6);
    renderer.shadowMap.needsUpdate = true;
    lightScene();
    if (!daylight && !progressive) setProceduralEnvironment();
    if ((window as unknown as { __renderDebug?: boolean }).__renderDebug) console.info(`[time] sun and sky light set in ${Math.round(performance.now() - started)} ms`);
  };
  const setProceduralEnvironment = () => {
    env?.dispose();
    skyOnly.add(sky);
    env = pmrem.fromScene(skyOnly, 0.02);
    scene.environment = env.texture;
  };
  const ready = opts.studio ? Promise.resolve() : new RGBELoader().loadAsync(`/textures/site/${siteAssets.sky.file}`).then(async texture => {
    if (disposed || (opts.waitForCameraIdle && !(await opts.waitForCameraIdle())) || disposed) {
      texture.dispose();
      return;
    }
    try {
      texture.mapping = THREE.EquirectangularReflectionMapping;
      const next = pmrem.fromEquirectangular(texture);
      env?.dispose();
      env = next;
      daylight = texture;
      scene.background = texture;
      scene.environment = next.texture;
      scene.remove(dome);
      lightScene();
    } catch (err) {
      texture.dispose();
      throw err;
    }
  }).catch(async err => {
    console.warn('[render] photographed daylight could not load.', err);
    if (opts.waitForCameraIdle && !disposed && await opts.waitForCameraIdle() && !disposed) {
      try { setProceduralEnvironment(); } catch (fallback) { console.warn('[render] procedural lighting unavailable.', fallback); }
    }
  });

  let composer: EffectComposer | null = null;
  let renderPass: RenderPass | null = null;
  let ao: GTAOPass | null = null;
  // the moving pass's own chain (no occlusion), built with the settled one when the moving path is 'composer'
  let motion: EffectComposer | null = null;
  let motionPass: RenderPass | null = null;
  // measured 11-29 (1710 Meharry, same pose): straight to the canvas the moving frame was 2.5 luma brighter than the settled
  // one (mean difference 3.42/255, 8.2% of pixels); through the same output and grade it is 1.99. The rest is the occlusion,
  // which now fades in over a few frames instead of snapping on.
  let movingPath: 'direct' | 'composer' = 'composer';
  // one try per stage: a device that cannot build the chain is not asked again every frame
  let buildFailed = false;
  let settledFrames = 0;
  const AO_FADE_FRAMES = 4;
  let lastMode: 'moving' | 'settled' | null = null;
  let gradeShown: { amount: number; vignette: number } | null = null;
  const passNames = (c: EffectComposer | null) => (c ? c.passes.map(p => p.constructor.name) : []);
  const sized = () => renderer.getDrawingBufferSize(new THREE.Vector2());
  const fullSize = () => renderer.getSize(new THREE.Vector2()).multiplyScalar(fullRatio).floor();
  const motionSize = (px: THREE.Vector2) => progressive ? motionBuffer(px.x, px.y, !!opts.light) : { width: px.x, height: px.y };
  const build = (camera: THREE.Camera) => {
    if (opts.occlusion === false || opts.light) return;
    // built into locals and assigned only when both chains exist: a failure part way frees what it made and leaves the
    // stage drawing straight to the canvas, never one chain without the other
    const built = buildOrRelease(own => {
      const px = sized();
      const target = own(new THREE.WebGLRenderTarget(px.x, px.y, { samples: 4, type: THREE.HalfFloatType }));
      const c = own(new EffectComposer(renderer, target));
      // The custom target and all subsequent sizes are already in physical pixels.
      c.setPixelRatio(1);
      c.setSize(px.x, px.y);
      const rp = own(new RenderPass(scene, camera));
      const a = own(new GTAOPass(scene, camera, px.x, px.y));
      a.updateGtaoMaterial({ radius: 2.2, distanceExponent: 1.4, thickness: 1.6, scale: 1.5, samples: 16, distanceFallOff: 1, screenSpaceRadius: false });
      a.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 16 });
      a.blendIntensity = 1;
      // the pass draws everything as a solid to find where things meet; what is marked as mostly air is left out of that
      const hide = a.overrideVisibility.bind(a);
      a.overrideVisibility = () => { hide(); scene.traverse(o => { if (o.userData.noOcclusion) o.visible = false; }); };
      c.addPass(rp);
      c.addPass(a);
      c.addPass(own(new OutputPass()));
      const grade = own(new ShaderPass(GRADE));
      (grade.uniforms.vignette as { value: number }).value = opts.studio ? 0 : 0.035;
      (grade.uniforms.amount as { value: number }).value = opts.studio ? 0.7 : 0.21;
      c.addPass(grade);
      const shown = { amount: (grade.uniforms.amount as { value: number }).value, vignette: (grade.uniforms.vignette as { value: number }).value };
      // the same output chain for the moving pass, without the occlusion: a stop changes only the contact shadows
      const mv = motionSize(px);
      const mt = own(new THREE.WebGLRenderTarget(mv.width, mv.height, { samples: progressive ? 0 : 4, type: THREE.HalfFloatType }));
      const m = own(new EffectComposer(renderer, mt));
      m.setPixelRatio(1);
      m.setSize(mv.width, mv.height);
      const mp = own(new RenderPass(scene, camera));
      m.addPass(mp);
      m.addPass(own(new OutputPass()));
      const mgrade = own(new ShaderPass(GRADE));
      (mgrade.uniforms.vignette as { value: number }).value = shown.vignette;
      (mgrade.uniforms.amount as { value: number }).value = shown.amount;
      m.addPass(mgrade);
      return { c, rp, a, m, mp, shown };
    }, err => console.warn('[render] ambient occlusion is not available here; rendering without it.', err));
    if (!built) { buildFailed = true; return; }
    ({ c: composer, rp: renderPass, a: ao, m: motion, mp: motionPass, shown: gradeShown } = built);
  };

  return {
    renderer,
    scene,
    ready,
    setSun,
    invalidateShadows() { renderer.shadowMap.needsUpdate = true; },
    setSize(width, height) {
      renderer.setSize(width, height, false);
      const px = fullSize();
      composer?.setSize(px.x, px.y);
      const mv = motionSize(px);
      motion?.setSize(mv.width, mv.height);
    },
    render(camera, moving = false) {
      if (opts.depthFit) fitDepthRange(camera, sceneTop);
      if (progressive) {
        // The direct path is used before the post chain exists and on software
        // renderers. Scale its canvas only at transitions, never per frame.
        const directMotion = moving && (movingPath !== 'composer' || !motion);
        const size = directMotion ? fullSize() : null;
        const ratio = size ? fullRatio * motionBuffer(size.x, size.y, !!opts.light).width / size.x : fullRatio;
        if (ratio !== renderer.getPixelRatio()) renderer.setPixelRatio(ratio);
      }
      if (!moving && !composer && !buildFailed && opts.occlusion !== false && !opts.light) build(camera);
      lastMode = moving ? 'moving' : 'settled';
      settledFrames = moving ? 0 : settledFrames + 1;
      // Keep the existing shadow texture while the camera moves. A refined mesh or
      // a new sun still invalidates it for the first stationary frame.
      const deferShadows = progressive && moving && renderer.shadowMap.needsUpdate;
      if (deferShadows) renderer.shadowMap.needsUpdate = false;
      try {
        if (!moving && composer && renderPass && ao) {
          renderPass.camera = camera;
          ao.camera = camera;
          // the contact shadows come in over a few frames after a stop (the moving pass draws none)
          ao.blendIntensity = movingPath === 'composer' ? Math.min(1, settledFrames / AO_FADE_FRAMES) : 1;
          composer.render();
        } else if (moving && movingPath === 'composer' && motion && motionPass) {
          motionPass.camera = camera;
          motion.render();
        } else {
          renderer.render(scene, camera);
        }
      } finally {
        if (deferShadows) renderer.shadowMap.needsUpdate = true;
      }
    },
    capture4k(camera) {
      const { width, height } = UHD_STILL;
      const gl = renderer.getContext();
      if (gl.isContextLost()) return Promise.reject(new Error('The graphics context was lost. Reopen 3D before exporting.'));
      const dims = gl.getParameter(gl.MAX_VIEWPORT_DIMS) as Int32Array | null;
      const maxBuffer = Number(gl.getParameter(gl.MAX_RENDERBUFFER_SIZE));
      if (Math.min(dims?.[0] ?? 0, maxBuffer) < width || Math.min(dims?.[1] ?? 0, maxBuffer) < height) {
        return Promise.reject(new Error('This device cannot draw a native 4K still. Use the scene export instead.'));
      }
      const size = renderer.getSize(new THREE.Vector2());
      const before = renderer.getPixelRatio();
      const still = camera.clone();
      // Framing is preserved; the shot gains margin if the panel and still differ in shape.
      still.fov = stillVerticalFov(camera.fov, camera.aspect);
      still.aspect = width / height;
      still.updateProjectionMatrix();
      return new Promise<Blob>((resolve, reject) => {
        try {
          // Keep the viewport-sized post chain untouched. The still draws the same scene and
          // camera through the native antialiased WebGL buffer, not the viewport pixels.
          renderer.setPixelRatio(1);
          renderer.setSize(width, height, false);
          const px = sized();
          if (px.x !== width || px.y !== height || gl.drawingBufferWidth !== width || gl.drawingBufferHeight !== height)
            throw new Error('The graphics device did not allocate 3840 × 2160.');
          renderer.shadowMap.needsUpdate = true;
          renderer.render(scene, still);
          renderer.domElement.toBlob(blob => blob ? resolve(blob) : reject(new Error('Could not encode the 4K still.')), 'image/png');
        } finally {
          renderer.setPixelRatio(before);
          renderer.setSize(size.x, size.y, false);
        }
      });
    },
    diagnostics() {
      const buf = sized();
      const canvasEl = renderer.domElement;
      const rt = composer?.renderTarget1;
      return {
        css: { width: canvasEl.clientWidth, height: canvasEl.clientHeight },
        devicePixelRatio: typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1,
        rendererPixelRatio: renderer.getPixelRatio(),
        drawingBuffer: { width: buf.x, height: buf.y },
        composer: composer && rt ? { width: rt.width, height: rt.height, samples: rt.samples, type: rt.texture.type === THREE.HalfFloatType ? 'half-float' : String(rt.texture.type), passes: passNames(composer) } : null,
        movingPath: movingPath === 'composer' && motion ? 'composer' : 'direct',
        movingBuffer: motion ? { width: motion.renderTarget1.width, height: motion.renderTarget1.height, samples: motion.renderTarget1.samples } : null,
        lastMode,
        color: {
          toneMapping: ({ [THREE.NeutralToneMapping]: 'neutral', [THREE.ACESFilmicToneMapping]: 'aces', [THREE.NoToneMapping]: 'none' } as Record<number, string>)[renderer.toneMapping] ?? String(renderer.toneMapping),
          exposure: renderer.toneMappingExposure,
          outputColorSpace: renderer.outputColorSpace,
          gradeAmount: gradeShown?.amount ?? null,
          vignette: gradeShown?.vignette ?? null,
        },
        scene: (() => {
          let meshes = 0, instanced = 0, shadowCasters = 0, triangles = 0, shadowTriangles = 0;
          const heavy: Array<{ name: string; triangles: number; shadow: boolean }> = [];
          scene.traverse(o => {
            const m = o as THREE.Mesh;
            if (!m.isMesh || !m.visible) return;
            meshes++;
            const g = m.geometry as THREE.BufferGeometry;
            const per = (g.index ? g.index.count : g.getAttribute('position')?.count ?? 0) / 3;
            const copies = (o as THREE.InstancedMesh).isInstancedMesh ? (o as THREE.InstancedMesh).count : 1;
            if (copies !== 1 || (o as THREE.InstancedMesh).isInstancedMesh) instanced++;
            triangles += per * copies;
            heavy.push({ name: `${m.name || m.parent?.name || 'mesh'}${copies !== 1 ? ` ×${copies}` : ''}`, triangles: Math.round(per * copies), shadow: m.castShadow });
            if (m.castShadow) { shadowCasters++; shadowTriangles += per * copies; }
          });
          return { drawCalls: meshes, triangles: Math.round(triangles), shadowTriangles: Math.round(shadowTriangles), geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures, meshes, instanced, shadowCasters, heaviest: heavy.sort((x, y) => y.triangles - x.triangles).slice(0, 10) };
        })(),
      };
    },
    setMovingPath(path) { movingPath = path; },
    settling() { return !!composer && movingPath === 'composer' && settledFrames > 0 && settledFrames < AO_FADE_FRAMES; },
    dispose() {
      disposed = true;
      env?.dispose();
      daylight?.dispose();
      pmrem.dispose();
      disposeChain(composer);
      disposeChain(motion);
      composer = null; motion = null; renderPass = null; motionPass = null; ao = null;
      dome.geometry.dispose();
      (dome.material as THREE.Material).dispose();
      sky.geometry.dispose();
      sky.material.dispose();
      sun.shadow.dispose();
      renderer.dispose();
    },
  };
}
