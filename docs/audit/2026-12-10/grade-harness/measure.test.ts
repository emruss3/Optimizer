// AUDIT ONLY (slice E). Temporary; deleted when the audit ends. Copy kept in the scratchpad.
import { it } from 'vitest';
import fs from 'fs';
import { buildMassingData } from '../../ui/massingData';
import { buildSiteModel } from '../../render3d/siteScene';
import { gradeMassingSite, latticeHeight, SLOPE_AWAY_M } from '../../render3d/terrain';

const DIR = '/tmp/claude-0/s/875832778877/scratchpad/audit/grade';
const plan = process.env.PLAN ?? 'mf553602';
const LOOK = process.env.LOOK ?? 'review';
const IN = 39.3700787, FT = 3.2808399;

// the rendering look paints tree cards on a 2D canvas, which jsdom lacks: a do-nothing context stands in (geometry is unaffected)
(HTMLCanvasElement.prototype as any).getContext = function (this: HTMLCanvasElement) {
  const self = this;
  return new Proxy({}, { get: (_t, k) => k === 'canvas' ? self
    : k === 'getImageData' ? (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(Math.max(1, w * h * 4)), width: w, height: h })
    : k === 'createImageData' ? (w: number, h: number) => ({ data: new Uint8ClampedArray(Math.max(1, w * h * 4)), width: w, height: h })
    : k === 'createLinearGradient' || k === 'createRadialGradient' || k === 'createPattern' ? () => ({ addColorStop() {} })
    : k === 'measureText' ? () => ({ width: 0 }) : () => undefined, set: () => true });
};
type XY = [number, number];
const pip = (x: number, y: number, rings: number[][][]): boolean => {
  let inside = false;
  for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const xi = r[i]![0]!, yi = r[i]![1]!, xj = r[j]![0]!, yj = r[j]![1]!;
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
};
const bbox = (rings: number[][][]) => { let a = Infinity, b = -Infinity, c = Infinity, d = -Infinity; for (const r of rings) for (const v of r) { a = Math.min(a, v[0]!); b = Math.max(b, v[0]!); c = Math.min(c, v[1]!); d = Math.max(d, v[1]!); } return [a, b, c, d] as const; };
const q = (arr: number[], p: number) => { if (!arr.length) return NaN; const s = [...arr].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.max(0, Math.round(p * (s.length - 1))))]!; };
const stats = (arr: number[], scale = 1) => arr.length ? { n: arr.length, min: +(q(arr, 0) * scale).toFixed(2), p05: +(q(arr, .05) * scale).toFixed(2), med: +(q(arr, .5) * scale).toFixed(2), p95: +(q(arr, .95) * scale).toFixed(2), max: +(q(arr, 1) * scale).toFixed(2) } : { n: 0 };
const cls = (owner: string, slot: string): string => {
  const s = owner.split(':');
  let c = s[0]!;
  if (c === 'street' && s.length >= 3) c = `street/${s.slice(2).join('/')}`;
  else if ((c === 'stormwater') && s.length >= 3) c = `stormwater/${/^\d+$/.test(s[s.length - 1]!) ? 'basin' : s[s.length - 1]}`;
  else if (c === 'streets' && s.length >= 2) c = `streets/${s[s.length - 1]}`;
  else if (c === 'walk' && s.length >= 3) c = `walk/${s[2]}`;
  else if (/^(tree|entry-bed|evergreen-grasses|bush|shrub)-/.test(c)) c = 'plant';
  if (c === 'curb' && slot === 'plain') c = 'planline';
  return `${c}|${slot}`;
};
const SKIP = /^(planline|building|context-building|plant|site-trees|surrounding-trees|car|cars|plinth|retaining|portfolio-grade-contact|stripes|hazard|display)/;
const DECOR = /(fringe|blades|planting|joints|joint|verge-fringe|scoring)/;

it('measure ' + plan, () => {
  const cap = JSON.parse(fs.readFileSync(`${DIR}/plans/${plan}.json`, 'utf8'));
  const data = buildMassingData(cap.elements, cap.opts);
  const t0 = Date.now();
  const grade = gradeMassingSite(data)!;
  const t1 = Date.now();
  const model = buildSiteModel(data, LOOK === 'review' ? { interactive: true, review: true, keepParts: true } : { keepParts: true, omitParkedCars: true });
  const t2 = Date.now();
  const G = (x: number, y: number) => grade.terrain.heightAt(x, y);
  const lattice = data.referenceGrade ? 3 : 6;
  const L = (x: number, y: number) => latticeHeight(grade.terrain, x, y, lattice);
  const R: any = { plan, look: LOOK, ms: { grade: t1 - t0, model: t2 - t1 }, parts: model.parts.length, lattice, zeroFt: grade.terrain.zeroFt };

  // region of interest
  const sitePolys = [...data.polygons, ...data.lawn];
  let [X0, X1, Y0, Y1] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const p of sitePolys) { const b = bbox(p.polygon); X0 = Math.min(X0, b[0]); X1 = Math.max(X1, b[1]); Y0 = Math.min(Y0, b[2]); Y1 = Math.max(Y1, b[3]); }
  X0 -= 20; X1 += 20; Y0 -= 20; Y1 += 20;
  const W = Math.ceil(X1 - X0), H = Math.ceil(Y1 - Y0);

  // ---- surface index: up-facing triangles of ground-like parts
  const classes: string[] = [], classIdx = new Map<string, number>();
  const owners: string[] = [];
  const T: number[] = [];       // 9 floats per tri
  const TC: number[] = [], TO: number[] = [];
  const cells: Array<number[] | undefined> = new Array(W * H);
  const vdz = new Map<string, number[]>();      // class -> dz at up-facing vertices (z - G)
  const vdl = new Map<string, number[]>();      // class -> z - L (lattice)
  const ownersCount = new Map<string, number>();
  const bMin = new Map<string, number>();
  for (const p of model.parts) {
    const c = cls(p.owner, p.slot);
    ownersCount.set(c, (ownersCount.get(c) ?? 0) + 1);
    if (p.owner.startsWith('building:')) { const id = p.owner.slice(9); const a = p.geometry.getAttribute('position').array as Float32Array; let mn = bMin.get(id) ?? Infinity; for (let i = 2; i < a.length; i += 3) if (a[i]! < mn) mn = a[i]!; bMin.set(id, mn); }
    if (SKIP.test(c)) continue;
    const g = p.geometry.index ? p.geometry.toNonIndexed() : p.geometry;
    const pos = g.getAttribute('position');
    let ci = classIdx.get(c); if (ci == null) { ci = classes.length; classes.push(c); classIdx.set(c, ci); }
    const oi = owners.length; owners.push(p.owner);
    const a = pos.array as Float32Array;
    for (let i = 0; i + 8 < a.length; i += 9) {
      const ax = a[i]!, ay = a[i + 1]!, az = a[i + 2]!, bx = a[i + 3]!, by = a[i + 4]!, bz = a[i + 5]!, cx = a[i + 6]!, cy = a[i + 7]!, cz = a[i + 8]!;
      const nx = (by - ay) * (cz - az) - (bz - az) * (cy - ay), ny = (bz - az) * (cx - ax) - (bx - ax) * (cz - az), nz = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
      const nl = Math.hypot(nx, ny, nz);
      if (nl < 1e-10 || nz / nl < 0.5) continue;
      const mnx = Math.min(ax, bx, cx), mxx = Math.max(ax, bx, cx), mny = Math.min(ay, by, cy), mxy = Math.max(ay, by, cy);
      if (mxx < X0 || mnx > X1 || mxy < Y0 || mny > Y1) continue;
      const ti = TC.length; T.push(ax, ay, az, bx, by, bz, cx, cy, cz); TC.push(ci); TO.push(oi);
      const i0 = Math.max(0, Math.floor(mnx - X0)), i1 = Math.min(W - 1, Math.floor(mxx - X0)), j0 = Math.max(0, Math.floor(mny - Y0)), j1 = Math.min(H - 1, Math.floor(mxy - Y0));
      for (let j = j0; j <= j1; j++) for (let ii = i0; ii <= i1; ii++) (cells[j * W + ii] ??= []).push(ti);
      if (!DECOR.test(c)) {
        const list = vdz.get(c) ?? []; if (!vdz.has(c)) vdz.set(c, list);
        const ll = vdl.get(c) ?? []; if (!vdl.has(c)) vdl.set(c, ll);
        // sample one vertex in 3 for big classes, all for small
        const m = (ax + bx + cx) / 3, n = (ay + by + cy) / 3, zc = (az + bz + cz) / 3;
        if (m > X0 + 5 && m < X1 - 5 && n > Y0 + 5 && n < Y1 - 5 && list.length < 400000) { list.push(az - G(ax, ay)); ll.push(az - L(ax, ay)); list.push(zc - G(m, n)); ll.push(zc - L(m, n)); }
      }
    }
  }
  type Hit = { z: number; c: number; o: number };
  const hits = (x: number, y: number): Hit[] => {
    const i = Math.floor(x - X0), j = Math.floor(y - Y0);
    if (i < 0 || j < 0 || i >= W || j >= H) return [];
    const list = cells[j * W + i]; if (!list) return [];
    const out: Hit[] = [];
    for (const ti of list) {
      const k = ti * 9;
      const ax = T[k]!, ay = T[k + 1]!, az = T[k + 2]!, bx = T[k + 3]!, by = T[k + 4]!, bz = T[k + 5]!, cx = T[k + 6]!, cy = T[k + 7]!, cz = T[k + 8]!;
      const d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy); if (Math.abs(d) < 1e-12) continue;
      const u = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / d, v = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / d, w = 1 - u - v;
      if (u < -1e-6 || v < -1e-6 || w < -1e-6) continue;
      out.push({ z: u * az + v * bz + w * cz, c: TC[ti]!, o: TO[ti]! });
    }
    return out;
  };
  const isDecor = classes.map(c => DECOR.test(c));
  const top = (x: number, y: number, skip?: (c: string) => boolean): Hit | null => {
    let best: Hit | null = null;
    for (const h of hits(x, y)) { if (isDecor[h.c]) continue; if (skip && skip(classes[h.c]!)) continue; if (!best || h.z > best.z) best = h; }
    return best;
  };
  R.partsByClass = Object.fromEntries([...ownersCount].sort((a, b) => b[1] - a[1]));

  // ---- M1: each class against the grading plan surface (inches)
  R.M1_classVsGrade = Object.fromEntries([...vdz].map(([c, a]) => {
    const med = q(a, .5), l = vdl.get(c)!, medL = q(l, .5);
    const dev = a.map(v => Math.abs(v - med)), devL = l.map(v => Math.abs(v - medL));
    return [c, { n: a.length, skin_in: +(med * IN).toFixed(2), p05_in: +(q(a, .05) * IN).toFixed(2), p95_in: +(q(a, .95) * IN).toFixed(2), min_in: +(q(a, 0) * IN).toFixed(1), max_in: +(q(a, 1) * IN).toFixed(1),
      over1in_pct: +(100 * dev.filter(v => v > 0.0254).length / dev.length).toFixed(1), over3in_pct: +(100 * dev.filter(v => v > 0.0762).length / dev.length).toFixed(1),
      vsLattice_over1in_pct: +(100 * devL.filter(v => v > 0.0254).length / devL.length).toFixed(1), vsLattice_max_in: +(q(devL, 1) * IN).toFixed(1) }];
  }));

  // ---- region kinds
  const regions = data.polygons.map(p => ({ id: p.id ?? '', kind: p.building ? 'building' : (p.kind ?? 'other'), rings: p.polygon as number[][][], bb: bbox(p.polygon), building: !!p.building }));
  const kindRank = (k: string) => k === 'building' ? 0 : /walk/.test(k) ? 1 : /driveway/.test(k) ? 2 : /street|alley|road|drive|circulation|parking/.test(k) ? 3 : 5;
  const regionAt = (x: number, y: number) => {
    let best: typeof regions[number] | null = null;
    for (const r of regions) { if (x < r.bb[0] || x > r.bb[1] || y < r.bb[2] || y > r.bb[3]) continue; if (!pip(x, y, r.rings)) continue; if (!best || kindRank(r.kind) < kindRank(best.kind)) best = r; }
    return best;
  };
  const parcel = data.parcelRing as number[][] | undefined;
  const inParcel = (x: number, y: number) => !parcel || pip(x, y, [parcel]);
  R.polygons = data.polygons.map(p => ({ id: p.id, kind: p.kind, building: !!p.building, label: p.label, elev_ft: +(p.elevation * FT).toFixed(1), flags: [p.atGradeCourt && 'atGradeCourt', p.privateDrive && 'privateDrive', p.mappedAlley && 'mappedAlley', p.ramp && 'ramp', p.siteSurface && 'siteSurface', p.stormwaterRole, p.hazard].filter(Boolean).join(',') })).slice(0, 400);
  R.counts = { slabs: data.slabs.length, approaches: data.slabs.filter(s => s.approach).length, walks: data.walks.length, curbs: data.curbs.length, roads: data.roads.length, streetLines: (data.streetLines ?? []).length, lots: data.lots.length, authoredHomes: (data.authoredHomes ?? []).length, referenceGrade: !!data.referenceGrade, engineWalls: (data.retainingWalls ?? []).length, enginePads: Object.keys(data.padElevationFt ?? {}).length, structures: (data.structures ?? []).length };
  R.regionKinds = regions.reduce((m: any, r) => { m[r.kind] = (m[r.kind] ?? 0) + 1; return m; }, {});

  // ---- M1b: what you see (top surface) vs grading plan, on a 0.5 m grid inside the parcel; z-fight; wrong cover
  const seen = new Map<string, number[]>(), seenL = new Map<string, number[]>();
  const cover = new Map<string, number>(), fight = new Map<string, number>(), holes: XY[] = [];
  let samples = 0;
  for (let y = Y0 + 15; y <= Y1 - 15; y += 0.5) for (let x = X0 + 15; x <= X1 - 15; x += 0.5) {
    if (!inParcel(x, y)) continue;
    const reg = regionAt(x, y);
    if (reg?.building) continue;
    samples++;
    const hs = hits(x, y).filter(h => !isDecor[h.c]).sort((a, b) => b.z - a.z);
    if (!hs.length) { if (holes.length < 50) holes.push([+x.toFixed(1), +y.toFixed(1)]); cover.set(`${reg?.kind ?? 'open'} -> NOTHING`, (cover.get(`${reg?.kind ?? 'open'} -> NOTHING`) ?? 0) + 1); continue; }
    const h = hs[0]!, c = classes[h.c]!;
    const key = `${reg?.kind ?? 'open'} -> ${c}`;
    cover.set(key, (cover.get(key) ?? 0) + 1);
    (seen.get(key) ?? (seen.set(key, []), seen.get(key)!)).push(h.z - G(x, y));
    (seenL.get(key) ?? (seenL.set(key, []), seenL.get(key)!)).push(h.z - L(x, y));
    if (hs[1] && hs[1].c !== h.c && h.z - hs[1].z < 0.006) { const k2 = `${c} ~ ${classes[hs[1].c]}`; fight.set(k2, (fight.get(k2) ?? 0) + 1); }
  }
  R.M1b_samples = samples;
  R.M1b_seenVsGrade = Object.fromEntries([...seen].filter(([, a]) => a.length >= 20).sort((a, b) => b[1].length - a[1].length).map(([k, a]) => {
    const med = q(a, .5); const l = seenL.get(k)!; const medL = q(l, .5);
    return [k, { n: a.length, share_pct: +(100 * a.length / samples).toFixed(1), skin_in: +(med * IN).toFixed(1), p05_in: +(q(a, .05) * IN).toFixed(1), p95_in: +(q(a, .95) * IN).toFixed(1), min_in: +(q(a, 0) * IN).toFixed(1), max_in: +(q(a, 1) * IN).toFixed(1),
      off_over1in_pct: +(100 * a.filter(v => Math.abs(v - med) > .0254).length / a.length).toFixed(1), off_over3in_pct: +(100 * a.filter(v => Math.abs(v - med) > .0762).length / a.length).toFixed(1),
      vsLattice_over1in_pct: +(100 * l.filter(v => Math.abs(v - medL) > .0254).length / l.length).toFixed(1) }];
  }));
  R.M1b_zfight = Object.fromEntries([...fight].sort((a, b) => b[1] - a[1]).map(([k, n]) => [k, { n, area_sf: Math.round(n * 0.25 * 10.7639) }]));
  R.M1b_holes = { n: [...cover].filter(([k]) => k.endsWith('NOTHING')).reduce((s, [, n]) => s + n, 0), first: holes.slice(0, 10) };
  // the grading plan against the lattice the view lays things on
  { const e: number[] = []; for (let y = Y0 + 15; y <= Y1 - 15; y += 0.5) for (let x = X0 + 15; x <= X1 - 15; x += 0.5) if (inParcel(x, y)) e.push(Math.abs(L(x, y) - G(x, y)));
    R.latticeVsGrade_in = { n: e.length, med: +(q(e, .5) * IN).toFixed(2), p90: +(q(e, .9) * IN).toFixed(1), p99: +(q(e, .99) * IN).toFixed(1), max: +(q(e, 1) * IN).toFixed(1), over1in_pct: +(100 * e.filter(v => v > .0254).length / e.length).toFixed(1), over6in_pct: +(100 * e.filter(v => v > .1524).length / e.length).toFixed(1) }; }

  // ---- M2 / M4: edges of every plan polygon
  const edgeSteps = new Map<string, number[]>();
  const edgePlan = new Map<string, number[]>();
  const curbCover = new Map<string, { free: number; curbed: number; reveal: number[]; back: number[] }>();
  const worstEdges: Array<{ pair: string; step_in: number; at: XY; id: string }> = [];
  const isCurb = (c: string) => /curb/.test(c) && !/verge/.test(c);
  for (const r of regions) {
    for (const ring of r.rings) {
      let area = 0; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) area += (ring[j]![0]! * ring[i]![1]! - ring[i]![0]! * ring[j]![1]!);
      const ccw = area > 0;
      for (let i = 1; i < ring.length; i++) {
        const a = ring[i - 1]!, b = ring[i]!, len = Math.hypot(b[0]! - a[0]!, b[1]! - a[1]!); if (len < 0.3) continue;
        const ux = (b[0]! - a[0]!) / len, uy = (b[1]! - a[1]!) / len;
        const ox = ccw ? uy : -uy, oy = ccw ? -ux : ux;     // outward normal
        const n = Math.max(1, Math.floor(len / 0.5));
        for (let k = 0; k < n; k++) {
          const t = (k + 0.5) / n, x = a[0]! + (b[0]! - a[0]!) * t, y = a[1]! + (b[1]! - a[1]!) * t;
          if (!inParcel(x, y)) continue;
          const xo = x + ox * 0.12, yo = y + oy * 0.12, xi = x - ox * 0.12, yi = y - oy * 0.12;
          const other = regionAt(xo, yo);
          const hin = r.building ? null : top(xi, yi), hout = (other?.building) ? null : top(xo, yo);
          const zin = r.building ? grade.pads.get(r.id) ?? null : hin?.z ?? null;
          const zout = other?.building ? grade.pads.get(other.id) ?? null : hout?.z ?? null;
          const cin = r.building ? 'BUILDING-PAD' : hin ? classes[hin.c]! : 'NOTHING', cout = other?.building ? 'BUILDING-PAD' : hout ? classes[hout.c]! : 'NOTHING';
          const pair = `${r.kind}[${cin}] | ${other ? other.kind : 'open'}[${cout}]`;
          if (zin != null && zout != null) {
            const st = zout - zin;
            (edgeSteps.get(pair) ?? (edgeSteps.set(pair, []), edgeSteps.get(pair)!)).push(st);
            (edgePlan.get(pair) ?? (edgePlan.set(pair, []), edgePlan.get(pair)!)).push(st - ((other?.building ? grade.pads.get(other.id)! : G(xo, yo)) - (r.building ? grade.pads.get(r.id)! : G(xi, yi))));
            if (Math.abs(st) > 0.3) worstEdges.push({ pair, step_in: +(st * IN).toFixed(1), at: [+x.toFixed(1), +y.toFixed(1)], id: r.id });
          } else (edgeSteps.get(pair + ' (no surface)') ?? (edgeSteps.set(pair + ' (no surface)', []), edgeSteps.get(pair + ' (no surface)')!)).push(0);
          // curbs on free pavement edges
          if (!r.building && kindRank(r.kind) <= 3 && !/walk/.test(r.kind)) {
            const free = !other || (!other.building && kindRank(other.kind) > 3);
            if (!free) continue;
            const cc = curbCover.get(r.kind) ?? { free: 0, curbed: 0, reveal: [], back: [] }; curbCover.set(r.kind, cc);
            cc.free++;
            let zc: number | null = null;
            for (const d of [-0.3, -0.15, 0, 0.15, 0.3, 0.45]) for (const h of hits(x + ox * d, y + oy * d)) if (isCurb(classes[h.c]!) && (zc == null || h.z > zc)) zc = h.z;
            if (zc != null) {
              cc.curbed++;
              const pv = top(x - ox * 0.7, y - oy * 0.7, c => isCurb(c)), bk = top(x + ox * 0.9, y + oy * 0.9, c => isCurb(c));
              if (pv) cc.reveal.push(zc - pv.z); if (bk) cc.back.push(zc - bk.z);
            }
          }
        }
      }
    }
  }
  R.M2_edgeSteps_in = Object.fromEntries([...edgeSteps].sort((a, b) => b[1].length - a[1].length).map(([k, a]) => { const d = edgePlan.get(k) ?? []; return [k, { len_ft: Math.round(a.length * 0.5 * FT), drawnStep_in: [+(q(a, .05) * IN).toFixed(1), +(q(a, .5) * IN).toFixed(1), +(q(a, .95) * IN).toFixed(1)], drawnMinusPlan_in: d.length ? [+(q(d, .05) * IN).toFixed(1), +(q(d, .5) * IN).toFixed(1), +(q(d, .95) * IN).toFixed(1)] : null, drawnAbsOver1in_pct: +(100 * a.filter(v => Math.abs(v) > .0254).length / a.length).toFixed(0), offPlanOver1in_pct: d.length ? +(100 * d.filter(v => Math.abs(v - q(d, .5)) > .0254).length / d.length).toFixed(0) : null }]; }));
  R.M2_worstEdges = worstEdges.sort((a, b) => Math.abs(b.step_in) - Math.abs(a.step_in)).slice(0, 25);
  R.M4_curbs = Object.fromEntries([...curbCover].map(([k, c]) => [k, { free_edge_ft: Math.round(c.free * 0.5 * FT), curbed_pct: +(100 * c.curbed / Math.max(1, c.free)).toFixed(0), reveal_in: stats(c.reveal, IN), aboveBack_in: stats(c.back, IN) }]));
  // curbs in the model at all, and the grading plan's own curb step at street edges (G just inside vs just outside)
  R.M4_curbParts = Object.fromEntries([...ownersCount].filter(([c]) => /curb|gutter/.test(c)));
  R.M4_dataCurbs = { n: data.curbs.length, guideOnly: data.curbs.filter(c => c.guideOnly).length, len_ft: Math.round(data.curbs.reduce((s, c) => s + c.path.slice(1).reduce((t, p, i) => t + Math.hypot(p[0]! - c.path[i]![0]!, p[1]! - c.path[i]![1]!), 0), 0) * FT) };

  // ---- M3: slopes along lines and over paved polygons (3D top surface and the grading plan)
  const lineReport = (id: string, path: number[][], half: number, kind: string) => {
    const pts: Array<{ x: number; y: number; nx: number; ny: number; s: number }> = []; let s = 0;
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1]!, b = path[i]!, len = Math.hypot(b[0]! - a[0]!, b[1]! - a[1]!); if (len < 1e-6) continue;
      const ux = (b[0]! - a[0]!) / len, uy = (b[1]! - a[1]!) / len, n = Math.max(1, Math.round(len));
      for (let k = 0; k < n; k++) { const t = k / n; pts.push({ x: a[0]! + (b[0]! - a[0]!) * t, y: a[1]! + (b[1]! - a[1]!) * t, nx: -uy, ny: ux, s: s + len * t }); }
      s += len;
    }
    const inside = pts.filter(p => p.x > X0 + 2 && p.x < X1 - 2 && p.y > Y0 + 2 && p.y < Y1 - 2);
    if (inside.length < 4) return null;
    const z3 = inside.map(p => top(p.x, p.y, c => /approach/.test(c))?.z ?? NaN), zg = inside.map(p => G(p.x, p.y));
    const run3: number[] = [], rung: number[] = [], cross3: number[] = [], crossg: number[] = [], diff: number[] = [];
    let lumps = 0, lumpsG = 0, at = 0, worst = 0;
    for (let i = 2; i < inside.length; i++) {
      const ds = inside[i]!.s - inside[i - 2]!.s; if (ds < 1 || ds > 3.5) continue;
      if (Number.isFinite(z3[i]!) && Number.isFinite(z3[i - 2]!)) { const sl = Math.abs(z3[i]! - z3[i - 2]!) / ds; run3.push(sl); if (sl > worst) { worst = sl; at = i; } }
      rung.push(Math.abs(zg[i]! - zg[i - 2]!) / ds);
    }
    const ext = (z: number[]) => { let n = 0, lastExt = z[0]!, dir = 0; for (let i = 1; i < z.length; i++) { if (!Number.isFinite(z[i]!)) continue; const d = z[i]! - lastExt; if (dir >= 0 && d < -0.05) { if (dir > 0) n++; dir = -1; lastExt = z[i]!; } else if (dir <= 0 && d > 0.05) { if (dir < 0) n++; dir = 1; lastExt = z[i]!; } else if ((dir > 0 && d > 0) || (dir < 0 && d < 0)) lastExt = z[i]!; } return n; };
    lumps = ext(z3); lumpsG = ext(zg);
    for (let i = 0; i < inside.length; i++) {
      const p = inside[i]!, a = top(p.x + p.nx * half, p.y + p.ny * half, c => /approach/.test(c)), b = top(p.x - p.nx * half, p.y - p.ny * half, c => /approach/.test(c));
      if (a && b && classes[a.c] === classes[b.c]) cross3.push(Math.abs(a.z - b.z) / (2 * half));
      crossg.push(Math.abs(G(p.x + p.nx * half, p.y + p.ny * half) - G(p.x - p.nx * half, p.y - p.ny * half)) / (2 * half));
      if (Number.isFinite(z3[i]!)) diff.push(z3[i]! - zg[i]!);
    }
    const tops = new Map<string, number>(); for (const p of inside) { const h = top(p.x, p.y); const c = h ? classes[h.c]! : 'NOTHING'; tops.set(c, (tops.get(c) ?? 0) + 1); }
    return { id, kind, len_ft: Math.round((inside[inside.length - 1]!.s - inside[0]!.s) * FT), run3d_max_pct: +(q(run3, 1) * 100).toFixed(1), run3d_p95_pct: +(q(run3, .95) * 100).toFixed(1), runPlan_max_pct: +(q(rung, 1) * 100).toFixed(1),
      cross3d_max_pct: +(q(cross3, 1) * 100).toFixed(1), cross3d_p95_pct: +(q(cross3, .95) * 100).toFixed(1), crossPlan_max_pct: +(q(crossg, 1) * 100).toFixed(1), crossPlan_p95_pct: +(q(crossg, .95) * 100).toFixed(1),
      reversals3d: lumps, reversalsPlan: lumpsG, worstAt: inside[at] ? [+inside[at]!.x.toFixed(1), +inside[at]!.y.toFixed(1)] : null,
      aboveGrade_in: stats(diff, IN), topClasses: Object.fromEntries(tops) };
  };
  R.M3_lines = [
    ...(data.streetLines ?? []).map(l => lineReport(l.id, l.path, 2.4, l.privateLane ? 'own-lane' : 'own-street')),
    ...data.roads.map((l, i) => lineReport(l.id ?? `road-${i}`, l.path, 2.4, 'public-street')),
    ...data.walks.map((w, i) => lineReport(w.id ?? `walk-${i}`, w.path, Math.max(0.3, w.widthM / 2 - 0.25), 'walk-ribbon')),
    ...(grade.finishedWalks ?? []).map(w => lineReport(w.id, w.stations.map((s: any) => s.at ?? s.p ?? s), Math.max(0.3, w.widthM / 2 - 0.2), `finished-walk:${w.kind}`)),
  ].filter(Boolean);
  R.M3_finishedWalksReported = (grade.finishedWalks ?? []).map(w => ({ id: w.id, kind: w.kind, width_ft: +(w.widthM * FT).toFixed(1), maxRunningPct: +w.maxRunningPct.toFixed(1), maxCrossPct: +w.maxCrossPct.toFixed(1), maxAdjustment_in: +(w.maxAdjustmentM * IN).toFixed(1) }));
  R.M3_profiles = (grade.profiles ?? []).map(p => ({ id: p.id, len_ft: Math.round((p.s[p.s.length - 1] ?? 0) * FT), maxGrade_pct: +(p.maxGrade * 100).toFixed(1), minK: p.minK, flat_ft: Math.round(p.flatM * FT), junction_dz_in: p.junctions.map(j => +(j.dz * IN).toFixed(1)) }));
  R.M3_gradingStreets = grade.grading?.streets ?? null;
  R.M3_paved = regions.filter(r => !r.building && kindRank(r.kind) <= 3).map(r => {
    const sl3: number[] = [], slg: number[] = [], pts: Array<[number, number, number]> = [];
    let worst = 0, at: XY = [0, 0];
    for (let y = r.bb[2] + 0.5; y < r.bb[3]; y += 1) for (let x = r.bb[0] + 0.5; x < r.bb[1]; x += 1) {
      if (!pip(x, y, r.rings) || !pip(x + 1, y, r.rings) || !pip(x, y + 1, r.rings) || !pip(x - 1, y, r.rings) || !pip(x, y - 1, r.rings)) continue;
      const e = top(x + 1, y), w = top(x - 1, y), n = top(x, y + 1), s = top(x, y - 1), c = top(x, y);
      if (e && w && n && s && c && e.c === w.c && n.c === s.c && c.c === e.c && c.c === n.c) { const sl = Math.hypot((e.z - w.z) / 2, (n.z - s.z) / 2); sl3.push(sl); if (sl > worst) { worst = sl; at = [+x.toFixed(1), +y.toFixed(1)]; } pts.push([x, y, c.z]); }
      slg.push(Math.hypot((G(x + 1, y) - G(x - 1, y)) / 2, (G(x, y + 1) - G(x, y - 1)) / 2));
    }
    if (slg.length < 6) return null;
    // residual from the best plane of the 3D top surface: lumps
    let res: number[] = [];
    if (pts.length >= 6) {
      let sx = 0, sy = 0, sz = 0; for (const p of pts) { sx += p[0]; sy += p[1]; sz += p[2]; } const n = pts.length; sx /= n; sy /= n; sz /= n;
      let xx = 0, xy = 0, yy = 0, xz = 0, yz = 0; for (const p of pts) { const dx = p[0] - sx, dy = p[1] - sy, dz = p[2] - sz; xx += dx * dx; xy += dx * dy; yy += dy * dy; xz += dx * dz; yz += dy * dz; }
      const det = xx * yy - xy * xy; if (Math.abs(det) > 1e-9) { const a = (xz * yy - yz * xy) / det, b = (yz * xx - xz * xy) / det; res = pts.map(p => Math.abs(p[2] - (sz + a * (p[0] - sx) + b * (p[1] - sy)))); }
    }
    return { id: r.id, kind: r.kind, area_sf: Math.round(slg.length * 10.7639), slope3d_max_pct: +(q(sl3, 1) * 100).toFixed(1), slope3d_p95_pct: +(q(sl3, .95) * 100).toFixed(1), slopePlan_max_pct: +(q(slg, 1) * 100).toFixed(1), slopePlan_p95_pct: +(q(slg, .95) * 100).toFixed(1), planeResidual_max_in: res.length ? +(q(res, 1) * IN).toFixed(1) : null, planeResidual_p95_in: res.length ? +(q(res, .95) * IN).toFixed(1) : null, worstAt: at };
  }).filter(Boolean);

  // ---- M5: stoops, steps, front walks and aprons
  const HARD = /^(pavement|driveway|walk|graded-walk|court-pavement|street\/(asphalt|walk|drive|apron|sidewalk)|streets\|)/;
  const hardClass = (c: string) => HARD.test(c) && !/grass|soil|mulch/.test(c.split('|')[1] ?? '');
  const anchors = model.ground.approaches;
  const slabById = new Map<string, any[]>(); for (const s of data.slabs) if (s.approach) (slabById.get(s.id) ?? (slabById.set(s.id, []), slabById.get(s.id)!)).push(s);
  R.M5_approaches = anchors.map(a => {
    const thr = a.threshold, con = a.connection; const dx = con[0]! - thr[0]!, dy = con[1]! - thr[1]!, len = Math.hypot(dx, dy); const ux = len > 1e-6 ? dx / len : 0, uy = len > 1e-6 ? dy / len : 0;
    const noApp = (c: string) => /^approach/.test(c);
    const under = top(con[0]! - ux * 0.05, con[1]! - uy * 0.05, noApp), beyond = top(con[0]! + ux * 0.08, con[1]! + uy * 0.08, noApp);
    let missH: number | null = null, hardZ: number | null = null, hardC = '';
    for (let t = 0.04; t <= 12; t += 0.1) { const h = top(con[0]! + ux * t, con[1]! + uy * t, noApp); if (h && hardClass(classes[h.c]!)) { missH = t <= 0.15 ? 0 : t; hardZ = h.z; hardC = classes[h.c]!; break; } }
    const underHard = under && hardClass(classes[under.c]!);
    // what the route crosses
    let crossesBuilding = '', crossesDrive = 0, n = 0;
    for (let t = 0.3; t < len - 0.1; t += 0.25) { const x = thr[0]! + ux * t, y = thr[1]! + uy * t; const reg = regionAt(x, y); n++; if (reg?.building && reg.id !== a.building && !reg.id.startsWith(a.building)) crossesBuilding = reg.id; if (a.kind === 'walk' && reg && /driveway/.test(reg.kind)) crossesDrive++; }
    const rise = thr[2]! - con[2]!;
    const endRegion = regionAt(con[0]! + ux * 0.1, con[1]! + uy * 0.1);
    return { id: a.id, building: a.building, kind: a.kind, len_ft: +(len * FT).toFixed(1), rise_in: +(rise * IN).toFixed(1), slope_pct: len > 0.1 ? +(100 * rise / len).toFixed(0) : null,
      underEnd: under ? classes[under.c] : 'NOTHING', beyondEnd: beyond ? classes[beyond.c] : 'NOTHING', endRegion: endRegion?.kind ?? 'open',
      endAboveUnder_in: under ? +((con[2]! - under.z) * IN).toFixed(1) : null, endAboveBeyond_in: beyond ? +((con[2]! - beyond.z) * IN).toFixed(1) : null,
      missH_ft: missH == null ? null : +(missH * FT).toFixed(1), hardClass: hardC, endAboveHard_in: hardZ == null ? null : +((con[2]! - hardZ) * IN).toFixed(1), underHard: !!underHard,
      endAbovePlan_in: +((con[2]! - G(con[0]!, con[1]!)) * IN).toFixed(1), thresholdAbovePad_in: +((thr[2]! - (grade.pads.get(a.building) ?? NaN)) * IN).toFixed(1),
      crossesBuilding, crossesDriveway_ft: +(crossesDrive * 0.25 * FT).toFixed(1) };
  });
  R.M5_entries = (grade.entries ?? []).map(e => ({ id: e.id, state: e.state, reason: e.reason, walk: e.walk ? { maxRunningPct: +e.walk.maxRunningPct.toFixed(1), maxCrossPct: +e.walk.maxCrossPct.toFixed(1), len: e.walk.stations.length } : null }));
  R.M5_frontageWalkGaps = grade.frontageWalkGaps ?? null;

  // ---- M6: buildings against the finished ground
  const builds = regions.filter(r => r.building);
  R.M6_buildings = builds.map(b => {
    const pad = grade.pads.get(b.id); if (pad == null) return { id: b.id, pad: null };
    const d03: number[] = [], d3: number[] = [], d4: number[] = [], seenTop: number[] = [];
    const ring = b.rings[0]!; let area = 0; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) area += (ring[j]![0]! * ring[i]![1]! - ring[i]![0]! * ring[j]![1]!); const ccw = area > 0;
    let per = 0;
    for (let i = 1; i < ring.length; i++) {
      const a = ring[i - 1]!, c = ring[i]!, len = Math.hypot(c[0]! - a[0]!, c[1]! - a[1]!); if (len < 0.3) continue; per += len;
      const ux = (c[0]! - a[0]!) / len, uy = (c[1]! - a[1]!) / len, ox = ccw ? uy : -uy, oy = ccw ? -ux : ux, n = Math.max(1, Math.floor(len / 0.5));
      for (let k = 0; k < n; k++) { const t = (k + .5) / n, x = a[0]! + (c[0]! - a[0]!) * t, y = a[1]! + (c[1]! - a[1]!) * t;
        const o = regionAt(x + ox * 0.3, y + oy * 0.3); if (o?.building) continue;
        d03.push(G(x + ox * 0.3, y + oy * 0.3) - pad); d3.push(G(x + ox * (SLOPE_AWAY_M - 0.05), y + oy * (SLOPE_AWAY_M - 0.05)) - pad); d4.push(G(x + ox * (SLOPE_AWAY_M + 3), y + oy * (SLOPE_AWAY_M + 3)) - pad);
        const h = top(x + ox * 0.3, y + oy * 0.3); if (h) seenTop.push(h.z - pad); }
    }
    const eng = data.padElevationFt?.[b.id];
    const padFt = grade.terrain.zeroFt + pad * FT;
    const bz = bMin.get(b.id);
    return { id: b.id, pad_ft: +padFt.toFixed(2), buildingLowestVertexVsPad_in: bz != null && Number.isFinite(bz) ? +((bz - pad) * IN).toFixed(1) : null, enginePad_ft: eng ?? null, padVsEngine_ft: eng != null ? +(padFt - eng).toFixed(2) : null, perimeter_ft: Math.round(per * FT),
      planAtWall_in: stats(d03, IN), buried_over2in_pct: d03.length ? +(100 * d03.filter(v => v > 0.05).length / d03.length).toFixed(0) : null, floating_over8in_pct: d03.length ? +(100 * d03.filter(v => v < -0.2).length / d03.length).toFixed(0) : null,
      seenAtWall_in: stats(seenTop, IN), seenAbovePad_over2in_pct: seenTop.length ? +(100 * seenTop.filter(v => v > 0.05).length / seenTop.length).toFixed(0) : null, seenBelowPad_over8in_pct: seenTop.length ? +(100 * seenTop.filter(v => v < -0.2).length / seenTop.length).toFixed(0) : null,
      planAt10ft_in: stats(d3, IN), planAt20ft_in: stats(d4, IN) };
  });
  R.M6_padList = grade.padList;
  R.M6_walls = (grade.walls ?? []).map(w => ({ height_ft: w.height_ft, length_ft: w.length_ft }));
  R.M6_engineWalls = (data.retainingWalls ?? []).length;
  // slope-away band conflicts: another building, paving or a walk inside the 10 ft band at a different level
  { let pairs = 0, pairsDiff = 0, worst = 0; const list: any[] = [];
    for (let i = 0; i < builds.length; i++) for (let j = i + 1; j < builds.length; j++) {
      const A = builds[i]!, B = builds[j]!; if (A.bb[0] > B.bb[1] + 7 || B.bb[0] > A.bb[1] + 7 || A.bb[2] > B.bb[3] + 7 || B.bb[2] > A.bb[3] + 7) continue;
      let dmin = Infinity; for (const p of A.rings[0]!) for (let k = 1; k < B.rings[0]!.length; k++) { const a = B.rings[0]![k - 1]!, b = B.rings[0]![k]!; const l2 = (b[0]! - a[0]!) ** 2 + (b[1]! - a[1]!) ** 2; let t = l2 ? ((p[0]! - a[0]!) * (b[0]! - a[0]!) + (p[1]! - a[1]!) * (b[1]! - a[1]!)) / l2 : 0; t = Math.max(0, Math.min(1, t)); dmin = Math.min(dmin, Math.hypot(p[0]! - a[0]! - t * (b[0]! - a[0]!), p[1]! - a[1]! - t * (b[1]! - a[1]!))); }
      for (const p of B.rings[0]!) for (let k = 1; k < A.rings[0]!.length; k++) { const a = A.rings[0]![k - 1]!, b = A.rings[0]![k]!; const l2 = (b[0]! - a[0]!) ** 2 + (b[1]! - a[1]!) ** 2; let t = l2 ? ((p[0]! - a[0]!) * (b[0]! - a[0]!) + (p[1]! - a[1]!) * (b[1]! - a[1]!)) / l2 : 0; t = Math.max(0, Math.min(1, t)); dmin = Math.min(dmin, Math.hypot(p[0]! - a[0]! - t * (b[0]! - a[0]!), p[1]! - a[1]! - t * (b[1]! - a[1]!))); }
      if (dmin > 0.05 && dmin < 2 * SLOPE_AWAY_M) { pairs++; const dz = Math.abs((grade.pads.get(A.id) ?? 0) - (grade.pads.get(B.id) ?? 0)); if (dz > 0.05) pairsDiff++; worst = Math.max(worst, dz); if (list.length < 8 && dz > 0.3) list.push({ a: A.id, b: B.id, gap_ft: +(dmin * FT).toFixed(1), padDiff_ft: +(dz * FT).toFixed(1) }); }
    }
    R.M6_slopeAway = { buildingPairsWithin20ft: pairs, withDifferentPads: pairsDiff, worstPadDiff_ft: +(worst * FT).toFixed(1), examples: list };
  }
  const OUT = process.env.TAG ? `${DIR}/runs/${process.env.TAG}` : DIR;
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(`${OUT}/m_${plan}_${LOOK}.json`, JSON.stringify(R, null, 1));
  console.log(plan, LOOK, 'parts', model.parts.length, 'tris', TC.length, 'ms', JSON.stringify(R.ms), 'measure ms', Date.now() - t2);
  model.dispose();
}, 1800000);
