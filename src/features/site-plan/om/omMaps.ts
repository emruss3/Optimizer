/**
 * The deck's maps, drawn for any parcel from its latitude and longitude: the locator (the site in its city, with
 * distance rings), the rent-comp map (the subject and each comp, numbered as in the table) and the site today
 * (aerial imagery with the parcel outlined).
 *
 * The base is Esri's public map services, which answer a browser without a key. The street base is redrawn in the
 * deck's own colours, so the map belongs to the page it sits on. Nothing is placed that the data does not hold: no
 * invented landmarks, employers or drive times.
 */
import type { OmShot } from './omHero';
import { OM_GOLD, OM_INK } from './omTheme';

const EARTH_R = 6378137;
const MI = 1609.344;
const ESRI = 'https://services.arcgisonline.com/ArcGIS/rest/services';

/** Web Mercator metres (EPSG:3857) for a longitude and latitude. */
export function lonLatToMercator(lonDeg: number, latDeg: number): { x: number; y: number } {
  const lat = Math.max(-85.05112878, Math.min(85.05112878, latDeg));
  return { x: (lonDeg * Math.PI) / 180 * EARTH_R, y: EARTH_R * Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) };
}

/** A map window in Web Mercator metres and its picture size in pixels. */
export interface MapFrame {
  xmin: number; ymin: number; xmax: number; ymax: number;
  w: number; h: number;
}

/** Mercator metres per ground metre at a latitude: the projection stretches by 1 / cos(latitude). */
export function mercatorStretch(latDeg: number): number {
  return 1 / Math.cos((Math.max(-85, Math.min(85, latDeg)) * Math.PI) / 180);
}

/** A window centred on a point that reaches `halfHeightMi` miles north and south, as wide as the picture's shape. */
export function frameAround(latDeg: number, lonDeg: number, halfHeightMi: number, w: number, h: number): MapFrame {
  const c = lonLatToMercator(lonDeg, latDeg);
  const halfH = halfHeightMi * MI * mercatorStretch(latDeg);
  const halfW = halfH * (w / h);
  return { xmin: c.x - halfW, ymin: c.y - halfH, xmax: c.x + halfW, ymax: c.y + halfH, w, h };
}

/**
 * The window that holds every point with room around it, in the picture's shape, never tighter than `minHalfMi`
 * miles from the middle to the nearer edge.
 */
export function frameFitting(points: Array<{ lat: number; lon: number }>, w: number, h: number, minHalfMi = 0.5, pad = 0.22): MapFrame {
  const m = points.map(p => lonLatToMercator(p.lon, p.lat));
  const lat = points.reduce((a, p) => a + p.lat, 0) / Math.max(1, points.length);
  const xs = m.map(p => p.x), ys = m.map(p => p.y);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  const min = minHalfMi * MI * mercatorStretch(lat);
  let halfW = Math.max(min, ((Math.max(...xs) - Math.min(...xs)) / 2) * (1 + pad));
  let halfH = Math.max(min, ((Math.max(...ys) - Math.min(...ys)) / 2) * (1 + pad));
  if (halfW / halfH < w / h) halfW = halfH * (w / h); else halfH = halfW / (w / h);
  return { xmin: cx - halfW, ymin: cy - halfH, xmax: cx + halfW, ymax: cy + halfH, w, h };
}

/** Where a longitude and latitude fall in the picture, pixels from the top left. */
export function framePixel(f: MapFrame, lonDeg: number, latDeg: number): [number, number] {
  const p = lonLatToMercator(lonDeg, latDeg);
  return [((p.x - f.xmin) / (f.xmax - f.xmin)) * f.w, ((f.ymax - p.y) / (f.ymax - f.ymin)) * f.h];
}

/** Ground miles as pixels in the picture, at a latitude. */
export function milesToPixels(f: MapFrame, latDeg: number, miles: number): number {
  return (miles * MI * mercatorStretch(latDeg)) / (f.ymax - f.ymin) * f.h;
}

/** The longitude and latitude of a Web Mercator point. */
export function mercatorToLonLat(x: number, y: number): { lon: number; lat: number } {
  return { lon: (x / EARTH_R) * 180 / Math.PI, lat: (2 * Math.atan(Math.exp(y / EARTH_R)) - Math.PI / 2) * 180 / Math.PI };
}

/** An Esri map-service export for a window. */
export function esriExportUrl(service: string, f: MapFrame, opts: { format?: 'png32' | 'jpg'; transparent?: boolean } = {}): string {
  const params = new URLSearchParams({
    bbox: `${f.xmin},${f.ymin},${f.xmax},${f.ymax}`,
    bboxSR: '3857', imageSR: '3857',
    size: `${Math.round(f.w)},${Math.round(f.h)}`,
    format: opts.format ?? 'png32',
    ...(opts.transparent ? { transparent: 'true' } : {}),
    f: 'image',
  });
  return `${ESRI}/${service}/MapServer/export?${params}`;
}

const WATER = [0x3e, 0x37, 0x1c], LAND = [0x56, 0x4d, 0x2a], ROAD = [0xe6, 0xdc, 0xc0], LABEL = [0xf3, 0xeb, 0xd9];
const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

/**
 * Esri's dark grey street base in the deck's olive: water darkest, land the page's ink, roads cream. The base is
 * near-monochrome, so its brightness alone sorts the three. Works on RGBA bytes in place.
 */
export function tintOlive(px: Uint8ClampedArray | number[]): void {
  for (let i = 0; i + 3 < px.length; i += 4) {
    const l = (px[i]! + px[i + 1]! + px[i + 2]!) / 3;
    const lo = clamp01((l - 36) / 41);
    const hi = Math.pow(clamp01((l - 79) / 25), 0.75);
    for (let k = 0; k < 3; k++) {
      const ground = WATER[k]! + (LAND[k]! - WATER[k]!) * lo;
      px[i + k] = Math.round(ground + (ROAD[k]! - ground) * hi);
    }
    px[i + 3] = 255;
  }
}

/** The label layer's own ink replaced by the deck's cream, its coverage kept. Works on RGBA bytes in place. */
export function tintLabels(px: Uint8ClampedArray | number[]): void {
  for (let i = 0; i + 3 < px.length; i += 4) {
    // the layer draws light type on a dark halo: only the light part is type
    const l = (px[i]! + px[i + 1]! + px[i + 2]!) / 3;
    const a = px[i + 3]! * clamp01((l - 70) / 90);
    px[i] = LABEL[0]!; px[i + 1] = LABEL[1]!; px[i + 2] = LABEL[2]!;
    px[i + 3] = Math.round(a);
  }
}

/** A round scale-bar length for a picture: the largest of these that is under a fifth of the width. */
export function scaleBarMiles(f: MapFrame, latDeg: number): number {
  const steps = [0.1, 0.25, 0.5, 1, 2, 5, 10, 20];
  const perMile = milesToPixels(f, latDeg, 1);
  return [...steps].reverse().find(s => s * perMile <= f.w * 0.2) ?? steps[0]!;
}

// ── Drawing (browser) ───────────────────────────────────────────────────────

function loadImage(url: string, timeoutMs = 20000): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    // a busy page (the 3D views are drawn at the same time) can run this late, after the picture has arrived
    const timer = setTimeout(() => {
      if (img.complete && img.naturalWidth > 0) { resolve(img); return; }
      img.onload = null; img.onerror = null; img.src = '';
      reject(new Error('map image timed out'));
    }, timeoutMs);
    img.onload = () => { clearTimeout(timer); resolve(img); };
    img.onerror = () => { clearTimeout(timer); reject(new Error('map image failed to load')); };
    img.src = url;
  });
}

/** A map picture, asked for again once after a moment when the service fails (it answers 500 now and then). */
async function loadMap(url: string): Promise<HTMLImageElement> {
  try {
    return await loadImage(url);
  } catch {
    await new Promise(resolve => setTimeout(resolve, 900));
    return loadImage(url);
  }
}

function canvasOf(w: number, h: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w); canvas.height = Math.round(h);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('no 2D canvas');
  return { canvas, ctx };
}

const FONT = '"Inter", system-ui, sans-serif';
const gold = `#${OM_GOLD}`, ink = `#${OM_INK}`, cream = '#F3EBD9';

/** The olive street base with its place names, for a window. */
async function oliveBase(f: MapFrame): Promise<{ canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D }> {
  const [base, labels] = await Promise.all([
    loadMap(esriExportUrl('Canvas/World_Dark_Gray_Base', f)),
    loadImage(esriExportUrl('Canvas/World_Dark_Gray_Reference', f, { transparent: true })).catch(() => null),
  ]);
  const { canvas, ctx } = canvasOf(f.w, f.h);
  ctx.drawImage(base, 0, 0, canvas.width, canvas.height);
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
  tintOlive(data.data);
  ctx.putImageData(data, 0, 0);
  if (labels) {
    const layer = canvasOf(f.w, f.h);
    layer.ctx.drawImage(labels, 0, 0, canvas.width, canvas.height);
    const ld = layer.ctx.getImageData(0, 0, canvas.width, canvas.height);
    tintLabels(ld.data);
    layer.ctx.putImageData(ld, 0, 0);
    ctx.drawImage(layer.canvas, 0, 0);
  }
  return { canvas, ctx };
}

function plate(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, opts: { fill?: string; color?: string; align?: 'left' | 'center' } = {}) {
  ctx.font = `700 ${size}px ${FONT}`;
  const padX = size * 0.6, w = ctx.measureText(text).width + padX * 2, h = size * 1.9;
  const left = opts.align === 'left' ? x : x - w / 2;
  ctx.fillStyle = opts.fill ?? gold;
  ctx.fillRect(left, y - h / 2, w, h);
  ctx.fillStyle = opts.color ?? ink;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, left + padX, y + size * 0.05);
}

function northAndScale(ctx: CanvasRenderingContext2D, f: MapFrame, latDeg: number) {
  const u = f.w / 100;
  // north arrow, top left
  ctx.fillStyle = cream;
  ctx.beginPath();
  ctx.moveTo(u * 3.2, u * 2.2); ctx.lineTo(u * 4.1, u * 4.6); ctx.lineTo(u * 3.2, u * 4.1); ctx.lineTo(u * 2.3, u * 4.6);
  ctx.closePath(); ctx.fill();
  ctx.font = `700 ${u * 1.8}px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
  ctx.fillText('N', u * 3.2, u * 5.0);
  // scale bar, bottom left
  const miles = scaleBarMiles(f, latDeg);
  const len = milesToPixels(f, latDeg, miles);
  const y = f.h - u * 3.2;
  ctx.fillRect(u * 2.3, y, len, Math.max(2, u * 0.35));
  ctx.textAlign = 'left'; ctx.textBaseline = 'bottom';
  ctx.font = `700 ${u * 1.7}px ${FONT}`;
  ctx.fillText(`${miles} ${miles === 1 ? 'MILE' : 'MILES'}`, u * 2.3, y - u * 0.5);
}

function ring(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, label: string, u: number) {
  ctx.strokeStyle = gold;
  ctx.lineWidth = Math.max(1.5, u * 0.22);
  ctx.setLineDash([u * 1.1, u * 0.8]);
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
  ctx.setLineDash([]);
  ctx.font = `700 ${u * 1.8}px ${FONT}`;
  ctx.fillStyle = gold; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
  ctx.fillText(label, x, y - r - u * 0.5);
}

const shot = (canvas: HTMLCanvasElement, caption?: string): OmShot => ({
  src: canvas.toDataURL('image/jpeg', 0.9), w: canvas.width, h: canvas.height, ...(caption ? { caption } : {}),
});

/**
 * The locator: the site in its city, in the deck's colours, with rings at the distances the page quotes.
 * `label` is the plate beside the site (its street address).
 */
export async function renderLocatorMap(req: {
  lat: number; lon: number; label: string; w: number; h: number; ringsMi?: number[];
}): Promise<OmShot> {
  const rings = req.ringsMi ?? [2, 5];
  const reach = Math.max(...rings) * 1.44;
  const f = frameAround(req.lat, req.lon, reach, req.w, req.h);
  const { canvas, ctx } = await oliveBase(f);
  const u = f.w / 100;
  const [x, y] = framePixel(f, req.lon, req.lat);
  rings.forEach(mi => ring(ctx, x, y, milesToPixels(f, req.lat, mi), `${mi} MI`, u));
  // the site: a gold square, its plate above it
  const s = u * 2.2;
  ctx.fillStyle = gold; ctx.fillRect(x - s / 2, y - s / 2, s, s);
  ctx.strokeStyle = ink; ctx.lineWidth = Math.max(1, u * 0.15); ctx.strokeRect(x - s / 2, y - s / 2, s, s);
  plate(ctx, req.label.toUpperCase(), x, y - s * 1.9, u * 2.4);
  northAndScale(ctx, f, req.lat);
  return shot(canvas);
}

/** The rent-comp map: the subject and each comp at its recorded position, numbered as in the table. */
export async function renderCompMap(req: {
  lat: number; lon: number; comps: Array<{ n: number; lat: number; lon: number }>; w: number; h: number; radiusMi?: number | null;
}): Promise<OmShot> {
  const f = frameFitting([{ lat: req.lat, lon: req.lon }, ...req.comps], req.w, req.h, 0.6, 0.3);
  const { canvas, ctx } = await oliveBase(f);
  const u = f.w / 100;
  const [sx, sy] = framePixel(f, req.lon, req.lat);
  if (req.radiusMi) ring(ctx, sx, sy, milesToPixels(f, req.lat, req.radiusMi), `${req.radiusMi} MI`, u);
  for (const c of req.comps) {
    const [x, y] = framePixel(f, c.lon, c.lat);
    const r = u * 1.9;
    ctx.fillStyle = gold; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = ink; ctx.lineWidth = Math.max(1, u * 0.2); ctx.stroke();
    ctx.fillStyle = ink; ctx.font = `700 ${u * 2}px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(String(c.n), x, y + u * 0.1);
  }
  const s = u * 2.2;
  ctx.fillStyle = gold; ctx.fillRect(sx - s / 2, sy - s / 2, s, s);
  ctx.strokeStyle = ink; ctx.lineWidth = Math.max(1, u * 0.2); ctx.strokeRect(sx - s / 2, sy - s / 2, s, s);
  plate(ctx, 'SUBJECT', sx, sy - s * 1.7, u * 1.9);
  northAndScale(ctx, f, req.lat);
  return shot(canvas);
}

/**
 * The site today: aerial imagery of the parcel and its block, the parcel outlined. `ring` is the parcel boundary in
 * Web Mercator metres (the plan's own frame).
 */
export async function renderSiteToday(req: {
  ring: Array<[number, number]>; w: number; h: number; mapboxToken?: string | null;
}): Promise<OmShot> {
  const xs = req.ring.map(p => p[0]), ys = req.ring.map(p => p[1]);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  // the parcel fills about two fifths of the picture: its block and its streets are the context
  let halfW = ((Math.max(...xs) - Math.min(...xs)) / 2) * 2.5, halfH = ((Math.max(...ys) - Math.min(...ys)) / 2) * 2.5;
  if (halfW / halfH < req.w / req.h) halfW = halfH * (req.w / req.h); else halfH = halfW / (req.w / req.h);
  const f: MapFrame = { xmin: cx - halfW, ymin: cy - halfH, xmax: cx + halfW, ymax: cy + halfH, w: req.w, h: req.h };
  const sw = mercatorToLonLat(f.xmin, f.ymin), ne = mercatorToLonLat(f.xmax, f.ymax);
  // Mapbox serves at most 1280 px a side; it is asked at half size and doubled (@2x)
  const mw = Math.min(1280, Math.round(f.w / 2)), mh = Math.round(mw * (f.h / f.w));
  const mapbox = req.mapboxToken
    ? `https://api.mapbox.com/styles/v1/mapbox/satellite-v9/static/[${sw.lon},${sw.lat},${ne.lon},${ne.lat}]/${mw}x${mh}@2x?access_token=${encodeURIComponent(req.mapboxToken)}&attribution=false&logo=false`
    : null;
  const esri = esriExportUrl('World_Imagery', f, { format: 'jpg' });
  let credit = 'Esri World Imagery';
  const fromEsri = () => loadMap(esri);
  const img = mapbox ? await loadImage(mapbox).then(i => { credit = 'Mapbox'; return i; }).catch(fromEsri) : await fromEsri();
  const { canvas, ctx } = canvasOf(f.w, f.h);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const u = f.w / 100;
  const path = () => {
    ctx.beginPath();
    req.ring.forEach(([x, y], i) => {
      const px = ((x - f.xmin) / (f.xmax - f.xmin)) * f.w, py = ((f.ymax - y) / (f.ymax - f.ymin)) * f.h;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    });
    ctx.closePath();
  };
  ctx.lineJoin = 'round';
  path(); ctx.fillStyle = 'rgba(201, 169, 106, 0.16)'; ctx.fill();
  path(); ctx.strokeStyle = 'rgba(40, 34, 16, 0.75)'; ctx.lineWidth = u * 0.75; ctx.stroke();
  path(); ctx.strokeStyle = gold; ctx.lineWidth = u * 0.4; ctx.stroke();
  return { ...shot(canvas), credit };
}
