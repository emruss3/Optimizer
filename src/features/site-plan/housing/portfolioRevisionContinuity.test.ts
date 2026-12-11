import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { authoredHomeRevision, findAuthoredHome, resolveHomeRender } from '../scene/homeRenderIdentity';
import { portfolioExteriorUrl, PORTFOLIO_PLACEMENT_DESIGNS } from './portfolioPlacement';

const digest = (file: Buffer) => createHash('sha256').update(file).digest('hex');

describe('Middle Tennessee model publication continuity', () => {
  it.each(PORTFOLIO_PLACEMENT_DESIGNS)('preserves saved model revisions for $name', home => {
    const asset = home.exteriorAsset!;
    const latest = Number(authoredHomeRevision(home));
    expect(latest).toBeGreaterThanOrEqual(3);

    for (let version = 1; version <= latest; version += 1) {
      // Harpeth v6–v8 were working studies, never published as placements.
      if (asset.slug === 'br02' && version >= 6 && version <= 8) continue;
      const revision = String(version);
      const pinned = findAuthoredHome(home.id, revision);
      expect(pinned?.exteriorAsset?.slug, `${asset.slug} v${version}`).toBe(asset.slug);
      expect(authoredHomeRevision(pinned!)).toBe(revision);
      const file = readFileSync(`public${portfolioExteriorUrl(asset.slug,revision)}`);
      expect(digest(file), `${asset.slug} v${version}`).toBe(pinned!.exteriorAsset!.sha256);
      const placement = resolveHomeRender({
        housingDesignId: home.id, housingAssetVersion: revision,
        housingPlacementStatus: 'placed', housingElevation: 'Original',
        homeOrigin: [31, 49], homeAxis: [35, 52],
      });
      expect(placement).toMatchObject({
        status: 'plan-model', revision, origin: [31, 49], axis: [35, 52],
        design: { exteriorAsset: { slug: asset.slug, sha256: pinned!.exteriorAsset!.sha256 } },
      });
    }
  });

  it.each(PORTFOLIO_PLACEMENT_DESIGNS)('keeps previously checked plans and lot access for $name', home => {
    const asset = home.exteriorAsset!;
    const depth = findAuthoredHome(home.id, asset.slug === 'mj01' ? '5' : '3')!;
    expect(home.cars).toBe(depth.cars);
    if(asset.slug==='mj01'){
      expect(home.levels).toHaveLength(2);
      expect(asset.entry).toEqual([17.3,-5.8]);
      expect(asset.garage).toEqual([{at:[26.85,0],width:8.7},{at:[38.1,0],width:8.7}]);
      expect(findAuthoredHome(home.id,'6')?.exteriorAsset?.garage).toEqual(depth.exteriorAsset?.garage);
      return;
    }
    if(asset.slug==='gh02'){
      expect(home.levels).toHaveLength(3);
      expect(asset.entry).toEqual([4,-2.4]);
      expect(asset.garage).toEqual([{at:[25,0],width:18}]);
      expect(findAuthoredHome(home.id,'7')?.exteriorAsset?.garage).toEqual(depth.exteriorAsset?.garage);
      return;
    }
    if (asset.slug === 'gh01') {
      // Warwick V5 intentionally replaces the front-loading wing with the reference-facing court.
      // The full geometric, positive-fit, and archived-drive assertions live in catalogCompletion.
      expect(home.parking).toBe('side');
      expect(asset.garage).toEqual([{ at: [expect.closeTo(26.725,2),expect.closeTo(13.534,2)], width: 18, face:'left' }]);
      expect(asset.entryFace).toBe('left');
      expect(asset.court?.driveFace).toBe('front');
      expect(findAuthoredHome(home.id,'7')?.exteriorAsset?.garage).toEqual([{ at: [54.6,.4],width:18,face:'left' }]);
      expect(findAuthoredHome(home.id,'7')?.exteriorAsset?.entry).toEqual(depth.exteriorAsset?.entry);
      expect(findAuthoredHome(home.id, '4')?.exteriorAsset?.garage).toEqual(depth.exteriorAsset?.garage);
      return;
    }
    expect(asset.entry).toEqual(depth.exteriorAsset?.entry);
    expect(home.volumes).toEqual(depth.volumes);
    expect(home.parking).toBe(depth.parking);
    expect(asset.garage).toEqual(depth.exteriorAsset?.garage);
    expect(asset.court).toEqual(depth.exteriorAsset?.court);
  });
});
