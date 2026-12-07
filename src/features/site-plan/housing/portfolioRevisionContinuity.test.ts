import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { authoredHomeRevision, findAuthoredHome, resolveHomeRender } from '../scene/homeRenderIdentity';
import { PORTFOLIO_PLACEMENT_DESIGNS } from './portfolioPlacement';

const path = 'public/home-designs/middle-tennessee/placement';
const digest = (file: Buffer) => createHash('sha256').update(file).digest('hex');

describe('Middle Tennessee model publication continuity', () => {
  it.each(PORTFOLIO_PLACEMENT_DESIGNS)('preserves saved model revisions for $name', home => {
    const asset = home.exteriorAsset!;
    const latest = Number(authoredHomeRevision(home));
    expect(latest).toBeGreaterThanOrEqual(3);

    for (let version = 1; version <= latest; version += 1) {
      const revision = String(version);
      const pinned = findAuthoredHome(home.id, revision);
      expect(pinned?.exteriorAsset?.slug, `${asset.slug} v${version}`).toBe(asset.slug);
      expect(authoredHomeRevision(pinned!)).toBe(revision);
      const file = readFileSync(`${path}/${asset.slug}-v${revision}.glb`);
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
    expect(home.volumes).toEqual(depth.volumes);
    expect(home.parking).toBe(depth.parking);
    expect(home.cars).toBe(depth.cars);
    expect(asset.entry).toEqual(depth.exteriorAsset?.entry);
    expect(asset.garage).toEqual(depth.exteriorAsset?.garage);
    expect(asset.court).toEqual(depth.exteriorAsset?.court);
  });
});
