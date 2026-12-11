import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import reviews from './portfolioGeneratorReviews.json';
import { findHome } from './originalDesigns';
import { portfolioExteriorUrl, portfolioPlacementId } from './portfolioPlacement';
import { findAuthoredHome } from '../scene/homeRenderIdentity';

describe('source generator catalog reviews', () => {
  it.each(Object.entries(reviews))('pins the output bundle and the correct placement for %s', (slug,review) => {
    const root=`public/home-designs/middle-tennessee/generator-reviews/${slug}/${review.revision}`;
    expect(JSON.parse(readFileSync(root+'/review.json','utf8'))).toEqual(review);
    for (const output of Object.values(review.artifacts)) {
      expect(createHash('sha256').update(readFileSync(root+'/'+output.file)).digest('hex')).toBe(output.sha256);
    }
    expect(review.revision).toContain(review.artifacts.model.sha256.slice(0,12));
    const audit=JSON.parse(readFileSync(root+'/'+review.artifacts.audit.file,'utf8'));
    expect(audit.checkedOpenings ?? audit.roundtripHostedOpenings).toBe(review.checkedOpenings);
    const placed=findHome(portfolioPlacementId(slug));
    if (slug==='gh01') {
      expect(placed?.modelRevision).toBe('8');
      expect(portfolioExteriorUrl(slug,'8')).toBe('/'+root.replace(/^public\//,'')+'/'+review.artifacts.model.file);
      expect(placed?.exteriorAsset?.sha256).toBe(review.artifacts.model.sha256);
      expect(findAuthoredHome(placed!.id,'7')?.exteriorAsset?.sha256).not.toBe(review.artifacts.model.sha256);
    } else {
      expect(`${slug}-v${placed?.modelRevision}`).toBe(review.legacyPlacement);
      expect(placed?.exteriorAsset?.sha256).not.toBe(review.artifacts.model.sha256);
    }
  });
});
