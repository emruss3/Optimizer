import { describe, expect, it } from 'vitest';
import {
  esriExportUrl, frameAround, frameFitting, framePixel, lonLatToMercator, mercatorToLonLat, milesToPixels, scaleBarMiles,
  tintLabels, tintOlive,
} from './omMaps';
import { compassSide, heroPackHasAny, OM_SHOT_PX } from './omHero';
import { omCompPins, omSiteLocation } from './omHeroCapture';
import { MEHARRY_SOURCES } from './__fixtures__/meharry';

const LAT = 36.1665, LON = -86.8062;

describe('deck maps', () => {
  it('frames a map around the site at the slot proportions, with the site in the middle', () => {
    const { w, h } = OM_SHOT_PX.locator;
    const f = frameAround(LAT, LON, 7.2, w, h);
    expect((f.xmax - f.xmin) / (f.ymax - f.ymin)).toBeCloseTo(w / h, 6);
    const [px, py] = framePixel(f, LON, LAT);
    expect(px).toBeCloseTo(w / 2, 3);
    expect(py).toBeCloseTo(h / 2, 3);
    // 7.2 miles from the centre is the top edge
    expect(milesToPixels(f, LAT, 7.2)).toBeCloseTo(h / 2, 0);
    // north is up: a point further north has a smaller y
    expect(framePixel(f, LON, LAT + 0.01)[1]).toBeLessThan(py);
  });

  it('fits the subject and its comps with room around them', () => {
    const pts = [{ lat: LAT, lon: LON }, { lat: 36.1522, lon: -86.7842 }, { lat: 36.1893, lon: -86.7605 }];
    const f = frameFitting(pts, 1400, 1400);
    for (const p of pts) {
      const [x, y] = framePixel(f, p.lon, p.lat);
      expect(x).toBeGreaterThan(1400 * 0.08);
      expect(x).toBeLessThan(1400 * 0.92);
      expect(y).toBeGreaterThan(1400 * 0.08);
      expect(y).toBeLessThan(1400 * 0.92);
    }
    // a single point still gets a neighbourhood, not a pinhole
    const one = frameFitting([{ lat: LAT, lon: LON }], 1000, 1000, 0.5);
    expect(milesToPixels(one, LAT, 0.5)).toBeLessThanOrEqual(500.5);
  });

  it('converts to and from Web Mercator', () => {
    const m = lonLatToMercator(LON, LAT);
    const back = mercatorToLonLat(m.x, m.y);
    expect(back.lon).toBeCloseTo(LON, 6);
    expect(back.lat).toBeCloseTo(LAT, 6);
  });

  it('asks the map service for exactly the frame, at the picture size', () => {
    const f = frameAround(LAT, LON, 2, 800, 400);
    const url = new URL(esriExportUrl('Canvas/World_Dark_Gray_Base', f));
    expect(url.pathname).toMatch(/Canvas\/World_Dark_Gray_Base\/MapServer\/export$/);
    expect(url.searchParams.get('size')).toBe('800,400');
    expect(url.searchParams.get('bbox')!.split(',').map(Number)).toEqual([f.xmin, f.ymin, f.xmax, f.ymax]);
    expect(url.searchParams.get('bboxSR')).toBe('3857');
  });

  it("recolours the grey base into the deck's olive: dark water, olive land, cream roads", () => {
    const px = new Uint8ClampedArray([20, 20, 20, 255, 60, 60, 60, 255, 140, 140, 140, 255]);
    tintOlive(px);
    const lum = (i: number) => px[i]! + px[i + 1]! + px[i + 2]!;
    expect(lum(0)).toBeLessThan(lum(4));
    expect(lum(4)).toBeLessThan(lum(8));
    expect(px[4]).toBeGreaterThan(px[6]!); // olive: red above blue
    expect([px[8], px[9], px[10]]).toEqual([0xe6, 0xdc, 0xc0]);
    const label = new Uint8ClampedArray([200, 200, 200, 128]);
    tintLabels(label);
    expect(label[0]).toBeGreaterThan(label[2]!);
    expect(label[3]).toBeGreaterThan(0);
  });

  it('picks a round scale bar that fits the picture', () => {
    const f = frameAround(LAT, LON, 7.2, 1600, 1800);
    const miles = scaleBarMiles(f, LAT);
    expect([0.1, 0.25, 0.5, 1, 2, 5, 10, 20]).toContain(miles);
    expect(milesToPixels(f, LAT, miles)).toBeLessThan(1600 * 0.3);
  });
});

describe('hero pack', () => {
  it('names the side a view is taken from', () => {
    expect(compassSide(0)).toBe('south');
    expect(compassSide(90)).toBe('east');
    expect(compassSide(180)).toBe('north');
    expect(compassSide(270)).toBe('west');
    expect(compassSide(315)).toBe('south-west');
    expect(compassSide(-45)).toBe('south-west');
  });

  it('takes each slot at its own proportions on the sheet', () => {
    expect(OM_SHOT_PX.cover.w / OM_SHOT_PX.cover.h).toBeCloseTo(13.333 / 7.5, 2);
    expect(OM_SHOT_PX.portrait.h).toBeGreaterThan(OM_SHOT_PX.portrait.w);
    expect(OM_SHOT_PX.strip.h).toBeGreaterThan(OM_SHOT_PX.strip.w);
    expect(OM_SHOT_PX.compMap.w).toBe(OM_SHOT_PX.compMap.h);
  });

  it('knows an empty pack from one with a picture', () => {
    expect(heroPackHasAny(null)).toBe(false);
    expect(heroPackHasAny({ views: [] })).toBe(false);
    expect(heroPackHasAny({ locator: { src: 'data:,', w: 1, h: 1 } })).toBe(true);
  });

  it("places the site from the parcel record, or from the parcel line when the record has no point", () => {
    const m = lonLatToMercator(LON, LAT);
    const ring = [[m.x - 50, m.y - 40], [m.x + 50, m.y - 40], [m.x + 50, m.y + 40], [m.x - 50, m.y + 40], [m.x - 50, m.y - 40]];
    const fromRecord = omSiteLocation('1710 MEHARRY BLVD, Nashville, TN', ring, { lat: 36.2, lon: -86.7 })!;
    expect([fromRecord.lat, fromRecord.lon]).toEqual([36.2, -86.7]);
    expect(fromRecord.label).toBe('1710 MEHARRY BLVD');
    const fromRing = omSiteLocation('1710 MEHARRY BLVD', ring, null)!;
    expect(fromRing.lat).toBeCloseTo(LAT, 4);
    expect(fromRing.lon).toBeCloseTo(LON, 4);
    expect(omSiteLocation('x', null, null)).toBeNull();
  });

  it('numbers the map pins as the comparables table numbers its rows', () => {
    // the second-nearest comp has no position on file: it keeps its number in the table and is left off the map
    const nearest = [...MEHARRY_SOURCES.comps].sort((a, b) => (a.dist_mi ?? Infinity) - (b.dist_mi ?? Infinity));
    const placed = { ...MEHARRY_SOURCES, comps: MEHARRY_SOURCES.comps.map(c => (
      c === nearest[1] ? { ...c, lat: null, lon: null } : { ...c, lat: LAT + 0.001 * c.comp_id % 0.02, lon: LON + 0.01 }
    )) };
    const pins = omCompPins(placed);
    expect(pins.map(p => p.n)).toEqual([1, 3, 4, 5].slice(0, pins.length));
    expect(pins.every(p => p.n >= 1 && p.n <= 5 && Number.isFinite(p.lat) && Number.isFinite(p.lon))).toBe(true);
    expect(pins.map(p => p.n)).toEqual([...pins.map(p => p.n)].sort((a, b) => a - b));
    const noPoint = { ...MEHARRY_SOURCES, comps: MEHARRY_SOURCES.comps.map(c => ({ ...c, lat: null, lon: null })) };
    expect(omCompPins(noPoint)).toEqual([]);
    expect(omCompPins(null)).toEqual([]);
  });
});
