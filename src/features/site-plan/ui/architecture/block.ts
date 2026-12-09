// Apartment buildings, and any other building that is not a house or a row
// home, on any footprint, courts kept. The walls are set out in bays. Bays
// are gathered in stretches of alternating cladding, the way current
// apartment buildings are broken up; a stretch carries balconies, and each
// style finishes the top its own way: a mansard story with dormers, gabled
// bays, raised parapets, or a cornice.
import type { BuildingUse, SceneHeight } from '../../scene/heights';
import { BLACK, Frame, Kit, frontOf, inRing, insetRing, mat, on, ringWalls, tone, wallsOf, type V2, type Wall, type WindowSpec } from './kit';
import { MEMBRANE, blockPalette, housePalette, type ArchStyle, type BlockPalette } from './styles';
import { FLAT_ROOF, levelsM } from './house';

const UNIT = mat(196, 198, 196);
/** One-story leasing clubhouse with a street arrival and a pool-facing elevation.
 * Roof, joinery and shallow room views are illustrative, not an adopted floor plan. */
function pavilion(k: Kit, rings: number[][][], top: number, p: BlockPalette, style: ArchStyle, arrival: V2[], pools: V2[]): boolean {
  const walls = wallsOf([rings[0] ?? []]);
  if (walls.length < 3 || top < 2.9) return false;
  const rectangular = rings.length === 1 && walls.length === 4
    && walls.every((w, i) => { const next = walls[(i + 1) % 4]!; return Math.abs(w.t[0] * next.t[0] + w.t[1] * next.t[1]) < 0.015; });
  const entry = frontOf(walls, arrival).index;
  const facingPool = frontOf(walls, pools);
  const patio = pools.length && facingPool.dist != null && facingPool.dist <= 18 ? facingPool.index : -1;
  const flatRoof = style === 'modern' || style === 'urban-brick';
  const z0 = 0.12;
  k.mass(rings, 0, z0, p.base, 'base');
  k.mass(rings, top - 0.17, 0.17, p.trim, 'body');
  if (rectangular && !flatRoof) {
    const long = walls.reduce((a, b) => a.len >= b.len ? a : b);
    const W = long.len, D = walls[(walls.indexOf(long) + 1) % 4]!.len;
    const roof = style === 'heritage' ? mat(88, 78, 70, 'shingle')
      : style === 'infill' ? mat(90, 103, 108, 'metal') : p.crown;
    k.gable(new Frame(long), 0, W, 0, D, top, Math.min(0.45, 3.2 / (D / 2)), 's',
      { over: 0.38, roof, wall: p.body, fascia: p.trim });
  } else {
    k.parapet(rings, top - 0.13, 0.37, { wall: p.crown, coping: p.cap, roof: MEMBRANE });
  }

  const frames: WindowSpec = { frame: p.frame, grid: [3, 1], glazed: true };
  wallsOf(rings).forEach((w, wi) => {
    const count = Math.max(1, Math.min(18, Math.round(w.len / 3.75)));
    const step = w.len / count;
    const head = Math.min(top - 0.35, 3.38);
    const glazable = step >= 2.15 && head > 2.55;
    const section = (a: number, b: number, bottom: number, ceiling: number, material = p.body) => {
      k.box(w, a, b, -0.21, 0, bottom, ceiling - bottom, material, 'body');
    };
    for (let i = 0; i < count; i++) {
      const a = i * step, b = a + step, s = (a + b) / 2;
      const doors = (wi === entry || wi === patio) && i === Math.floor(count / 2);
      if (!glazable || k.shut?.(w, s, z0)) { section(a, b, z0, top); continue; }
      const half = Math.min(step / 2 - 0.28, wi === patio || wi === entry ? 1.58 : 1.13);
      const sill = doors ? z0 : wi === patio || wi === entry ? 0.34 : 0.65;
      section(a, s - half, z0, top, p.base);
      section(s + half, b, z0, top, p.base);
      section(s - half, s + half, z0, sill, p.base);
      section(s - half, s + half, head, top);
      k.window(w, s, half * 2, sill, head, { ...frames, insetJoinery: true });
      if (doors) {
        // Door pulls, flush threshold and contrasting canopy identify the entrance.
        for (const dx of [-0.10, 0.10]) k.post(w, s + dx, 0.018, 0.94, 0.46, 0.027, p.cap);
        k.box(w, s - half, s + half, -0.15, 0.16, z0 - 0.04, 0.04, p.slab);
        k.box(w, Math.max(a, s - half - 0.18), Math.min(b, s + half + 0.18), 0, wi === entry ? 0.85 : 0.4,
          head + 0.05, 0.13, p.cap);
        if (wi === entry && style === 'infill') {
          const timber = mat(159, 122, 87, 'wood');
          for (const side of [-1, 1]) k.post(w, s + side * (half + 0.13), 0.73, z0, head - z0 + 0.05, 0.13, timber);
          k.box(w, s - half - 0.20, s + half + 0.20, 0.04, 0.77, head + 0.015, 0.064, timber);
        }
        k.lamp(w, s - half - 0.16, head - 0.27, 0.03);
        k.lamp(w, s + half + 0.16, head - 0.27, 0.03);
      }
    }
  });
  return true;
}

/**
 * An existing house whose footprint is not a plain rectangle: its walls on the
 * footprint the record gives, with windows, under a roof stepped in from the
 * eaves the way a hipped roof falls. Seen from the air, among trees.
 */
export function cottage(k: Kit, rings: number[][][], height: SceneHeight): void {
  const lv = levelsM(height), top = lv[lv.length - 1] ?? 3;
  const outer = rings[0] ?? [];
  const p = housePalette('heritage', k.seed);
  k.lite = true;
  k.mass([outer], 0, top, p.body, 'body');
  const loop = ringWalls(outer);
  // how far in the roof can step before it closes: about the half-width of the narrowest wing
  let area = 0, around = 0;
  loop.forEach(w => { const e = on(w, w.len); area += w.a[0] * e[1] - e[0] * w.a[1]; around += w.len; });
  const reach = Math.min(4.5, (Math.abs(area) / Math.max(1, around)) * 0.9);
  const steps = 7, rise = reach * 0.55;
  for (let i = 0; i < steps; i++) {
    const ring = insetRing(loop, -0.35 + (reach * i) / steps);
    k.slabs.push({ id: k.id, building: true, polygon: [ring.map(q => [q[0], q[1], top + (rise * i) / steps])], elevation: rise / steps + (i === 0 ? 0.12 : 0), color: p.roof.color, surface: p.roof.surface, part: 'detail', label: k.label });
  }
  const win: WindowSpec = { frame: p.frame };
  for (const w of loop) {
    if (w.len < 3) continue;
    const count = Math.max(1, Math.round((w.len - 1.6) / 3.6));
    lv.forEach((z1, st) => {
      const z0 = st === 0 ? 0.3 : lv[st - 1] ?? 0.3;
      for (let i = 0; i < count; i++) k.window(w, 0.8 + ((w.len - 1.6) * (i + 0.5)) / count, 0.9, z0 + 0.8, Math.min(z1 - 0.35, z0 + 2.1), win);
    });
  }
}

/** An apartment building, or any larger building. */
export function block(k: Kit, rings: number[][][], use: BuildingUse, height: SceneHeight, pavement: V2[], style: ArchStyle, bayScale: number, amenity?: { pools?: V2[]; frontage?: V2[]; hosted?: boolean; siteEntryFace?: number; siteEntryAlong?: number }): void {
  const p = blockPalette(style, k.seed);
  const lv = levelsM(height), n = lv.length, top = lv[n - 1] ?? 4, first = lv[0] ?? top;
  if (use === 'amenity' && n === 1 && pavilion(k, rings, top, p, style,
    amenity?.frontage?.length ? amenity.frontage : pavement, amenity?.pools ?? [])) return;
  const lite = bayScale > 1.6;
  k.lite = lite;
  const outer = rings[0] ?? [];
  const walls = wallsOf(rings);
  const entry = amenity?.siteEntryFace ?? frontOf(walls, pavement).index;
  // the mansard style gives its top story to the mansard, where the building has the height for one
  const crowned = style === 'mansard' && n >= 3;
  const zB = crowned ? lv[n - 2] ?? top : top;
  const PARAPET = 0.9, inset = 0.85;
  k.mass(rings, 0, first, n === 1 ? p.body : p.base, 'base');
  if (zB > first) k.mass(rings, first, zB - first, p.body, 'body');

  // the top
  const loops = rings.map((r, i) => ringWalls(r, i > 0));
  if (crowned) {
    const zc = top - 0.14;
    const tops = loops.map(loop => insetRing(loop, inset));
    loops.forEach((loop, li) => {
      const ring = tops[li] ?? [];
      loop.forEach((w, i) => {
        const a = ring[i], b = ring[(i + 1) % ring.length], e = on(w, w.len);
        if (!a || !b) return;
        k.flat([[w.a[0], w.a[1], zB], [e[0], e[1], zB], [b[0], b[1], zc], [a[0], a[1], zc]], tone(p.crown, 1 - (i % 3) * 0.04));
        // the cornice under the mansard: a deep board the roof springs from, with its shadow under it
        k.box(w, -0.16, w.len + 0.16, 0, 0.3, zB - 0.22, 0.22, p.trim);
      });
    });
    k.slabs.push({ id: k.id, building: true, polygon: tops.map(r => r.map(q => [q[0], q[1], zc])), elevation: 0.14, color: FLAT_ROOF.color, surface: FLAT_ROOF.surface, part: 'parapet', label: k.label });
  } else {
    k.parapet(rings, top, PARAPET, { wall: p.body, coping: p.cap, roof: MEMBRANE });
  }

  const isMasonry = p.body.surface === 'brick' || p.base.surface === 'brick';
  const win: WindowSpec = {
    frame: p.frame, grid: lite ? undefined : p.grid, glazed: use === 'apartments',
    ...(use === 'apartments' && !lite ? { photoGlass: true as const } : {}),
    ...(isMasonry && !lite ? { sill: tone(p.trim, 0.94) } : {}),
  };
  const door: WindowSpec = { ...win, grid: lite ? undefined : [2, 1] };
  const BAY = (style === 'heritage' ? 4.0 : 3.6) * bayScale;
  /** How far an upper story's cladding stands proud of its windows, metres (about 5 1/2 in): the reveal. */
  const REVEAL = 0.14;
  /** A window is drawn here: the wall is not kept shut (a blank party wall, a garage level). */
  const opened = (w: Wall, s: number, z: number) => { const r = k.shut?.(w, s, z) ?? null; return r !== 'blank' && r !== 'garage'; };
  walls.forEach((w, wi) => {
    if (w.len < 2.6) return;
    const nb = Math.max(1, Math.floor((w.len - 0.6) / BAY)), step = w.len / nb;
    // the engine's door (siteEntryAlong, metres along the entry wall) picks its bay; otherwise the middle bay
    const entryBay = wi !== entry ? -1 : amenity?.siteEntryAlong != null && amenity.siteEntryFace === wi
      ? Math.min(nb - 1, Math.max(0, Math.floor(amenity.siteEntryAlong / step))) : Math.floor(nb / 2);
    const mods = Math.max(1, Math.round(nb / p.module)), per = nb / mods;
    const modOf = (b: number) => Math.min(mods - 1, Math.floor(b / per));
    // the second cladding on alternate stretches, standing a little proud, and what each style puts on top of one
    for (let m = 0; m < mods; m++) {
      if (mods < 2 || (m + wi) % 2 === 0 || n < 2) continue;
      const s0 = Math.round(m * per) * step, s1 = Math.round((m + 1) * per) * step;
      const a = Math.max(0.02, s0), b = Math.min(w.len - 0.02, s1);
      if (crowned) k.box(w, a, b, 0, 0.09, first, zB - first, p.body2);
      else if (style === 'farmhouse' && !lite && b - a <= 16) {
        // a gabled bay: the stretch rises past the roof line under a gable of its own
        k.box(w, a, b, 0, 0.09, first, top - first + PARAPET, p.body2);
        const fr = new Frame(w), depth = Math.min(5, (b - a) * 0.6);
        const zE = top + PARAPET, pitch = Math.min(0.7, 2.6 / ((b - a) / 2));
        k.box(w, a, b, -depth, 0, top, PARAPET, p.body2);
        const rise = k.gable(fr, a, b, -0.09, depth, zE, pitch, 'd', { over: [0.2, 0.3], roof: p.crown, wall: p.body2, fascia: p.trim });
        if (rise > 1.5) k.window(w, (a + b) / 2, 0.7, zE + 0.3, zE + 0.3 + Math.min(0.9, rise - 0.9), { frame: p.frame }, 0.09);
      } else {
        const lift = style === 'modern' ? 0.55 : style === 'heritage' ? 0 : 0.35;
        k.box(w, a, b, 0, 0.09, first, top - first + PARAPET + lift, p.body2);
        if (lift) k.box(w, a - 0.04, b + 0.04, -0.3, 0.13, top + PARAPET + lift, 0.06, p.cap);
      }
    }
    // a belt course where the ground story's cladding meets the one above: the line every such building draws
    // The ground story's masonry is a wall with depth: its face stands SKIN proud of the windows, so
    // each opening is a true recess with jambs, a head and a sill of brick that catch their own shadow.
    const skinned = style !== 'heritage' && !lite && n >= 2 && first < zB && use !== 'amenity';
    // a facade detail, like the proud cladding above it: the building's solid, which the plan fixes, is unchanged
    const SKIN = 0.18;
    // the upper stories of an apartment block: the same construction, a thinner cladding skin
    const revealed = use === 'apartments' && style !== 'heritage' && !lite && n >= 2;
    const holes: Array<[number, number, number, number]> = [];
    if (style !== 'heritage' && !lite && n >= 2 && first < zB) k.box(w, -0.04 - (skinned ? SKIN : 0), w.len + 0.04 + (skinned ? SKIN : 0), 0, (skinned ? SKIN : 0) + 0.07, first - 0.1, 0.2, p.trim);
    if (style === 'heritage' && !lite) {
      // piers between the stretches, a stone band over the ground story, and a cornice
      for (let m = 0; m <= mods; m++) { const s = Math.min(w.len - 0.3, Math.max(0.3, Math.round(m * per) * step)); k.box(w, s - 0.3, s + 0.3, 0, 0.14, 0, top + PARAPET - 0.1, tone(p.body, 0.94)); }
      k.box(w, 0, w.len, 0, 0.18, first - 0.15, 0.3, p.accent);
      k.box(w, -0.05, w.len + 0.05, 0, 0.42, top + PARAPET - 0.2, 0.32, p.cap);
      k.box(w, 0, w.len, 0, 0.2, top + PARAPET - 0.55, 0.3, tone(p.cap, 0.92));
    }
    if (!lite && use !== 'amenity' && w.len > 6) {
      if (entryBay < 0) k.bed(w, 0.8, w.len - 0.8, 0.2, 1.3);
      else { const e = (entryBay + 0.5) * step; k.bed(w, 0.8, e - 2.6, 0.2, 1.3); k.bed(w, e + 2.6, w.len - 0.8, 0.2, 1.3); }
    }
    for (let b = 0; b < nb; b++) {
      const s = (b + 0.5) * step, m = modOf(b);
      const alt = mods >= 2 && (m + wi) % 2 === 1 && n >= 2;
      const proud = alt ? 0.09 : 0;
      // which bay of its stretch this is: the middle ones carry the balconies
      const inMod = b - Math.round(m * per), size = Math.round((m + 1) * per) - Math.round(m * per);
      const middle = size >= 3 ? inMod > 0 && inMod < size - 1 : size === 2 ? inMod === 0 : false;
      const balcony = !lite && alt && middle && use !== 'amenity';
      // parking levels under the homes: open concrete bays, drawn before anything else looks for a window there
      for (let st = 0; st < n; st++) {
        const z0 = st === 0 ? 0 : lv[st - 1] ?? first, z1 = lv[st] ?? top;
        if (k.shut?.(w, s, z0 + 0.8) === 'garage') k.garageBay(w, b * step, (b + 1) * step, z0, z1);
      }
      // the ground story: the entrance under a canopy, and tall windows
      const gTop = Math.min(first - 0.75, 3.15);
      if (b === entryBay && use !== 'amenity') {
        if (use === 'apartments' && !k.shut?.(w, s - .55, .06)) k.markSiteEntry(w, s - .55, .06);
        k.door(w, s - 0.55, 1.1, 0.06, 2.35, { frame: p.frame, leaf: p.frame, lite: true, sidelight: 1.1, transom: true });
        holes.push([s - 1.2, s + 1.2, 0, 2.95]);
        k.box(w, s - 2.3, s + 2.3, 0, 1.9, Math.min(first - 0.55, 3.2), 0.14, p.cap);
        for (const q of [s - 2.1, s + 2.1]) k.post(w, q, 1.75, 0, Math.min(first - 0.55, 3.2), 0.12, BLACK);
      } else if (use === 'amenity' || use === 'other' || (amenity?.hosted && entryBay >= 0 && Math.abs(b - entryBay) === 1 && opened(w, s, 0.8))) {
        const wd = Math.min(step - 0.7, 2.8);
        k.window(w, s, wd, 0.5, gTop, { frame: p.frame, grid: lite ? undefined : [3, 1], glazed: amenity?.hosted === true });
        if (wd >= 0.3) holes.push([s - wd / 2 - 0.06, s + wd / 2 + 0.06, 0.47, gTop + 0.04]);
      } else {
        const each = Math.min(1.0, (step - 1.3) / 2);
        if (each > 0.45) {
          k.windows(w, s, 2, each, 0.85, gTop, win);
          holes.push([s - each - 0.05 - 0.06, s + each + 0.05 + 0.06, 0.82, gTop + 0.04]);
        }
      }
      // the upper stories' openings, recorded where a window is actually drawn, for the reveal below
      const upper: Array<[number, number, number, number, number]> = [];
      for (let st = 1; st < n; st++) {
        const z0 = lv[st - 1] ?? first, z1 = lv[st] ?? top, head = Math.min(z1 - 0.35, z0 + 2.3);
        const crown = crowned && st === n - 1;
        if (crown) {
          // the top story is in the mansard: a dormer to a bay, clear of the corners
          const dw = Math.min(step - 0.9, 2.5);
          if (s - dw / 2 > inset + 0.5 && s + dw / 2 < w.len - inset - 0.5 && dw > 1.2) {
            if (lite) k.box(w, s - dw / 2, s + dw / 2, -inset - 0.05, 0.04, z0 + 0.12, z1 - z0 - 0.42, p.accent);
            else k.dormer(w, s, dw, z0, z1, inset, { wall: p.accent, lid: p.trim, panes: dw >= 2.2 ? 2 : 1, spec: win });
          }
        } else if (balcony) {
          const hw = Math.min(1.7, step / 2 - 0.25);
          // timber behind a balcony, in the contemporary style
          if (style === 'modern') k.box(w, s - hw, s + hw, 0, proud + 0.04, z0, z1 - z0, p.accent);
          k.balcony(w, s - hw, s + hw, 1.5, z0 + 0.03, { slab: p.slab, rail: p.railKind, railMat: p.rail });
          const back = style === 'modern' ? proud + 0.04 : proud;
          k.window(w, s - hw * 0.28, Math.min(1.7, hw * 1.05), z0 + 0.1, head, door, back);
          if (hw > 1.4) k.window(w, s + hw * 0.62, 0.7, z0 + 0.9, head, win, back);
        } else if (style === 'heritage') {
          k.window(w, s, Math.min(step - 1.5, 2.3), z0 + 0.75, head, win, proud);
        } else {
          const each = Math.min(0.95, (step - 1.4) / 2);
          if (each > 0.45) {
            k.windows(w, s, 2, each, z0 + 0.9, head, win, proud);
            if (revealed) {
              const total = 2 * each + 0.1;
              for (let i = 0; i < 2; i++) {
                const c = s - total / 2 + each / 2 + i * (each + 0.1);
                if (opened(w, c, z0 + 0.9)) upper.push([st, c - each / 2 - 0.06, c + each / 2 + 0.06, z0 + 0.87, head + 0.04]);
              }
            }
          }
        }
      }
      // Audit 664146b: upper windows read as glass painted on the wall. The upper stories' cladding is a
      // skin standing REVEAL proud of the windows, as the ground story's masonry is, so every opening is a
      // true recess with jambs, a head and a sill in the wall's own material that catch their own shadow.
      // A facade detail: the building's solid, which the plan fixes, is unchanged.
      if (revealed && !balcony) {
        const x0 = b * step - (b === 0 ? REVEAL : 0), x1 = (b + 1) * step + (b === nb - 1 ? REVEAL : 0);
        const mat = alt ? p.body2 : p.body;
        for (let st = 1; st < n; st++) {
          if (crowned && st === n - 1) continue;
          const z0 = lv[st - 1] ?? first, z1 = lv[st] ?? top;
          const skin = (s0: number, s1: number, za: number, zb: number) => {
            if (s1 - s0 > 0.02 && zb - za > 0.02) k.box(w, s0, s1, proud, proud + REVEAL, za, zb - za, mat);
          };
          let at = x0;
          for (const [, s0, s1, h0, h1] of upper.filter(h => h[0] === st).sort((u, v) => u[1] - v[1])) {
            skin(at, s0, z0, z1);
            skin(s0, s1, z0, h0);
            skin(s0, s1, h1, z1);
            at = Math.max(at, s1);
          }
          skin(at, x1, z0, z1);
        }
      }
    }
    if (skinned) {
      const H = first - 0.1;
      const open = holes.filter(h => h[1] > h[0]).sort((a, b) => a[0] - b[0]);
      let at = -SKIN;
      for (const [s0, s1, z0, z1] of open) {
        if (s0 - at > 0.02) k.box(w, at, s0, 0, SKIN, 0, H, p.base);
        if (z0 > 0.03) k.box(w, s0, s1, 0, SKIN, 0, z0, p.base);
        if (H - z1 > 0.03) k.box(w, s0, s1, 0, SKIN, z1, H - z1, p.base);
        at = Math.max(at, s1);
      }
      if (w.len + SKIN - at > 0.02) k.box(w, at, w.len + SKIN, 0, SKIN, 0, H, p.base);
    }
  });
  if (use === 'amenity' || lite) return;
  // on the roof: equipment set in from the longest wall, and the head of a stair
  let long: Wall | null = null;
  for (const w of walls) if (!long || w.len > long.len) long = w;
  if (!long || long.len < 14) return;
  const free = (c: V2) => inRing(c[0], c[1], outer) && !rings.slice(1).some(r => inRing(c[0], c[1], r));
  for (const t of [0.22, 0.5, 0.78]) {
    if (!free(on(long, long.len * t, -6.4)) || !free(on(long, long.len * t, -4.6))) continue;
    k.box(long, long.len * t - 1.3, long.len * t + 1.3, -6.9, -5.1, top, 1.25, UNIT);
    k.box(long, long.len * t - 1.0, long.len * t + 1.0, -6.6, -5.4, top + 1.25, 0.05, tone(UNIT, 0.6));
  }
  if (free(on(long, 3.2, -5)) && free(on(long, 1.8, -6.4))) k.box(long, 1.6, 4.8, -6.6, -3.4, top, 2.9, tone(p.body, 0.92));
}


