/**
 * The ten Middle Tennessee placement designs are exterior-only studies: a 3D model reduced from the 4K render, footprint
 * rectangles and measured door thresholds, with no rooms (the reference floor plans are separate). The room-drawing and
 * photoreal-elevation checks cover authored room plans; these are the checks that apply to an exterior study.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { HOME_DESIGNS } from './originalDesigns';
import { doorAnchors, roofHeight } from './drawings';
import { isVerifiedWarwick, generatorOutputUrl } from './warwickVerifiedSource';
import { portfolioExteriorUrl, PORTFOLIO_PLACEMENT_DESIGNS } from './portfolioPlacement';

const studies = HOME_DESIGNS.filter(h => h.exteriorAsset);
const within = ([x, y]: number[], [sx, sy, sw, sd]: number[], tol = 0.05) =>
  x! >= sx! - tol && x! <= sx! + sw! + tol && y! >= sy! - tol && y! <= sy! + sd! + tol;

describe('Middle Tennessee exterior-only studies', () => {
  it('are the ten placement designs, all in the catalogue', () => {
    expect(studies.map(h => h.id)).toEqual(PORTFOLIO_PLACEMENT_DESIGNS.map(h => h.id));
    expect(studies).toHaveLength(10);
  });

  it.each(studies)('$name: one entry, a vehicle door per garage, inside its fit screen', home => {
    const asset = home.exteriorAsset!;
    const anchors = doorAnchors(home);
    expect(anchors.filter(a => a.kind === 'entry')).toHaveLength(1);
    expect(anchors.filter(a => a.kind === 'garage')).toHaveLength(asset.garage.length);
    expect(asset.garage.length).toBeGreaterThan(0);
    expect(roofHeight(home)).toBe(asset.heightFt);
    expect(asset.heightFt).toBeGreaterThan(home.heights[0]!);
    // no interior is claimed for an exterior study
    expect(home.levels.every(l => l.rooms.length === 0)).toBe(true);
    for (const v of home.volumes) {
      const [x, y, w, d] = v.rect;
      for (const corner of [[x, y], [x + w, y], [x, y + d], [x + w, y + d]]) expect(within(corner, asset.screen), `${home.id} volume`).toBe(true);
    }
    expect(within(asset.entry, asset.screen), `${home.id} entry`).toBe(true);
    for (const g of asset.garage) expect(within(g.at, asset.screen, 0.6) || !!asset.court, `${home.id} garage`).toBe(true);
  });

  it.each(studies)('$name ships its placement model (matching its recorded hash) and its catalog render', home => {
    const { slug, sha256 } = home.exteriorAsset!;
    const glb = resolve(process.cwd(), 'public'+portfolioExteriorUrl(slug,home.modelRevision));
    expect(createHash('sha256').update(readFileSync(glb)).digest('hex')).toBe(sha256);
    const render = isVerifiedWarwick(slug,home.modelRevision) ? generatorOutputUrl('gh01','facade') : `/home-designs/middle-tennessee/4k/${slug}.webp`;
    expect(existsSync(resolve(process.cwd(), 'public'+render))).toBe(true);
  });
});
