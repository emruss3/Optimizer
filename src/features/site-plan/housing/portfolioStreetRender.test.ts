import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PORTFOLIO_PLACEMENT_DESIGNS } from './portfolioPlacement';
import receiptIndex from './portfolioStreetRenderReceipts.json';

const receipts: Readonly<Record<string,{revision:string;meshSha256:string}>> = receiptIndex;

describe('portfolio street renders', () => {
  it.each(PORTFOLIO_PLACEMENT_DESIGNS)('pins the native UHD image and thumb to the mesh currently placed for $name', home => {
    const slug=home.exteriorAsset!.slug;
    const root = 'public/home-designs/middle-tennessee/';
    const manifest = JSON.parse(readFileSync(root + '4k/render-manifest.json', 'utf-8'));
    const receipt = manifest[slug];
    expect(receipt.placement_revision).toBe(home?.modelRevision);
    expect(receipt.model).toBe(slug + '-v' + home?.modelRevision + '.glb');
    expect([receipt.width, receipt.height]).toEqual([3840, 2160]);
    const hash = (path: string) => createHash('sha256').update(readFileSync(root + path)).digest('hex');
    expect(hash('placement/' + receipt.model)).toBe(receipt.model_sha256);
    expect(receipt.model_sha256).toEqual(home.exteriorAsset!.sha256);
    expect(receipts[slug]).toEqual({revision:home.modelRevision,meshSha256:home.exteriorAsset!.sha256});
    expect(hash(`4k/${slug}.webp`)).toBe(receipt.image_sha256);
    expect(hash(`${slug}.webp`)).toBe(receipt.thumbnail_sha256);
  });
});
