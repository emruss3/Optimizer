import { METERS_PER_FOOT as FT } from '../../../engine/units';
import { Frame, Kit, inRing, on, CONCRETE, mat, tone, type Mat, type Wall, type V2 } from '../ui/architecture/kit';
import { drawWindowRoom, type WindowRoom } from '../ui/architecture/windowRooms';
import type { Surface } from '../ui/renderModel';
import { type HomeDesign, type Point, type Rect, type Face, type Finish } from './originalDesigns';
import { drawOakviewRoof } from './oakviewRoof';
import { drawLanesPhotoFacade, entryPlinthDepthM, photoFacadeY } from './lanesPhotoFacades';
import { designBounds, floorBase, normal, pointOn, wallsFor, type WallRun } from './drawings';

export const canonicalFront: Wall = { a: [0, 0], t: [1, 0], n: [0, -1], len: 1 };
const surface: Record<Finish, Surface> = {
  lap: 'siding',
  brick: 'brick',
  board: 'batten',
  limewash: 'brick',
  stone: 'concrete',
  cedar: 'wood',
};
function color(hex: string, material: Surface = 'plain'): Mat {
  const n = parseInt(hex.slice(1), 16);
  return mat(n >> 16, (n >> 8) & 255, n & 255, material);
}
const ROOF = mat(79, 76, 71, 'shingle'),
  DARK_METAL = mat(54, 57, 60, 'metal'),
  METAL = mat(80, 83, 79, 'metal'),
  FRAME = mat(52, 58, 54, 'metalwork');
/**
 * A hip roof over the box [x0, x1] by [y0, y1] (local metres), eaves at z, sloping at `pitch` on all four sides
 * with `over` of overhang; the ridge runs along the longer side. A dark fascia finishes the eaves.
 */
function hipRoof(kit: Kit, f: Frame, x0: number, x1: number, y0: number, y1: number, z: number, pitch: number, over: number, roof: Mat, soffit?: Mat): void {
  const ze = z - over * pitch;
  x0 -= over; x1 += over; y0 -= over; y1 += over;
  const run = Math.min(x1 - x0, y1 - y0) / 2, top = ze + run * pitch;
  const P = (x: number, y: number, h: number) => { const q = f.p(x, y); return [q[0], q[1], h]; };
  if (y1 - y0 >= x1 - x0) {
    const cx = (x0 + x1) / 2, a = y0 + run, b = y1 - run;
    kit.flat([P(x0, y0, ze), P(x1, y0, ze), P(cx, a, top)], roof);
    kit.flat([P(x1, y1, ze), P(x0, y1, ze), P(cx, b, top)], roof);
    kit.flat([P(x0, y1, ze), P(x0, y0, ze), P(cx, a, top), P(cx, b, top)], roof);
    kit.flat([P(x1, y0, ze), P(x1, y1, ze), P(cx, b, top), P(cx, a, top)], roof);
  } else {
    const cy = (y0 + y1) / 2, a = x0 + run, b = x1 - run;
    kit.flat([P(x0, y1, ze), P(x0, y0, ze), P(a, cy, top)], roof);
    kit.flat([P(x1, y0, ze), P(x1, y1, ze), P(b, cy, top)], roof);
    kit.flat([P(x0, y0, ze), P(x1, y0, ze), P(b, cy, top), P(a, cy, top)], roof);
    kit.flat([P(x1, y1, ze), P(x0, y1, ze), P(a, cy, top), P(b, cy, top)], roof);
  }
  if (soffit && over > 0) {
    // Each hip plane owns one mitred strip. Its inside edge is the
    // authored wall line and its outside edge joins the existing fascia.
    const low = ze - 0.16, high = z - 0.16;
    const corners = [[x0,y0],[x1,y0],[x1,y1],[x0,y1]];
    const walls = [[x0+over,y0+over],[x1-over,y0+over],[x1-over,y1-over],[x0+over,y1-over]];
    for (let i = 0; i < 4; i++) {
      const n = (i + 1) % 4;
      kit.flat([P(corners[i][0],corners[i][1],low),P(walls[i][0],walls[i][1],high),
        P(walls[n][0],walls[n][1],high),P(corners[n][0],corners[n][1],low)],soffit);
    }
  }
  const fascia = tone(roof, 0.8);
  for (const edge of Object.values(f.faces(x0, x1, y0, y1))) kit.box(edge, 0, edge.len, -0.02, 0.04, ze - 0.16, 0.16, fascia);
}
/**
 * A canted bay on the street face over its room's rectangle: the front corners cut back `cant` feet at 45 degrees,
 * a window in each face, a closed underside and a low roof back to the wall.
 */
function drawBay(kit: Kit, f: Frame, home: HomeDesign, frame: Mat, trim: Mat, wall: Mat, roof: Mat): void {
  const bay = home.bay!, room = home.levels[bay.level]?.rooms.find(r => r.name === bay.room);
  if (!room) return;
  const [x, y, w, d] = room.rect, c = Math.min(bay.cant, d, w / 3);
  const z0 = floorBase(home, bay.level) * FT, z1 = z0 + home.heights[bay.level]! * FT;
  const yw = y + d; // the wall line the bay stands out from
  const pts: Point[] = [[x, yw], [x + c, y], [x + w - c, y], [x + w, yw]];
  const centre = f.p((x + w / 2) * FT, (yw + 10) * FT);
  const run = (p: Point, q: Point): Wall => {
    const a = f.p(p[0] * FT, p[1] * FT), b = f.p(q[0] * FT, q[1] * FT);
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]), t: V2 = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
    let n: V2 = [t[1], -t[0]];
    if (n[0] * (a[0] - centre[0]) + n[1] * (a[1] - centre[1]) < 0) n = [-n[0], -n[1]];
    return { a, len, t, n };
  };
  const sill = z0 + bay.sill * FT, head = z0 + bay.head * FT;
  pts.slice(0, 3).forEach((p, i) => {
    const face = run(p, pts[i + 1]!), width = (i === 1 ? bay.front : bay.side) * FT, s = face.len / 2;
    const a = Math.max(0.05, s - width / 2), b = Math.min(face.len - 0.05, s + width / 2);
    kit.box(face, 0, a, -0.15, 0, z0, z1 - z0, wall, 'body');
    kit.box(face, b, face.len, -0.15, 0, z0, z1 - z0, wall, 'body');
    kit.box(face, a, b, -0.15, 0, z0, sill - z0, wall, 'body');
    kit.box(face, a, b, -0.15, 0, head, z1 - head, wall, 'body');
    kit.window(face, s, b - a, sill, head, { frame, sill: trim, casing: trim, grid: i === 1 ? [2, 2] : [1, 2], glazed: true,
      ...(home.exteriorDetail ? { insetJoinery: true, photoGlass: true, daylightRecess: { setback: 0.09, mullionWidth: 0.017 } } : {}),
      interiorDepth: 0.31 });
    if (home.exteriorDetail?.pilot === 'lantern' && !kit.lite) {
      const left = Math.max(0, a - 0.055), right = Math.min(face.len, b + 0.055);
      kit.box(face, left, right, 0.003, 0.092, sill - 0.079, 0.038, tone(trim, 0.84));
      kit.box(face, 0, face.len, 0.002, 0.084, z0 + 0.132, 0.031, tone(trim, 0.84));
      kit.box(face, 0, face.len, 0.004, 0.084, z1 - 0.024, 0.026, tone(roof, 0.86));
    }
    // a band of trim at the foot and the head of the bay
    kit.box(face, 0, face.len, -0.02, 0.04, z0 - 0.02, 0.16, trim);
    kit.box(face, 0, face.len, -0.02, 0.05, z1 - 0.18, 0.18, trim);
  });
  // the closed underside, and a low roof from the bay's eaves back to the wall
  kit.flat(pts.map(p => f.p3(p[0] * FT, p[1] * FT, z0 - 0.02)), trim);
  const o = 0.42, rise = 0.75, zr = z1 + 0.02;
  const P = (px: number, py: number, h: number) => f.p3(px * FT, py * FT, h);
  kit.flat([P(x - o, yw, zr), P(x + c - o * 0.4, y - o, zr), P(x + c, yw, zr + rise)], roof);
  kit.flat([P(x + c - o * 0.4, y - o, zr), P(x + w - c + o * 0.4, y - o, zr), P(x + w - c, yw, zr + rise), P(x + c, yw, zr + rise)], roof);
  kit.flat([P(x + w - c + o * 0.4, y - o, zr), P(x + w + o, yw, zr), P(x + w - c, yw, zr + rise)], roof);
}
const inside = (p: Point, r: Rect) => p[0] >= r[0] && p[0] <= r[0] + r[2] && p[1] >= r[1] && p[1] <= r[1] + r[3];
function face(frame: Frame, w: WallRun): Wall {
  const p = pointOn(w, w.lo),
    q = pointOn(w, w.hi),
    a = frame.p(p[0] * FT, p[1] * FT),
    b = frame.p(q[0] * FT, q[1] * FT);
  const len = (w.hi - w.lo) * FT;
  const [nx, ny] = normal[w.face],
    outer: V2 = [nx * frame.w.t[0] - ny * frame.w.n[0], nx * frame.w.t[1] - ny * frame.w.n[1]];
  return { a, len, t: [(b[0] - a[0]) / len, (b[1] - a[1]) / len], n: outer };
}
/** At a convex corner the adjacent wall must take half of the inner joint, not cover the other wall's face. */
function cornersOf(w: WallRun, walls: WallRun[]): [boolean, boolean] {
  const axis: Point = w.face === 'front' || w.face === 'back' ? [1, 0] : [0, 1];
  return ([w.lo, w.hi] as const).map((at, end) => {
    const point = pointOn(w, at);
    const sign = end === 0 ? -1 : 1;
    return walls.some(other => {
      const n = normal[other.face];
      if ((n[0] * axis[0] + n[1] * axis[1]) * sign !== 1) return false;
      const a = pointOn(other, other.lo), b = pointOn(other, other.hi);
      const joined = (p: Point) => Math.hypot(p[0] - point[0], p[1] - point[1]) < 1e-6;
      const into = (p: Point) => (p[0] - point[0]) * normal[w.face][0] + (p[1] - point[1]) * normal[w.face][1] < 0;
      return (joined(a) && into(b)) || (joined(b) && into(a));
    });
  }) as [boolean, boolean];
}

/** Solid curved spandrel and soffit with a broad head and rounded shoulders. */
function drawBalconyArch(kit: Kit, wall: Wall, left: number, right: number, top: number, rise: number, finish: Mat) {
  const shoulder = Math.min(rise, (right - left) / 3);
  if (shoulder <= 0) return;
  const spring = top - 0.09 - rise;
  const front = -0.025, back = -0.255;
  const p = (s: number, d: number, z: number) => [...on(wall, s, d), z];
  const stops = Array.from({length: 13}, (_, i) => left + shoulder * (1 - Math.cos(i * Math.PI / 24)));
  stops.push(...Array.from({length: 13}, (_, i) => right - shoulder * (1 - Math.cos((12 - i) * Math.PI / 24))));
  const edge = (s: number) => {
    const u = Math.min(1, Math.min(s - left, right - s) / shoulder);
    return spring + rise * Math.sqrt(Math.max(0, 1 - (1 - u) ** 2));
  };
  for (let i = 1; i < stops.length; i++) {
    const a = stops[i - 1]!, b = stops[i]!;
    if (b - a < 1e-6) continue;
    const za = edge(a), zb = edge(b);
    kit.flat([p(a, front, za), p(b, front, zb), p(b, front, top), p(a, front, top)], finish);
    kit.flat([p(b, back, zb), p(a, back, za), p(a, back, top), p(b, back, top)], finish);
    kit.flat([p(a, front, za), p(a, back, za), p(b, back, zb), p(b, front, zb)], finish);
  }
}

/** Geometry for the folded metal seams survives both live and offline views. */
function standingSeam(kit: Kit, f: Frame, x0: number, x1: number, lip: number, back: number, z0: number, z1: number, roof: Mat, fascia: Mat) {
  kit.shed(f, x0, x1, lip, back, z0, z1, roof, fascia);
  const n = Math.max(2, Math.round((x1 - x0) / 0.42));
  for (let i = 1; i < n; i++) {
    const x = x0 + (x1 - x0) * i / n;
    const a = f.p3(x, lip, z0), b = f.p3(x, back, z1);
    kit.flat([a, b, [b[0], b[1], b[2] + 0.018], [a[0], a[1], a[2] + 0.018]], tone(roof, 0.62));
  }
}

export function drawHome(kit: Kit, home: HomeDesign, front: Wall = canonicalFront, exposedEnds: Face[] = []) {
  const f = new Frame(front),
    [body, trimColor, accentColor] = home.palette;
  const detail = home.exteriorDetail;
  kit.clearResidentialWindows = !!detail?.materialRelief;
  const pilot = detail?.pilot;
  const envelope = detail?.envelopeFinish;
  const finish = detail?.oakviewJoinery ? 'stone' : detail?.frontageFinish ?? (envelope ? 'painted' : undefined);
  const trim = color(trimColor),
    accent = color(accentColor, 'wood');
  const frontageTrim = finish === 'iron' ? color('#46433d', 'metalwork')
    : finish === 'stone' ? color('#b2a58d', 'concrete')
    : finish === 'timber' ? color('#998064', 'wood') : tone(trim, 0.93);
  // what the design's own pictures fix: the roof, the window frames, the entry door
  const roofMat = home.roof === 'metal' ? DARK_METAL : envelope ? { ...ROOF, surface: 'residential-shingle' as const } : ROOF,
    porchMetal = home.roof === 'metal' ? DARK_METAL : METAL,
    frame = home.windowFrame && !home.e2PhotoFront ? color(home.windowFrame, 'metalwork') : FRAME,
    entryLeaf = home.entryDoor ? color(home.entryDoor, home.e2PhotoFront ? 'plain' : 'wood') : accent;
  const wallMat = (finish: Finish) =>
    finish === 'brick'
      ? color(home.attached ? body : '#976f59', 'brick')
      : finish === 'cedar'
        ? mat(151, 118, 83, 'wood')
        : finish === 'stone' && detail?.masonry === 'ashlar' ? mat(188, 175, 152, 'ashlar')
          : finish === 'stone'
          ? (home.exteriorBalconies?.some(b => b.archShoulderFt != null) ? mat(231, 224, 214, 'ashlar') : mat(175, 162, 141, 'concrete'))
          : color(body, surface[finish]);
  const photo = home.e2PhotoFront;
  const bPhoto = home.bPhotoFront;
  const bDetail = home.bFrontDetail;
  const bStreet = home.bStreetPhoto;
  const bFrame = color('#303332', 'metalwork');
  const bBrick = color('#e4d9c2', 'brick');
  const bBlue = color('#728794', 'siding');
  const bSand = color('#ae9875', 'batten');
  const bCase = color('#ad9d82');
  const darkRoof = color('#43606d');
  const photoTrim = color('#7f846d');
  const photoShake = color('#9ba389', 'shake-cladding');
  const photoWindow = color('#272b2c', 'metalwork');
  const streetFinish = home.frontFinishStudy;
  const streetFascia = streetFinish === 'recessed-balcony' ? FRAME : streetFinish === 'quiet-trim' ? tone(trim, 0.76) : trim;
  const ring = ([x, y, w, d]: Rect) => f.ring(x * FT, (x + w) * FT, y * FT, (y + d) * FT);
  const plinthFt = entryPlinthDepthM(home) / FT;
  let roomViews = 0;
  const dressed = new Set<string>();
  for (let floor = 0; floor < home.levels.length; floor++) {
    const capped = home.volumes.find(v => v.eave != null && floor === v.first + v.count - 1);
    const base = floorBase(home, floor) * FT,
      top = base + (capped ? capped.eave! : home.heights[floor]!) * FT;
    for (const room of home.levels[floor]!.rooms) {
      const garage = room.name === 'Garage',
        z = garage ? 0.1 : base;
      const [x, y, w, d] = room.rect;
      const wing = home.rearLoadPrecedent && floor > 0
        ? home.volumes.find(v => floor >= v.first && floor < v.first + v.count && inside([x + w / 2, y + d / 2], v.rect))
        : undefined;
      // A thin rim behind the façade. The old coplanar trim at the slab edge fought the cladding
      // below it, leaving white flashes between stories. An exposed cantilever keeps its own finish.
      // Keep the interior floor rim behind the skin on suburban plans too.
      // Its old exposed face was exactly coplanar with lower-story cladding,
      // producing a false dark belt in the path-traced exterior.
      const inset = floor > 0 && (wing || !home.rearLoadPrecedent) ? Math.min(0.03 / FT, w / 4, d / 4) : 0;
      const slab = (left: number, front: number, width: number, depth: number) => {
        // The street finish already fills this strip down to grade. End the slab
        // at its back face so concrete and cladding never share the exterior.
        const rim = floor === 0 && front === 0 ? plinthFt : 0;
        if (width <= 2 * inset || depth <= 2 * inset + rim) return;
        kit.prism(
          ring([left + inset, front + inset + rim, width - 2 * inset, depth - 2 * inset - rim]),
          floor === 0 ? 0 : z - 0.11,
          floor === 0 ? z : 0.11,
          floor === 0 ? mat(150, 139, 124, 'concrete') : wing ? wallMat(wing.finish) : trim,
          'base',
        );
      };
      if (home.lanesPhotoFacade === 'A' && floor > 0 && y < 0) {
        // The projecting floor only occupies the balcony bay. Behind the
        // stone tower, slabs start at the tower wall rather than crossing it.
        const split = home.volumes[0]!.rect[2] * 0.57;
        const bayW = Math.max(0, Math.min(w, split - x));
        slab(x, y, bayW, d);
        slab(x + bayW, 0, w - bayW, y + d);
      } else slab(x, y, w, d);
    }
    const deck = !home.lanesPhotoFacade && home.balconyScreen?.level === floor
      ? home.levels[floor]!.rooms.find(r => r.name === 'Covered balcony') : undefined;
    const bayHere = home.bay?.level === floor ? home.bay : undefined;
    const walls = wallsFor(home, floor, exposedEnds).filter(e =>
      !(bayHere && e.room === bayHere.room) &&
      !(home.lanesPhotoFacade && e.face === 'front' && !e.other && Math.abs(e.fixed - photoFacadeY(home, floor)) < 0.002) &&
      (deck ? (e.other === deck.name || (e.room === deck.name ? !!e.other : !e.other)) : !e.other),
    );
    for (const w of walls) {
      const wall = face(f, w),
        mid = pointOn(w, (w.lo + w.hi) / 2);
      const n = normal[w.face],
        inner: Point = [mid[0] - n[0] * 0.01, mid[1] - n[1] * 0.01];
      const wing = home.volumes.find(
        (v) => floor >= v.first && floor < v.first + v.count && inside(inner, v.rect),
      );
      const streetFace = w.face === 'front' && !w.other && !!streetFinish;
      const photoFace = photo && streetFace;
      const bFront = bPhoto && streetFace;
      // Only carry the material around the street corner visible in the built photo.
      const bSide = bDetail && !w.other && w.face === 'left';
      const bCoveredWall = bDetail && deck && (w.room === deck.name || w.other === deck.name);
      const bJoinery = bDetail && (bFront || bSide);
      const fSide = home.fStreetPhoto && floor === 0 && !w.other && w.face === 'left';
      const aLowerStone = home.lanesPhotoFacade === 'A' && floor === 0 && !w.other && w.face !== 'right';
      const material = aLowerStone ? color('#c3b59a', 'ashlar') : home.lanesPhotoFacade === 'A' && w.face === 'right' ? color(body, 'siding') : fSide ? color('#e2dcd2', 'siding') : bCoveredWall ? bBlue
        : (bFront || bSide) && floor === 0 ? bBrick
        : bSide || bFront && floor === 1 ? bBlue
        : photoFace && floor === 2 ? photoShake
        : photoFace && floor === 1 ? color('#e3dac5', 'siding')
        : wallMat(streetFace && floor > 0 && streetFinish === 'recessed-balcony' ? 'board' : wing?.finish ?? 'lap'),
        z = w.room === 'Garage' ? 0.1 : base;
      const [miterStart, miterEnd] = cornersOf(w, walls);
      const aSetback = home.lanesPhotoFacade === 'A' && !w.other && floor > 0 && w.face === 'right' ? -0.04 / FT : w.lo;
      const bodySegment = (a: number, b: number, bottom: number, end: number) => {
        const photoRoofReturn = home.fPhotoFinish && floor === 2 && !w.other && (w.face === 'left' || w.face === 'right')
          ? home.volumes.find(v => v.first === 2)!.rect[1] + 2.80 : w.lo;
        const s0 = (Math.max(a, photoRoofReturn, aSetback) - w.lo) * FT, s1 = (b - w.lo) * FT, depth = 0.15;
        if (s1 - s0 < 0.01) return;
        const first = a === w.lo && miterStart, last = b === w.hi && miterEnd;
        const cut = Math.min(depth, (s1 - s0) / (first && last ? 2.01 : 1.01));
        kit.prism([
          on(wall, s0), on(wall, s1),
          on(wall, s1 - (last ? cut : 0), -depth), on(wall, s0 + (first ? cut : 0), -depth),
        ], bottom, end - bottom, material, 'body');
      };
      let low = w.lo;
      for (const c of w.cuts.filter(c => c.at - c.width / 2 >= aSetback - 1e-7).sort((a, b) => a.at - b.at)) {
        const a = c.at - c.width / 2,
          b = c.at + c.width / 2,
          s = (c.at - w.lo) * FT,
          width = c.width * FT,
          sill = z + c.sill * FT,
          head = z + c.head * FT;
        bodySegment(low, a, z, top);
        bodySegment(a, b, z, sill);
        bodySegment(a, b, head, top);
        low = b;
        if (c.kind === 'window') {
          const room = home.levels[floor]!.rooms.find(r => r.name === w.room);
          const kind = /^bedroom \d+$/i.test(w.room) ? 'bedroom' : /living room|family room|great room|sitting|study/i.test(w.room) ? 'living' : null;
          const depth = room ? (w.face === 'front' || w.face === 'back' ? room.rect[3] : room.rect[2]) * FT : 0;
          const key = `${floor}|${w.room}`;
          const view: WindowRoom | null = !kit.lite && kind && (w.face === 'front' || w.face === 'back') &&
            width >= 0.74 && head - sill >= 0.42 && depth >= 1.06 && roomViews < 5 && !dressed.has(key)
            ? {
                left: Math.max(s - width / 2 - 0.58, ((room?.rect[0] ?? w.lo) - w.lo) * FT + 0.025),
                right: Math.min(s + width / 2 + 0.58, ((room ? room.rect[0] + room.rect[2] : w.hi) - w.lo) * FT - 0.025),
                depth: Math.min(depth - 0.18, 1.95), floor: z, ceiling: top, kind,
              }
            : null;
          if (view) { drawWindowRoom(kit, wall, view); dressed.add(key); roomViews++; }
          const insetJoinery = !w.other && (!!detail || w.face === 'front' || w.face === 'back');
          const masonry = wing?.finish === 'brick' || wing?.finish === 'stone' || (!!detail && wing?.finish === 'limewash');
          // The supplied streetscape is readable in shade because these
          // profiles make real highlights. Keep all metal and sill blocks
          // outside the existing glazing aperture, not painted on the pane.
          if (!photoFace && !bJoinery && streetFace && !kit.lite && floor > 0 && head - sill > 0.42) {
            const left = Math.max(0, s - width / 2 - 0.09);
            const right = Math.min(wall.len, s + width / 2 + 0.09);
            const casing = streetFinish === 'contrasting-trim' ? trim : tone(trim, 0.82);
            kit.box(wall, left, right, 0.02, 0.23, sill - 0.105, 0.086, casing);
            kit.box(wall, left, right, 0.025, 0.185, head + 0.028, 0.024, streetFascia);
          }
          if (photoFace && floor === 0 && !kit.lite)
            kit.box(wall, s - width / 2 - 0.06, s + width / 2 + 0.06, 0, 0.06, head + 0.015, 0.14, color('#55473b', 'wood'));
          if (finish && !kit.lite && !w.other && (w.face === 'front' || pilot || envelope)) {
            // Give the opening a projecting drip and a stepped sill, without
            // moving the window or extending the end trims through a party wall.
            const l = Math.max(0.015, s - width / 2 - 0.08);
            const r = Math.min(wall.len - 0.015, s + width / 2 + 0.08);
            kit.box(wall, l, r, -0.008, finish === 'stone' ? 0.122 : 0.091, sill - 0.082, 0.052, frontageTrim);
            if (top - head > 0.09) {
              const h = finish === 'stone' ? 0.068 : 0.044;
              kit.box(wall, l, r, 0.004, 0.056, head + 0.01, h, frontageTrim);
              kit.box(wall, l, r, 0.012, 0.083, head + h + 0.006, 0.014, tone(frontageTrim, 1.05));
            }
          }
          kit.window(wall, s, width, sill, head, {
            frame: photoFace ? photoWindow : bJoinery ? bFrame : frame,
            sill: photoFace ? photoWindow : bJoinery ? bFrame : masonry ? mat(177, 161, 138, 'concrete') : trim,
            ...(insetJoinery
              ? { insetJoinery: true, casing: photoFace ? photoWindow : bJoinery ? bFrame : masonry ? mat(162, 147, 126, 'concrete') : trim }
              : home.windowFrame ? { casing: trim } : {}),
            grid: photoFace ? (c.width >= 4 ? [4, 3] : [2, 3]) : bStreet && bFront && floor === 1 && c.width > 8 ? [3, 2] : bJoinery ? [2, 2] : c.width >= 4 ? [2, 2] : [1, 2],
            glazed: true,
            ...(detail ? { daylightRecess: {
              setback: masonry ? 0.17 : pilot === 'lantern' ? 0.088 : 0.115,
              mullionWidth: pilot || envelope ? 0.025 : 0.018,
              ...(pilot || envelope ? { wall: tone(trim, detail.materialRelief ? 0.88 : 0.68) } : {}),
            }, photoGlass: true } : {}),
            interiorDepth: detail ? 0.42 : 0.31,
            roomBehindGlass: !!view,
          });
        } else if (c.kind === 'garage') {
          const depth = detail ? -0.15 : home.garageDoor === 'solid-sectional' ? -0.065 : 0;
          if (detail && !kit.lite) {
            for (const edge of [s - width / 2, s + width / 2])
              kit.box(wall, edge - 0.028, edge + 0.028, depth, 0.025, z, head - z, trim);
            kit.box(wall, s - width / 2 - 0.07, s + width / 2 + 0.07, depth, 0.085, head, 0.083, trim);
            if (pilot || envelope) {
              const left = Math.max(0, s - width / 2 - 0.1), right = Math.min(wall.len, s + width / 2 + 0.1);
              kit.box(wall, left, right, -0.018, 0.095, head + 0.085, 0.046, frontageTrim);
              kit.box(wall, left, right, -0.12, 0.042, z - 0.03, 0.03, CONCRETE);
            }
          }
          kit.garage(wall, s - width / 2, s + width / 2, z, head - z, {
            frame: trim,
            leaf: detail?.garage === 'dark' ? color('#41423e', 'metalwork') : detail?.garage === 'wood' ? color('#806755', 'wood')
              : detail?.garage === 'painted' ? color(accentColor) : tone(accent, 0.85),
            lites: home.garageDoor !== 'solid-sectional',
            rows: 4,
            ...(detail?.joinery ? { sectional: detail.joinery } : {}),
          }, depth);
          kit.lamp(wall, s + width / 2 + 0.22, head - 0.3);
        } else if (c.kind === 'garden' && deck && (w.room === deck.name || w.other === deck.name)) {
          const side = w.room === deck.name ? { ...wall, n: [-wall.n[0], -wall.n[1]] as V2 } : wall;
          kit.window(side, s, width, z + 0.025, head, bDetail
            ? { frame: bFrame, casing: bFrame, grid: [3, 2], glazed: true, interiorDepth: 0.45 }
            : { frame, grid: [2, 1], glazed: true });
        } else if (detail && c.kind === 'garden' && (width > 1.45 || detail.oakviewJoinery)) {
          // Large garden openings are glazed patio door assemblies, not solid entry doors.
          kit.window(wall, s, width, z + 0.025, head, {
            frame, casing: trim, sill: frame, insetJoinery: true, glazed: true, photoGlass: true,
            grid: [width > 2.35 ? 3 : 2, 1], interiorDepth: 0.48,
            daylightRecess: { setback: 0.10, mullionWidth: 0.032 },
          });
          kit.box(wall, s - width / 2, s + width / 2, -0.10, 0.09, z - 0.025, 0.05, CONCRETE);
        } else {
          const photoEntry = photoFace && c.kind === 'entry';
          const bEntry = bJoinery && c.kind === 'entry';
          const recessedEntry = !!detail && (c.kind === 'entry' || ((pilot === 'cottage' || envelope) && c.kind === 'garden'));
          const entryRecess = recessedEntry ? -0.115 : 0;
          if (recessedEntry && !kit.lite) {
            for (const edge of [s - width / 2, s + width / 2])
              kit.box(wall, edge - 0.025, edge + 0.025, entryRecess, 0.035, z, head - z, trim);
            kit.box(wall, s - width / 2, s + width / 2, entryRecess, 0.06, head, 0.045, trim);
          }
          kit.door(wall, s, width, z, head - z, {
            frame: photoEntry ? entryLeaf : bEntry ? bFrame : trim, leaf: c.kind === 'entry' || (c.kind === 'garden' && home.entryDoor) ? entryLeaf : accent,
            retainEntryDetail: c.kind === 'entry' && !w.other && w.face === 'front',
            lite: !bEntry && !(c.kind === 'entry' && home.entryDoor), ...(photoEntry || bEntry || recessedEntry ? { narrowLite: true } : {}),
            ...(detail?.oakviewJoinery && c.kind === 'entry' ? { trueGlazedLeaf: true } : {}),
          }, entryRecess);
          if (photoEntry && !kit.lite)
            kit.box(wall, s - width / 2 - 0.1, s + width / 2 + 0.1, 0, 0.065, head + 0.08, 0.13, color('#55473b', 'wood'));
          if (c.kind === 'entry') {
            kit.lamp(wall, s + width / 2 + 0.18, head - 0.22);
            if (finish && !kit.lite) {
              const left = Math.max(0.012,s-width/2-0.105), right = Math.min(wall.len-.012,s+width/2+.105);
              if (top-head>.12)
                kit.box(wall,left,right,.01,.084,head+.057,.065,frontageTrim);
              kit.box(wall,left,right,entryRecess,.021,z-.022,.022,mat(150,143,129,'concrete'));
            }
          }
        }
      }
      bodySegment(low, w.hi, z, top);
    }
    // Clad soffit and drip flashing only where an authored floor actually
    // cantilevers beyond the wall below. No extra bay or overhang is invented.
    if (floor > 0 && !kit.lite && home.lanesPhotoFacade !== 'A' && home.lanesPhotoFacade !== 'G') {
      for (const v of home.volumes.filter(wing => wing.first === floor)) {
        const [x, y, width, depth] = v.rect;
        const below = home.volumes.find(wing =>
          wing.first + wing.count === floor && inside([x + width / 2, y + depth / 2], wing.rect));
        if (!below) continue;
        const [bx, by, bw] = below.rect;
        const start = Math.max(x, bx) * FT, end = Math.min(x + width, bx + bw) * FT;
        if (end - start < 0.6 || (by - y) * FT <= 0.12) continue;
        const exposed = f.faces(start, end, y * FT, by * FT).front;
        const [a, b, c, d] = f.ring(start, end, y * FT, by * FT);
        kit.flat([a, d, c, b].map(p => [p![0], p![1], base - 0.113]), tone(trim, 0.72));
        kit.box(exposed, 0, exposed.len, -0.025, 0.025, base - 0.119, 0.078, tone(trim, 0.88));
      }
    }
    if (deck && home.balconyScreen) {
      const [x, y, w, d] = deck.rect.map(c => c * FT) as Rect;
      const edges = f.faces(x, x + w, y, y + d);
      const front = edges.front;
      const { width, openingAt, openingWidth } = home.balconyScreen;
      const screen = width * FT, a = (openingAt - openingWidth / 2) * FT, b = (openingAt + openingWidth / 2) * FT;
      const sill = base + 2.8 * FT, head = base + (bPhoto ? 7.45 : 6.9) * FT, batten = bPhoto ? bSand : wallMat('board');
      const porchTrim = bPhoto ? bCase : trim;
      if (bPhoto) {
        const lower = floorBase(home, floor - 1) * FT;
        // Panel the left middle bay around its existing windows, preserving the exact openings.
        const leftEnd = screen - 0.045;
        const middleFront = home.volumes.find(v => v.first === floor - 1)!.rect[1] * FT;
        const wall = f.faces(x, x + screen, middleFront, middleFront + 1).front;
        const cladding = (start: number, end: number, z: number, h: number) =>
          kit.box(wall, start, Math.min(end, leftEnd), 0.005, 0.028, z, h, bSand);
        const openings = home.facadeWindows!.filter(c => c.face === 'front' && c.level === floor - 1 && c.at * FT < leftEnd);
        let start = 0;
        for (const cut of openings) {
          const a = (cut.at - cut.width / 2) * FT, b = (cut.at + cut.width / 2) * FT;
          cladding(start, a, lower, base - lower);
          cladding(a, b, lower, cut.sill * FT - 0.06);
          cladding(a, b, lower + cut.head * FT + 0.04, base - lower - cut.head * FT - 0.04);
          start = b;
        }
        cladding(start, leftEnd, lower, base - lower);
      }
      kit.box(front, 0, screen, -0.12, 0, base, sill - base, batten);
      kit.box(front, 0, screen, -0.12, 0, head, top - head, batten);
      kit.box(front, 0, a, -0.12, 0, sill, head - sill, batten);
      kit.box(front, b, screen, -0.12, 0, sill, head - sill, batten);
      kit.box(front, a, b, -0.13, 0.04, sill, 0.05, porchTrim);
      kit.box(front, a, b, -0.13, 0.04, head - 0.05, 0.05, porchTrim);
      if (bStreet) {
        // Flat trim and a recessed downlight in each bay of the photographed porch.
        const caseMat = color('#d8cdb7');
        for (const s of [a, b]) kit.box(front, s - 0.042, s + 0.042, -0.015, 0.048, sill - 0.055, head - sill + 0.11, caseMat);
        for (const z of [sill - 0.055, head]) kit.box(front, a - 0.042, b + 0.042, -0.012, 0.053, z, 0.055, caseMat);
        if (!kit.lite) for (const s of [(a + b) / 2, (screen + front.len) / 2]) {
          const circle = (radius: number, height: number) => Array.from({ length: 16 }, (_, i) => {
            const theta = i * Math.PI / 8;
            return f.p3(x + s + radius * Math.cos(theta), y + 0.78 + radius * Math.sin(theta), height);
          });
          kit.flat(circle(0.071, top - 0.096), color('#80766a'));
          kit.flat(circle(0.052, top - 0.098), color('#e9d8b5', 'interior-light'));
        }
        const y2 = home.volumes.find(v => v.first === floor - 1)!.rect[1] * FT;
        const w2 = f.faces(x, x + w, y2, y2 + 1).front;
        const group = home.facadeWindows!.find(win => win.level === floor - 1 && win.width > 8)!;
        const low = (group.at - group.width / 2) * FT - 0.09, high = (group.at + group.width / 2) * FT + 0.09;
        const ledge = (floorBase(home, floor - 1) + group.sill) * FT - 0.09;
        kit.box(w2, low, high, 0.01, 0.18, ledge, 0.09, color('#a18d6c', 'wood'));
        if (!kit.lite) for (let i = 0; i < 7; i++) {
          const t = low + 0.14 + (high - low - 0.28) * i / 6;
          kit.box(w2, t - 0.055, t + 0.055, 0.043, 0.15, ledge + 0.064, 0.045, color(i % 2 ? '#5c6841' : '#696443', 'mulch'));
        }
      }
      if (bDetail) {
        // Deep jambs on the screen, and a real soffit and header for the open bay.
        for (const at of [a, b - 0.05]) kit.box(front, at, at + 0.05, -0.23, 0.045, sill, head - sill, porchTrim);
        kit.box(front, screen, front.len, -0.22, 0.03, top - 0.26, 0.26, porchTrim);
        kit.prism(f.ring(x, x + w, y + 0.015, y + d - 0.015), top - 0.09, 0.08, color('#ab9476', 'wood'), 'detail');
        kit.box(front, screen, front.len - 0.015, -0.05, 0.035, base - 0.1, 0.15, bBlue);
      }
      kit.rail(front, screen + 0.04, front.len - 0.06, -0.14, base, 'bars', bStreet ? color('#737c7b', 'metalwork') : FRAME);
      for (const edge of [edges.left, edges.right]) {
        kit.rail(edge, 0.09, edge.len - 0.09, -0.14, base, 'bars', FRAME);
        kit.post(edge, edge.len / 2, -0.13, base, top - base, 0.15, porchTrim);
      }
      kit.post(front, front.len - 0.12, -0.1, base, top - base, 0.19, porchTrim);
      kit.gable(f, x, x + screen, y - 0.12, y + 0.9, top, 4 / 12, 'd',
        { over: [0.08, 0.09], roof: ROOF, fascia: bPhoto ? porchTrim : streetFinish ? streetFascia : trim, wall: batten, ends: [true, false] });
    }
  }
  for (const b of home.exteriorBalconies ?? []) {
    const [x,y,w,d] = b.rect;
    const base = floorBase(home, b.level) * FT;
    const top = floorBase(home, b.level + 1) * FT;
    const front = f.faces(x * FT, (x + w) * FT, y * FT, (y + d) * FT).front;
    const porchTrim = photo ? photoTrim : trim;
    kit.prism(ring(b.rect), base - (photo ? 0.38 : 0.17), photo ? 0.38 : 0.17, porchTrim, 'base');
    kit.rail(front, 0.09, front.len - 0.09, -0.12, base, 'bars', FRAME);
    for (const [i, side] of ['left', 'right'].entries()) {
      const end = y + b.sideReturns[i]!;
      const wall = f.faces(x * FT, (x + w) * FT, y * FT, end * FT)[side as 'left' | 'right'];
      kit.rail(wall, 0.09, wall.len - 0.09, -0.12, base, 'bars', FRAME);
    }
    const postWidth = b.archShoulderFt ? 0.23 : 0.17;
    for (const at of b.posts) kit.post(front, at * FT, -0.14, base, top - base, postWidth, porchTrim);
    if (b.archShoulderFt) for (let i = 1; i < b.posts.length; i++) {
      const a = b.posts[i - 1]! * FT + postWidth / 2;
      const c = b.posts[i]! * FT - postWidth / 2;
      drawBalconyArch(kit, front, a, c, top - 0.39, b.archShoulderFt * FT, porchTrim);
    }
    if (photo) {
      const width0 = (x - 0.21) * FT, width1 = (x + w + 0.21) * FT;
      const topFront = home.volumes.find(v => v.first === b.level + 1)!.rect[1] * FT;
      const lip = Math.min((y - 1.85) * FT, topFront - 0.12);
      const zLow = top - 0.25, zHigh = top + 0.29;
      const roof = color('#62616a', 'metalwork');
      standingSeam(kit, f, width0, width1, lip, topFront + 0.035, zLow, zHigh, roof, tone(photoTrim, 0.74));
      kit.prism(ring([x - 0.06, y - 0.06, w + 0.12, d]), top - 0.39, 0.13, color('#574b3a', 'wood'), 'detail');
    } else {
      kit.prism(ring([x - 0.19, y - 0.38, w + 0.38, d + 0.38]), top - 0.39, 0.34, trim, 'detail');
    }
  }
  for (const a of home.facadeAwnings ?? []) {
    const [x, y, w, d] = a.rect;
    const z = (floorBase(home, a.level) + a.headFt) * FT;
    if (a.riseFt) standingSeam(kit, f, x * FT, (x + w) * FT, y * FT, (y + d) * FT,
      z - a.riseFt * FT, z, color('#62656a', 'metalwork'), bCase);
    else kit.shed(f, x * FT, (x + w) * FT, y * FT, (y + d) * FT, z - 0.13, z, porchMetal, trim);
  }
  if (home.bay) drawBay(kit, f, home, frame, trim, wallMat('lap'), roofMat);
  if (detail?.oakviewJoinery) drawOakviewRoof(kit, f, home, roofMat, trim, wallMat);
  for (const [i, wing] of home.volumes.entries()) {
    if (detail?.oakviewJoinery) break;
    const [x, y, w, d] = wing.rect,
      end = wing.first + wing.count,
      z = (wing.eave != null ? floorBase(home, end - 1) + wing.eave : floorBase(home, end)) * FT;
    if (
      home.volumes.some(
        (other) => other.first === end && inside([x, y], other.rect) && inside([x + w, y + d], other.rect),
      )
    )
      continue;
    if (home.lanesPhotoFacade && end === home.levels.length) continue;
    const material = wallMat(wing.finish);
    const roofFascia = trim;
    const gable = detail?.gableCladding;
    const over = detail?.overhangFt?.[i] != null ? detail.overhangFt[i]! * FT : 0.33;
    const soffit = detail?.roofJoinery && !home.attached ? tone(roofFascia, 0.87) : undefined;
    if (wing.ridge === 'flat') {
      kit.prism(ring(wing.rect), z, 0.065, mat(100, 99, 93, 'membrane'), 'detail');
      for (const edge of Object.values(f.faces(x * FT, (x + w) * FT, y * FT, (y + d) * FT))) {
        kit.box(edge, 0, edge.len, -0.2, 0, z, 0.29, material, 'parapet');
        kit.box(edge, 0, edge.len, -0.22, 0.035, z + 0.29, 0.045, roofFascia);
      }
      if (detail?.cornice && !kit.lite) {
        const street = f.faces(x * FT, (x + w) * FT, y * FT, (y + d) * FT).front;
        const cap = tone(trim, 0.82);
        kit.box(street, 0, street.len, -0.04, 0.155, z + 0.19, 0.105, cap);
        kit.box(street, 0, street.len, 0, 0.086, z + 0.08, 0.068, cap);
        kit.box(street, 0, street.len, 0, 0.047, z - 0.08, 0.095, tone(material, 0.87));
        if (finish === 'iron') for (let u = 0.18; u < street.len - 0.12; u += 0.29) {
          kit.box(street,u-.034,u+.034,0,.057,z-.13,.15,tone(material,.78));
          kit.box(street,u-.043,u+.043,.02,.085,z-.035,.06,cap);
        }
      }
      continue;
    }
    if (wing.ridge === 'shed') {
      kit.shed(f, x * FT, (x + w) * FT, y * FT, (y + d) * FT, z, z + (d * FT * wing.pitch) / 12, porchMetal, roofFascia);
      continue;
    }
    if (wing.ridge === 'hip') {
      hipRoof(kit, f, x * FT, (x + w) * FT, y * FT, (y + d) * FT, z, wing.pitch / 12, over, roofMat, soffit);
      if (!home.attached) kit.downspout(f.faces(x * FT, (x + w) * FT, y * FT, (y + d) * FT).left, 0.24, 0.12, z - 0.15, trim);
      continue;
    }
    kit.gable(
      f,
      x * FT,
      (x + w) * FT,
      y * FT,
      (y + d) * FT,
      z,
      wing.pitch / 12,
      wing.ridge === 'depth' ? 'd' : 's',
      { over, roof: roofMat, wall: material, fascia: bPhoto ? darkRoof : photo ? color('#373639') : streetFinish ? streetFascia : roofFascia,
        ...(gable && end === home.levels.length && wing.ridge === 'depth' ? { frontWall: color(gable.color, surface[gable.finish]) } : {}),
        ...(photo && wing.first === 2 ? { frontWall: photoShake } : bPhoto && wing.first === 2 ? { frontWall: bBlue } : {}),
        ...(soffit ? { soffit } : {}),
        ...(wing.rearHipRunFt ? { rearHipRun: wing.rearHipRunFt * FT } : {}),
        // The built B has an enclosed blue front gable above the open porch.
        ...(home.balconyScreen?.level === end - 1 ? { ends: [!!bDetail, true] } : {}) },
    );
    const faces = f.faces(x * FT, (x + w) * FT, y * FT, (y + d) * FT);
    const gutterWall = wing.ridge === 'depth' ? faces.left : faces.front;
    if (!home.attached) kit.downspout(gutterWall, 0.24, 0.12, z - 0.15, trim);
  }
  // a gable rising out of the main roof over part of a face, its end wall in the face's own cladding
  for (const g of home.gables ?? []) {
    const top = home.volumes.find(v => v.eave != null && v.first + v.count === home.levels.length);
    const [x, y, w, d] = g.rect, knee = (g.knee ?? 0) * FT,
      eave = (top ? floorBase(home, home.levels.length - 1) + top.eave! : floorBase(home, home.levels.length)) * FT;
    const lap = wallMat('lap');
    if (knee > 0) {
      // a wall dormer: its front wall and cheeks rise past the eave, the window in the front wall
      const faces = f.faces(x * FT, (x + w) * FT, y * FT, (y + d) * FT), front = g.face === 'back' ? faces.back : faces.front;
      const win = g.window, len = front.len;
      if (win) {
        const s = len / 2, a = s - (win.width * FT) / 2, b = s + (win.width * FT) / 2;
        const sill = eave + win.sill * FT, head = eave + win.head * FT;
        kit.box(front, 0, a, -0.15, 0, eave, knee, lap, 'body');
        kit.box(front, b, len, -0.15, 0, eave, knee, lap, 'body');
        if (sill > eave) kit.box(front, a, b, -0.15, 0, eave, sill - eave, lap, 'body');
        if (head < eave + knee) kit.box(front, a, b, -0.15, 0, head, eave + knee - head, lap, 'body');
        kit.window(front, s, win.width * FT, sill, head, { frame, sill: trim, casing: trim, grid: [1, 2], glazed: true, interiorDepth: 0.31,
          ...(detail ? { insetJoinery: true, photoGlass: true, daylightRecess: pilot === 'lantern'
            ? { setback: 0.092, mullionWidth: 0.024, wall: tone(trim, 0.68) }
            : { setback: 0.105, mullionWidth: 0.017 } } : {}) });
      } else kit.box(front, 0, len, -0.15, 0, eave, knee, lap, 'body');
      for (const cheek of [faces.left, faces.right]) kit.box(cheek, 0, cheek.len, -0.15, 0, eave, knee, lap, 'body');
    }
    kit.gable(f, x * FT, (x + w) * FT, y * FT, (y + d) * FT, eave + knee, g.pitch / 12, 'd', { over: 0.32, roof: roofMat, wall: lap, fascia: tone(roofMat, 0.8) });
  }
  if (home.lanesPhotoFacade) drawLanesPhotoFacade(kit, f, home);
  if (home.roofBulkhead && !home.lanesPhotoFacade) {
    const base = floorBase(home, home.levels.length) * FT, rise = home.roofBulkhead.heightFt * FT;
    kit.prism(ring(home.roofBulkhead.rect), base, rise, wallMat('lap'), 'body');
    kit.prism(ring(home.roofBulkhead.rect), base + rise, 0.08, METAL, 'detail');
  }
  for (const [i, porch] of home.porches.entries()) {
    const [x, y, w, d] = porch.rect,
      z = floorBase(home, porch.level ?? 0) * FT,
      top = z + 8.25 * FT;
    kit.prism(ring(porch.rect), 0, z, CONCRETE, 'detail');
    const rear = y >= home.volumes[0]!.rect[1] + home.volumes[0]!.rect[3];
    const edge = rear ? y + d : y,
      wallY = rear ? y : y + d;
    const eave = top - 0.16,
      ridge = top + 0.24;
    const x0 = (x-.6)*FT, x1 = (x+w+.6)*FT;
    const y0 = (Math.min(edge,wallY)-.4)*FT, y1 = (Math.max(edge,wallY)+.4)*FT;
    const e0 = rear ? ridge : eave, e1 = rear ? eave : ridge;
    if (finish && porch.finish === 'metal' && !kit.lite)
      standingSeam(kit,f,x0,x1,rear ? y1 : y0,rear ? y0 : y1,eave,ridge,porchMetal,trim);
    else kit.shed(f,x0,x1,y0,y1,e0,e1,porch.finish === 'metal' ? porchMetal : roofMat,trim);
    const support = f.faces(x * FT, (x + w) * FT, y * FT, (y + d) * FT)[rear ? 'back' : 'front'];
    const profile = detail?.porches?.[i];
    const posts = Math.max(2, Math.ceil((w - 1) / 10) + 1);
    const wood = color('#806751', 'wood');
    const pier = mat(183, 165, 143, 'ashlar');
    if (profile && !kit.lite) {
      const deep = detail?.depthFinish;
      const underside = color(profile === 'timber' ? '#a48b70' : deep ? '#a69b86' : '#c9c4b8', 'wood');
      kit.prism(ring([x, y, w, d]), eave - 0.045, 0.065, underside, 'detail');
      if (detail?.joinery) {
        const seams = tone(underside,.77), mill = (a:number,b:number,z:number) => f.p3(a*FT,b*FT,z);
        for (let a = x+.24; a < x+w-.25; a += .52) {
          kit.flat([mill(a,y+.25,eave-.046),mill(a+.035,y+.25,eave-.046),
            mill(a+.035,y+d-.25,eave-.046),mill(a,y+d-.25,eave-.046)],seams);
        }
        for (const q of (w >= 12 ? [.25,.75] : [.50])) {
          const ring = (radius:number, z:number) => Array.from({length:12},(_,i) => {
            const a = -i*Math.PI/6;
            return mill(x+w*q+radius*Math.cos(a),y+d*.60+radius*Math.sin(a),z);
          });
          kit.flat(ring(.27,eave-.050),tone(underside,.55));
          kit.flat(ring(.184,eave-.054),mat(244,225,190,'interior-light'));
        }
      }
      const sides = f.faces(x * FT, (x + w) * FT, y * FT, (y + d) * FT);
      for (const wall of [sides.left, sides.right])
        kit.box(wall, 0, wall.len, -0.10, 0.01, eave - 0.11, 0.12, trim);
      if (deep) {
        // Set the dark drip gap behind a projecting face board. The beam is
        // a solid with a lower shadow edge, not a line painted on the wall.
        kit.box(support, 0, support.len, -0.075, -0.035, eave - 0.219, 0.072, tone(trim, 0.62));
        kit.box(support, 0, support.len, -0.089, -0.018, eave - 0.143, 0.133, trim);
        for (const wall of [sides.left, sides.right]) {
          kit.box(wall, 0, wall.len, -0.082, -0.015, eave - 0.173, 0.10, tone(underside, 0.83));
          kit.box(wall, 0, wall.len, -0.055, 0.014, eave - 0.083, 0.055, trim);
        }
      }

    }
    for (let i = 0; i < posts; i++) {
      const s = (0.52 + ((w - 1.04) * i) / (posts - 1)) * FT;
      const baseHeight = profile === 'masonry' ? 0.69 : 0.43;
      const postWidth = profile === 'masonry' ? 0.21 : profile === 'timber' ? 0.185 : 0.15;
      const baseWidth = profile === 'masonry' ? 0.34 : 0.23;
      const post = profile === 'timber' ? wood : trim;
      const postInset = profile === 'masonry' ? -0.23 : -0.16;
      kit.post(support, s, postInset, z, baseHeight, baseWidth, profile === 'masonry' ? pier : trim);
      kit.post(support, s, postInset, z + baseHeight, eave - z - baseHeight, postWidth, post);
      if (profile && !kit.lite) {
        kit.post(support, s, postInset, z + baseHeight - 0.035, 0.065, baseWidth + 0.04, trim);
        kit.post(support, s, postInset, eave - 0.18, 0.075, postWidth + 0.065, post);
        if (detail?.depthFinish) {
          kit.post(support, s, postInset, z + 0.014, 0.031, baseWidth + 0.025, tone(pier, 0.69));
          kit.post(support, s, postInset, eave - 0.244, 0.045, postWidth + 0.042, tone(post, 0.79));
        }
      }
    }
    kit.box(support, 0, w * FT, -0.26, -0.06, eave - 0.25, 0.24, trim);
  }
  // a canopy over a door: a shed roof on brackets, no posts and no stoop
  for (const [x, y, w, d] of home.canopies ?? []) {
    // just under the floor above, where the design has one
    const top = home.levels.length > 1 ? floorBase(home, 1) * FT - 0.1 : 8.6 * FT;
    // in front of the house it slopes down toward the street; behind it, down toward the yard
    const rear = y >= home.volumes[0]!.rect[1] + home.volumes[0]!.rect[3] - 1e-6;
    const dLow = (rear ? y+d : y)*FT, dHigh = (rear ? y : y+d)*FT;
    if (finish && !kit.lite)
      standingSeam(kit,f,x*FT,(x+w)*FT,dLow,dHigh,top-.5,top,porchMetal,tone(porchMetal,.8));
    else kit.shed(f,x*FT,(x+w)*FT,dLow,dHigh,top-.5,top,porchMetal,tone(porchMetal,.8));
    const support = f.faces(x * FT, (x + w) * FT, y * FT, (y + d) * FT)[rear ? 'front' : 'back'];
    for (const s of [0.25, w * FT - 0.25]) kit.box(support, s - 0.04, s + 0.04, 0, d * FT * 0.8, top - 0.42, 0.3, trim);
    if (finish && !kit.lite && (!rear || pilot === 'lantern')) {
      const cx = (x+w/2)*FT, cy = (y+d*.64)*FT, z = top - .5*.36 - .081;
      const soffit = color('#464340','metalwork');
      kit.flat([f.p3(x*FT,dLow,top-.575),f.p3(x*FT,dHigh,top-.075),
        f.p3((x+w)*FT,dHigh,top-.075),f.p3((x+w)*FT,dLow,top-.575)],soffit);
      const disc = (radius:number,h:number) => Array.from({length:12},(_,i) => {
        const a = -i*Math.PI/6;
        return f.p3(cx+radius*Math.cos(a),cy+radius*Math.sin(a),h);
      });
      kit.flat(disc(.07,z),frontageTrim);
      kit.flat(disc(.043,z-.004),mat(245,225,193,'interior-light'));
    }
  }
  // Exact threshold anchors also drive the street/entry cameras and grade the first step to the walk.
  for (const w of wallsFor(home, 0))
    for (const c of w.cuts) {
      if (!w.other && (pilot === 'cottage' || envelope) && c.kind === 'garden') {
        const [x, y] = pointOn(w, c.at), [nx, ny] = normal[w.face];
        // Keep covered porches and pads as authored and don't draw a
        // duplicate tread through a porch or a neighboring wing.
        if (envelope && [...home.porches, ...home.volumes.filter(v => v.first === 0)].some(p =>
          inside([x + nx * 1.5, y + ny * 1.5], p.rect))) continue;
        // A local service landing, not a promised access path through the yard.
        kit.approach(face(f, w), (c.at - w.lo) * FT, 0, 1.22,
          (c.width + 1.1) * FT, w.room === 'Garage' ? 0.1 : floorBase(home, 0) * FT, 'walk', CONCRETE, 0.2, !!envelope);
        continue;
      }
      if (c.kind !== 'entry' && c.kind !== 'garage') continue;
      const frontage = face(f, w),
        at = (c.at - w.lo) * FT;
      const p = home.porches.find(
        (v) =>
          w.face === 'front' &&
          c.at >= v.rect[0] &&
          c.at <= v.rect[0] + v.rect[2] &&
          w.fixed === v.rect[1] + v.rect[3],
      );
      const offset = c.kind === 'entry' && p ? p.rect[3] * FT : 0;
      kit.approach(
        frontage,
        at,
        offset,
        offset + (c.kind === 'entry' ? 0.73 : 0.28),
        c.kind === 'entry' ? 1.07 : c.width * FT,
        c.kind === 'entry' ? 0.3 : 0.1,
        c.kind === 'entry' ? 'walk' : 'apron',
        CONCRETE,
      );
    }
  const model = kit.done();
  if (detail?.materialRelief) {
    const surfaces: Partial<Record<Surface, Surface>> = {
      siding: 'residential-lap', batten: 'residential-batten', brick: 'residential-brick', metal: 'residential-seam', ashlar: 'residential-ashlar',
    };
    for (const piece of [...model.slabs, ...model.flats]) {
      const upgraded = piece.surface && surfaces[piece.surface];
      if (upgraded) piece.surface = upgraded;
    }
    for (const pane of model.glass) if (pane.photoGlass && pane.clear) pane.residentialGlass = true;
  }
  return model;
}

const directionalFinishes = new Set<Surface>([
  'siding', 'batten', 'brick', 'metal', 'ashlar', 'shingle', 'shake-cladding',
  'residential-lap', 'residential-batten', 'residential-brick', 'residential-seam', 'residential-ashlar', 'residential-shingle',
]);

/** An authored house is located by its fixed origin and a second point on its positive x axis. */
export function placedArchitecture(
  h: HomeDesign,
  id: string,
  label: string,
  origin: number[],
  axisPoint: number[],
  lite: boolean,
  neighbours: number[][][],
  mirror: 'none' | 'left-right' = 'none',
) {
  const dx = axisPoint[0]! - origin[0]!,
    dy = axisPoint[1]! - origin[1]!,
    length = Math.hypot(dx, dy);
  if (!Number.isFinite(length) || length < 0.01) return null;
  const front: Wall = {
    a: [origin[0]!, origin[1]!],
    t: [dx / length, dy / length],
    n: [dy / length, -dx / length],
    len: 1,
  };
  const kit = new Kit(id, label, h.id);
  kit.lite = lite;
  const [left, , width] = designBounds(h);
  const reflectionLine = (2 * left + width) * FT;
  const reflected = mirror === 'left-right';
  const frame = new Frame(front);
  const placePoint = ([x, y]: V2): V2 => frame.p(reflected ? reflectionLine - x : x, y);
  const placeVector = ([x, y]: V2): V2 => {
    const u = reflected ? -x : x;
    return [u * front.t[0] - y * front.n[0], u * front.t[1] - y * front.n[1]];
  };
  const ends: Face[] = [];
  if (h.attached) {
    const [x, y, w, d] = h.volumes[0]!.rect;
    for (const side of ['left', 'right'] as const) {
      const sample = placePoint([(side === 'left' ? x - 1 : x + w + 1) * FT, (y + d / 2) * FT]);
      if (!neighbours.some((r) => inRing(sample[0], sample[1], r))) ends.push(side);
    }
  }
  // Compile in house coordinates, not lot coordinates. The same house keeps
  // identical modeled details (including seeded window features) on another lot.
  const model = drawHome(kit, h, canonicalFront, ends);
  const placeRing = (ring: number[][]): number[][] => {
    const mapped = ring.map(([x = 0, y = 0, ...z]) => [...placePoint([x, y]), ...z]);
    // Preserve winding when reflecting faces.
    return reflected ? mapped.reverse() : mapped;
  };
  for (const slab of model.slabs) {
    slab.polygon = slab.polygon.map(placeRing);
    if (slab.approach) {
      slab.approach.start = placePoint(slab.approach.start);
      slab.approach.end = placePoint(slab.approach.end);
      if (slab.approach.facing) slab.approach.facing = placeVector(slab.approach.facing);
    }
  }
  for (const pane of model.glass) pane.polygon = placeRing(pane.polygon);
  for (const face of model.flats) {
    const p = placeRing(face.polygon);
    face.polygon = p;
    if (!reflected || !face.surface || !directionalFinishes.has(face.surface) || (p.length !== 3 && p.length !== 4)) continue;
    // siteScene.plane projects along the first edge. Start the reversed ring
    // on that same edge, keeping the courses upright and the quad diagonal intact.
    // A closed dormer triangle needs a fresh closing point for the deck lift.
    face.polygon = p.length === 4 && p[0]!.every((v, i) => v === p[3]![i])
      ? [p[2]!, p[3]!, p[1]!, [...p[2]!]]
      : [...p.slice(-2), ...p.slice(0, -2)];
  }
  model.shrubs = model.shrubs.map(([x, y, radius]) => [...placePoint([x, y]), radius]);
  return model;
}
