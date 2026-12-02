import { METERS_PER_FOOT as FT } from '../../../engine/units';
import { type Frame, type Kit, type Mat, type Wall, mat, tone } from '../ui/architecture/kit';
import type { Surface } from '../ui/renderModel';
import { floorBase, roofHeight } from './drawings';
import type { HomeDesign } from './originalDesigns';

type Opening = { x: number; width: number; low: number; high: number; grid?: [number, number]; entry?: true };
const finish = (rgb: number, surface: Surface = 'plain') => mat(rgb >> 16, (rgb >> 8) & 255, rgb & 255, surface);
const joinery = finish(0x2d3435, 'metalwork');
const roof = finish(0x5a5751, 'metalwork');

export function photoFacadeY(home: HomeDesign, floor: number): number {
  return home.volumes.find(v => v.first === floor)!.rect[1];
}

/** Source-photo street detail. Layout, roof limits, fit inputs and unpictured elevations stay provisional. */
export function drawLanesPhotoFacade(kit: Kit, f: Frame, home: HomeDesign): void {
  const c = home.lanesPhotoFacade === 'C';
  const h = home.lanesPhotoFacade === 'H';
  const typeF = home.lanesPhotoFacade === 'F';
  const fDetail = typeF && home.fStreetPhoto;
  const fProportion = typeF && home.fProportionedFront;
  const photoFinish = typeF && home.fPhotoFinish;
  const width = home.volumes[0]!.rect[2] * FT;
  const shellFront = photoFacadeY(home, 2) * FT;
  const deckEnd = (home.volumes[2]!.rect[1] + home.volumes[2]!.rect[3]) * FT;
  const upper = floorBase(home, 3) * FT;
  const green = finish(0xa3aa92, 'batten'), taupe = finish(0xa3927c, 'batten');
  const lap = finish(c ? 0xa19686 : h ? 0xb6a58c : typeF ? 0xe8e1d4 : 0xe0d8c9, 'siding');
  const band = finish(c ? 0x635e54 : 0x9d8b73, 'wood');
  const base = typeF ? lap : c ? finish(0xdcd7cd, 'ashlar') : finish(0xe4d9c3, 'brick');
  const porchRoof = finish(0x847b70, 'metalwork');
  const mainEnd = width * (c ? 0.82 : h ? 0.638 : 0.655);
  const trim = finish(c ? 0x635e54 : 0xb5a58d);
  const cap = roofHeight(home) * FT - 0.04;

  function face(a: number, b: number, y: number, z: number, top: number, material: Mat, openings: Opening[]) {
    const wall = f.faces(a, b, y, y + 1).front;
    const draw = (from: number, to: number, low: number, high: number) =>
      kit.box(wall, Math.max(from - a, a === 0 ? 0.15 : 0), Math.min(to - a, wall.len - (b === width ? 0.15 : 0)),
        -0.15, 0, low, high - low, material, 'body');
    let start = a;
    for (const o of openings.slice().sort((l, r) => l.x - r.x)) {
      const l = o.x - o.width / 2, r = o.x + o.width / 2;
      if (l < start || r > b || z + o.high > top) throw new Error(`Invalid photo-façade opening for ${home.id}`);
      draw(start, l, z, top);
      draw(l, r, z, z + o.low);
      draw(l, r, z + o.high, top);
      start = r;
      if (o.entry) {
        kit.door(wall, o.x - a, o.width, z, o.high, { frame: joinery, leaf: finish(c ? 0x5b5750 : fDetail ? 0x756c61 : typeF ? 0x44454a : 0xb6a993), narrowLite: true });
        kit.lamp(wall, o.x - a + o.width / 2 + 0.16, z + o.high - 0.24);
      } else {
        kit.window(wall, o.x - a, o.width, z + o.low, z + o.high, {
          frame: joinery, casing: joinery, sill: joinery, grid: o.grid ?? [2, 2],
          glazed: true, insetJoinery: true, interiorDepth: fProportion ? 0.72 : 0.43,
          ...(photoFinish ? { photoGlass: true } : {}),
          ...(fProportion ? { daylightRecess: { wall: finish(photoFinish ? (o.x < width / 2 ? 0x969c9b : 0xb0a99a) : 0xadb4b7), setback: 0.066, mullionWidth: 0.046 } } : {}),
        });
      }
    }
    draw(start, b, z, top);
    return wall;
  }

  function sill(wall: Wall, x: number, w: number, z: number, brackets = 3) {
    kit.box(wall, x - w / 2 - 0.07, x + w / 2 + 0.07, 0.015, 0.21, z, 0.085, band);
    for (let i = 0; i < brackets; i++) {
      const at = x - w * 0.4 + w * 0.8 * i / (brackets - 1);
      kit.box(wall, at - 0.025, at + 0.025, 0.025, 0.15, z - 0.15, 0.15, band);
    }
  }

  const entry = home.doors.find(d => d.kind === 'entry')!;
  const landing = floorBase(home, 0) * FT;
  const second = floorBase(home, 1) * FT;
  const door = { x: entry.at * FT, width: entry.width * FT, low: 0, high: 2.13, entry: true as const };
  const groundWins: Opening[] = typeF ? [
    { x: width * 0.21, width: 0.73, low: 0.71, high: 1.90 },
    { x: width * 0.41, width: 0.70, low: 0.71, high: 1.90 },
    { x: width * 0.87, width: 0.60, low: 0.72, high: 1.89 },
  ] : h ? [
    { x: width * 0.17, width: 0.80, low: 0.86, high: 1.80 },
    { x: width * 0.43, width: 0.91, low: 0.88, high: 1.82 },
    { x: width * 0.87, width: 0.56, low: 0.86, high: 1.80 },
  ] : c ? [
    { x: width * 0.26, width: 1.12, low: 0.69, high: 1.88 },
    { x: width * 0.89, width: 0.48, low: 0.71, high: 1.95, grid: [1, 2] },
  ] : [
    { x: width * 0.40, width: 0.32, low: 0.2, high: 1.98, grid: [1, 2] },
    { x: width * 0.86, width: 0.7, low: 0.66, high: 1.89 },
  ];
  const entryWall = face(0, width, 0, landing, second, base, [...groundWins, door]);
  // Close the visible face of the main-floor plinth at grade.
  kit.box(entryWall, 0, width, -0.15, 0, 0, landing, base);

  if (typeF) {
    const y = photoFacadeY(home, 1) * FT;
    const third = floorBase(home, 2) * FT;
    const bayEnd = width * (photoFinish ? 0.575 : 0.60), recess = y + (photoFinish ? 1.08 : fDetail ? 0.94 : 0.72);
    const pictureSpan = photoFinish ? 0.745 : 0.79;
    const balcony = f.faces(bayEnd, width, y, recess);
    const pale = finish(0xe8dfd0);
    const satin = finish(0x45474c, 'metalwork');
    const siding = face(0, bayEnd, y, second, third, lap,
      [{ x: bayEnd * 0.50, width: bayEnd * pictureSpan, low: photoFinish ? 0.91 : 0.94, high: 2.72, grid: [3, 2] }]);
    sill(siding, bayEnd / 2, bayEnd * pictureSpan, second + 0.85, 5);
    if (fDetail) {
      // Sill tray and slim casing stay outside the opening and continue across the window group.
      const a = bayEnd * (1 - pictureSpan) / 2, b = bayEnd - a;
      kit.box(siding, a - 0.07, b + 0.07, -0.005, 0.058, second + 2.72, 0.070, pale);
      kit.box(siding, a - 0.095, b + 0.095, 0.09, 0.24, second + 0.86, 0.058, band);
      for (const x of [a - 0.060, b]) kit.box(siding, x, x+0.06, 0, 0.057, second + 0.94, 1.78, pale);
    }
    face(bayEnd, width, recess, second, third, lap,
      [{ x: (width + bayEnd) / 2, width: photoFinish ? 1.36 : 1.45, low: photoFinish ? 0.055 : 0.15, high: 2.62, grid: photoFinish ? [2, 1] : [2, 3] }]);
    kit.prism(f.ring(bayEnd, width, y, recess), second - 0.13, 0.13, pale);
    kit.prism(f.ring(bayEnd, width, y, recess), third - 0.19, 0.18,
      fDetail ? finish(0x927d61, 'wood') : pale);
    if (fDetail) {
      kit.box(balcony.front, 0, balcony.front.len, -0.035, 0.045, third - 0.25, 0.25, pale);
      kit.box(balcony.front, 0, balcony.front.len, -0.035, 0.064, second - 0.16, 0.15, pale);
      if (!kit.lite) {
        const center = (bayEnd + width) / 2;
        const ring = (r: number, z: number) => Array.from({ length: 16 }, (_, i) => {
          const theta = i * Math.PI / 8;
          return f.p3(center + r * Math.cos(theta), y + 0.53 + r * Math.sin(theta), z);
        });
        kit.flat(ring(0.064, third - 0.193), finish(0x6a6051));
        kit.flat(ring(0.048, third - 0.195), finish(0xf2d9b0, 'interior-light'));
      }
    }
    kit.rail(balcony.front, 0.06, balcony.front.len - 0.06, -0.07, second, 'bars', satin);
    kit.box(balcony.left, 0, balcony.left.len, -0.02, 0.085, second, third - second, lap);
    kit.box(balcony.right, 0, balcony.right.len, -0.02, 0.085, second, third - second, lap);
    kit.post(balcony.front, balcony.front.len - 0.09, -0.04, second, third - second, 0.17, pale);

    const slate = finish(fDetail ? 0x536070 : 0x686c73, 'shingle');
    const low = third - 0.09, high = upper + 0.36;
    const lip = shellFront - 0.18, run = photoFinish ? 1.08 : fDetail ? 0.80 : 1.00;
    const at = (z: number) => lip + run * (z - low) / (high - low);
    const edgeX = (x: number,z: number) => {
      if (!photoFinish) return x;
      const taper = 0.265 * Math.max(0, Math.min(1, (z-low)/(high-low)));
      const cheek = 0.54;
      if (x <= cheek) return x + taper * (cheek-x)/(cheek+0.13);
      if (x >= width-cheek) return x - taper * (x-width+cheek)/(cheek+0.13);
      return x;
    };
    const rp = (x: number,z: number,offset = 0) => f.p3(edgeX(x,z),at(z)-offset,z);
    const addSlate = (a: number,b: number,lo: number,hi: number) => {
      const reveal = 0.205, tileWidth = 0.40;
      const first = Math.floor((lo - low) / reveal);
      for (let row = first; low + row * reveal < hi; row++) {
        const z = Math.max(lo, low + row * reveal), top = Math.min(hi, low + (row + 1) * reveal);
        const shift = (row % 2) * tileWidth / 2;
        for (let col = Math.floor((a-shift)/tileWidth); col*tileWidth+shift < b; col++) {
          const l = Math.max(a, col*tileWidth+shift+0.004);
          const r = Math.min(b, (col+1)*tileWidth+shift-0.004);
          if (r-l < 0.014 || top-z < 0.01) continue;
          const p = (x: number,k: number,depth: number) => rp(x,k,depth);
          const shade = 0.88 + ((row*13+col*7+700) % 8)*0.031;
          kit.flat([p(l,z,0.022),p(r,z,0.022),p(r,top,0.009),p(l,top,0.009)], tone(slate,shade));
          kit.flat([p(l,z,0.022),p(r,z,0.022),p(r,z,0),p(l,z,0)], tone(slate,shade*0.67));
        }
      }
    };
    const roofPlate = (a: number, b: number, lo: number, hi: number) => {
      kit.flat([rp(a,lo),rp(b,lo),rp(b,hi),rp(a,hi)], slate);
      if (photoFinish && !kit.lite) addSlate(a,b,lo,hi);
      else if (fDetail && !kit.lite) {
        // Raised butt edges produce shadow at the scale of the photographed slate courses.
        const course = 0.155;
        for (let z = low + Math.ceil((lo - low + 0.017) / course) * course; z < hi - 0.018; z += course) {
          const p = (x: number, k: number) => f.p3(x, at(k) - 0.014, k);
          kit.flat([p(a,z), p(b,z), p(b,z+0.017), p(a,z+0.017)], tone(slate, 0.68));
        }
      }
    };
    const dormerBottom = third + (fDetail ? 0.34 : 0.26);
    const shoulder = upper - (fProportion ? 0.38 : 0.27), rise = fDetail ? 0.36 : 0.28;
    const dormerY = shellFront + (photoFinish ? 0.10 : fDetail ? 0.015 : 0.05), radius = width * (fDetail ? 0.193 : 0.188);
    const visor = dormerY - (photoFinish ? 0.43 : fDetail ? 0.30 : 0.20);
    const hoodDepth = photoFinish ? 0.172 : fDetail ? 0.13 : 0.095;
    let previous = -0.13;
    for (const group of [width * 0.265, width * 0.735]) {
      const a = group - radius, b = group + radius;
      roofPlate(previous, a, low, high);
      roofPlate(a, b, low, dormerBottom);
      const jamb = photoFinish ? 1.39 : fProportion ? 1.45 : fDetail ? 1.30 : 1.18;
      const windowHead = photoFinish ? 1.93 : fProportion ? 1.92 : 1.49;
      const dormer = face(a, b, dormerY, dormerBottom, shoulder + 0.009, lap, [
        { x: group, width: jamb, low: 0.21, high: windowHead },
      ]);
      if (fDetail) {
        const l = group - a - jamb / 2, r = group - a + jamb / 2;
        kit.box(dormer, l-0.11, r+0.11, 0, 0.085, dormerBottom+0.10, 0.11, pale);
        kit.box(dormer, l-0.10, r+0.10, 0, 0.068, dormerBottom+windowHead, 0.10, pale);
        for (const x of [l-0.11, r]) kit.box(dormer, x, x+0.11, 0, 0.058, dormerBottom+0.21, windowHead-0.21, pale);
      }
      for (let j = 0; j < 20; j++) {
        const s = a + (b-a) * j / 20, t = a + (b-a) * (j+1) / 20;
        const arc = (x: number) => shoulder + rise * (1 - ((x-group)/radius)**2);
        const p = (x: number, d: number, z: number) => f.p3(x,d,z);
        const zs = arc(s), zt = arc(t);
        // Solid dormer head, shingled hood and the adjacent mansard transition.
        kit.flat([p(s,dormerY,shoulder), p(t,dormerY,shoulder), p(t,dormerY,zt), p(s,dormerY,zs)], lap);
        kit.flat([p(s,visor,zs-hoodDepth), p(t,visor,zt-hoodDepth), p(t,visor,zt), p(s,visor,zs)], satin);
        kit.flat([p(s,visor,zs), p(t,visor,zt), p(t,at(zt),zt+0.012), p(s,at(zs),zs+0.012)], slate);
        kit.flat([p(s,at(zs),zs+0.012), p(t,at(zt),zt+0.012), p(t,at(high),high), p(s,at(high),high)], slate);
        if (fDetail)
          kit.flat([p(s,visor,zs-hoodDepth), p(t,visor,zt-hoodDepth), p(t,dormerY,zt-hoodDepth), p(s,dormerY,zs-hoodDepth)], tone(pale,0.72));
      }
      for (const x of [a, b]) kit.flat([
        f.p3(x,dormerY,dormerBottom), f.p3(x,at(dormerBottom),dormerBottom),
        f.p3(x,at(shoulder),shoulder), f.p3(x,dormerY,shoulder),
      ], lap);
      previous = b;
    }
    roofPlate(previous, width + 0.13, low, high);
    if (fDetail) {
      // Terminate the roof on boxed rake boards instead of open sloped sheets.
      for (const x of [-0.13, width + 0.13]) {
        const inner = x + (x < 0 ? 0.063 : -0.063);
        kit.flat([f.p3(x,at(low),low-0.04), f.p3(edgeX(x,high),at(high),high+0.025),
          f.p3(edgeX(inner,high),at(high),high+0.025), f.p3(inner,at(low),low-0.04)], pale);
        const wall = x < 0 ? 0 : width;
        kit.flat([f.p3(x,at(low),low-0.04), f.p3(photoFinish ? wall : x,photoFinish ? at(high) : shellFront+0.14,low-0.04),
          f.p3(photoFinish ? wall : x,at(high)+0.16,high), f.p3(edgeX(x,high),at(high),high)], tone(pale,0.90));
      }
      const eave = f.faces(-0.13, width + 0.13, lip, lip + 0.23).front;
      kit.box(eave, 0, eave.len, -0.10, 0.019, low-0.061, 0.060, satin);
    }
    kit.prism(f.ring(0, width, at(high), deckEnd), upper, high-upper, slate);
    if (fProportion) {
      // A true raised front parapet and coping, not a taller floor or a second eave.
      const dy = at(high) - 0.045;
      const parapet = f.faces(edgeX(-0.13,high), edgeX(width+0.13,high), dy, dy + 0.42);
      kit.box(parapet.front, 0, parapet.front.len, -0.18, 0, high - 0.055, 0.30, slate, 'parapet');
      kit.box(parapet.front, -0.023, parapet.front.len + 0.023, -0.195, 0.025, high + 0.245, 0.037, satin, 'parapet');
      for (const side of [parapet.left, parapet.right]) {
        kit.box(side, 0.17, side.len, -0.13, 0, high - 0.04, 0.285, slate, 'parapet');
        kit.box(side, 0.17, side.len + 0.025, -0.155, 0.022, high + 0.245, 0.037, satin, 'parapet');
      }
    }
    const [bx, by, bw, bd] = home.roofBulkhead!.rect.map(v => v * FT) as [number,number,number,number];
    const z = Math.min(cap - 0.08, upper + (fProportion ? 1.45 : 1.78));
    kit.prism(f.ring(bx, bx+bw, by, by+bd), upper, z-upper-0.24, lap);
    if (fProportion) {
      // The high street edge of the shed is visible above the mansard in the photo.
      kit.shed(f, bx-0.09, bx+bw+0.09, by-0.10, by+bd+0.08, z, z-0.24, roof, pale);
      const tower = f.faces(bx, bx+bw, by, by+bd);
      kit.box(tower.front, 0, tower.front.len, -0.15, 0, z-0.24, 0.24, lap);
      if (photoFinish) {
        kit.box(tower.front, -0.05, tower.front.len+0.05, -0.02, 0.06, z-0.12, 0.065, pale);
        kit.box(tower.front, -0.04, tower.front.len+0.04, 0.026, 0.080, z-0.03, 0.028, roof);
      }
      for (const x of [bx,bx+bw]) kit.flat([
        f.p3(x,by,z-0.24), f.p3(x,by+bd,z-0.24), f.p3(x,by,z),
      ], lap);
    } else {
      kit.shed(f, bx-0.07, bx+bw+0.07, by-0.08, by+bd+0.08, z-0.24, z, roof, pale);
    }
    return;
  }

  if (h) {
    const z = second;
    const third = floorBase(home, 2) * FT;
    const y2 = photoFacadeY(home, 1) * FT;
    const recess = y2 + 0.82;
    const rightGroup = (mainEnd + width) / 2;
    const porchFace = face(0, mainEnd, recess, z, third, lap, [
      { x: width * 0.16, width: 0.70, low: 0.48, high: 2.53, grid: [1, 2] },
      { x: width * 0.46, width: 0.73, low: 0, high: 2.48, entry: true },
    ]);
    // The recessed opening and the true outer rail are separate planes.
    const lip = y2 - 0.06;
    const porch = f.faces(0, mainEnd, lip, recess);
    kit.prism(f.ring(0, mainEnd, lip, recess), z - 0.19, 0.19, band);
    kit.rail(porch.front, 0.07, porch.front.len - 0.07, -0.09, z, 'bars', joinery);
    kit.rail(porch.left, 0.05, porch.left.len - 0.07, -0.05, z, 'bars', joinery);
    kit.prism(f.ring(0, mainEnd, lip, recess), third - 0.11, 0.10, band);
    const bay = face(mainEnd, width, y2, z, third, lap, [
      { x: rightGroup, width: 1.24, low: 0.99, high: 2.73, grid: [2, 2] },
    ]);
    sill(bay, rightGroup - mainEnd, 1.33, z + 0.86);
    if (!kit.lite) for (let i = 0; i < 6; i++) {
      const x = rightGroup - mainEnd - 0.51 + i * 0.20;
      kit.box(bay, x - 0.07, x + 0.07, 0.07, 0.175, z + 0.925, 0.06, finish(i % 2 ? 0x8f4236 : 0xa35045));
    }
    kit.box(porch.right, 0, porch.right.len, -0.015, 0.08, z, third - z, lap, 'detail');
    kit.lamp(porchFace, width * 0.35, z + 2.17);

    const slate = finish(0x626a75, 'shingle');
    const msFront = shellFront - 0.20;
    const dormerFace = shellFront + 0.22;
    const zLo = third - 0.06, zHi = upper + 0.18;
    const dormerA = 0.48, dormerB = width - 0.45;
    const dormerLow = third + 0.48, dormerHigh = upper - 0.05;
    const at = (z: number) => msFront + (z-zLo) / (zHi-zLo) * 0.96;
    const roofPlate = (a: number,b: number,l: number,u: number) =>
      kit.flat([f.p3(a,at(l),l), f.p3(b,at(l),l), f.p3(b,at(u),u), f.p3(a,at(u),u)], slate);
    roofPlate(-0.14, dormerA, zLo, zHi);
    roofPlate(dormerB, width + 0.14, zLo, zHi);
    roofPlate(dormerA,dormerB,zLo,dormerLow);
    roofPlate(dormerA,dormerB,dormerHigh,zHi);
    const dormer = face(dormerA, dormerB, dormerFace, dormerLow, dormerHigh, lap, [
      { x: width * 0.25, width: 0.74, low: 0.19, high: 1.63, grid: [1, 2] },
      { x: width * 0.64, width: 2.15, low: 0.19, high: 1.63, grid: [2, 2] },
    ]);
    // Close the side reveals where the dormer stands out from the mansard slope.
    for (const x of [dormerA,dormerB])
      kit.flat([f.p3(x,dormerFace,dormerLow), f.p3(x,at(dormerLow),dormerLow),
        f.p3(x,at(dormerHigh),dormerHigh), f.p3(x,dormerFace,dormerHigh)], lap);
    kit.shed(f, dormerA - 0.08, dormerB + 0.08, dormerFace - 0.19, at(zHi) + 0.14,
      dormerHigh, zHi + 0.04, tone(slate, 1.10), trim);
    kit.box(dormer, 0, dormer.len, 0, 0.062, dormerLow - 0.04, 0.065, trim);
    // The dark straight mansard head remains visible above the dormer hood.
    const headY = at(zHi) - 0.085;
    const head = f.faces(-0.14, width + 0.14, headY, headY + 0.19).front;
    kit.box(head, 0, head.len, -0.15, 0, zHi - 0.20, 0.215, slate);
    kit.prism(f.ring(0, width, at(zHi) - 0.01, deckEnd), upper, 0.18, roof);
    // A low roof closes the schematic rear without a second gable reading above the front band.
    kit.gable(f, 0, width, shellFront + 1.85, deckEnd, upper + 0.18,
      Math.min(0.065, (cap - upper - 0.18) / (width / 2)), 'd',
      { over: 0.17, roof, wall: lap, fascia: trim });
    return;
  }

  for (const floor of [1, 2]) {
    const z = floorBase(home, floor) * FT, top = floorBase(home, floor + 1) * FT;
    const y = photoFacadeY(home, floor) * FT;
    const low = floor === 1 ? 0.8 : 0.78, high = Math.min(top - z - 0.42, floor === 1 ? 2.46 : 2.04);
    if (c) {
      const opens = [width * 0.24, width * 0.58].map(x => ({ x, width: 1.11, low, high }));
      const wall = face(0, mainEnd, y, z, top, green, opens);
      for (const o of opens) sill(wall, o.x, o.width, z + o.low - 0.08);
      face(mainEnd, width, y, z, top, lap, []);
      kit.box(wall, 0.025, 0.105, -0.018, 0.037, z, top - z, trim);
    } else {
      const group: Opening = { x: mainEnd * 0.50, width: mainEnd * 0.68, low, high, grid: [3, 2] };
      const wall = face(0, mainEnd, y, z, top, taupe, [group]);
      sill(wall, group.x, group.width, z + low - 0.095, 5);
      for (const x of [0.055, mainEnd - 0.055]) kit.box(wall, x - 0.038, x + 0.038, -0.025, 0.042, z, top - z, trim);
      const setback = 0.10;
      face(mainEnd, width, y + setback, z, top, lap,
        [{ x: (mainEnd + width) / 2, width: 0.72, low: low + 0.04, high: high + 0.02 }]);
      const edge = f.faces(0, mainEnd, y, y + setback).right;
      kit.box(edge, 0, edge.len, -0.09, 0, z, top - z, taupe);
      if (floor === 1) {
        const a = group.x - group.width / 2 - 0.18, b = group.x + group.width / 2 + 0.18;
        kit.shed(f, a, b, y - 0.30, y + 0.022, z + high + 0.13, z + high + 0.49, porchRoof, band);
        for (let i = 1; i < 7; i++) {
          const x = a + (b - a) * i / 7;
          kit.flat([f.p3(x, y - 0.30, z + high + 0.13), f.p3(x, y + 0.022, z + high + 0.49),
            f.p3(x, y + 0.022, z + high + 0.51), f.p3(x, y - 0.30, z + high + 0.15)], tone(porchRoof, 0.62));
        }
      }
    }
  }

  if (c) {
    // Separate shed/tower from the lower green gable. Keep both under the existing study's peak.
    const slope = Math.min(0.29, (cap - upper) / (mainEnd / 2));
    kit.gable(f, 0, mainEnd, shellFront, deckEnd, upper, slope, 'd',
      { over: 0.16, roof, wall: lap, frontWall: green, fascia: trim, ends: [true, true] });
    const tower = Math.min(cap, upper + 0.75);
    const front = f.faces(mainEnd, width, shellFront, shellFront + 1.35).front;
    kit.prism(f.ring(mainEnd, width, shellFront, shellFront + 1.35), upper, tower - upper, lap, 'body');
    kit.box(front, 0, front.len, -1.38, 0.025, tower - 0.03, 0.045, trim);
    kit.shed(f, 0.09, mainEnd - 0.12, shellFront + 1.2, shellFront + 2.6, cap - 0.25, cap, tone(roof, 0.82), trim);
    // Close the portion of the width not carried by the narrow tower cap.
    kit.prism(f.ring(mainEnd, width, shellFront + 1.35, deckEnd), upper - 0.025, 0.04, roof);
  } else {
    const pitch = Math.min(0.28, (cap - upper) / (width / 2));
    kit.gable(f, 0, width, shellFront + 0.12, deckEnd, upper, pitch, 'd',
      { over: 0.20, roof, wall: lap, fascia: trim, ends: [true, true] });
    // Use a separate narrow projecting gable with a lower ridge than the primary roof.
    kit.gable(f, 0, mainEnd, shellFront - 0.15, shellFront + 1.42, upper - 0.02, pitch, 'd',
      { over: [0.11, 0.11], roof, wall: taupe, fascia: trim, ends: [true, false] });
  }
}
