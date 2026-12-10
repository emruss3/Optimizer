import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { PortfolioElevationReview } from './PortfolioModelReview';
import { PORTFOLIO_PLACEMENT_DESIGNS } from './portfolioPlacement';
import manifest from './portfolioObliqueReceipts.json';
import { generatorOutputUrl, isVerifiedWarwick } from './warwickVerifiedSource';
import reviews from './portfolioGeneratorReviews.json';

const digest = (data: Buffer) => createHash('sha256').update(data).digest('hex');
const receipts: Readonly<Record<string, {
  imageSha256: string; meshSha256: string; recipe: string;
  azimuthDeg: number; eyeHeightM: number; width: number; height: number;
}>> = manifest;
const dir = 'public/home-designs/middle-tennessee/placement';
afterEach(cleanup);

describe('street three-quarter model review', () => {
  it.each(PORTFOLIO_PLACEMENT_DESIGNS)('uses the current placed mesh for $name', (home) => {
    const asset = home.exteriorAsset!;
    const stem = `${asset.slug}-v${home.modelRevision ?? '1'}`;
    if (isVerifiedWarwick(asset.slug,home.modelRevision)) {
      const facade=generatorOutputUrl('gh01','facade');
      expect(digest(readFileSync('public'+facade))).toBe(reviews.gh01.artifacts.facade.sha256);
      render(<PortfolioElevationReview home={home} />);
      fireEvent.click(screen.getByRole('button',{name:'Street three-quarter'}));
      expect(screen.getByRole('img',{name:/street three-quarter of the live placement mesh/})).toHaveAttribute('src',facade);
      return;
    }
    const receipt = receipts[stem];
    expect(receipt).toMatchObject({
      meshSha256: asset.sha256, recipe: 'street-oblique-v1', azimuthDeg: asset.slug === 'gh01' ? -32 : 32, eyeHeightM: 1.76, width: 1100, height: 606,
    });
    expect(digest(readFileSync(`${dir}/${stem}.glb`))).toBe(receipt!.meshSha256);
    const file = readFileSync(`${dir}/obliques/${stem}.webp`);
    expect(file.toString('ascii', 8, 12)).toBe('WEBP');
    expect(digest(file)).toBe(receipt!.imageSha256);
    render(<PortfolioElevationReview home={home} />);
    expect(screen.getByRole('img', {name: /street front elevation/})).toHaveAttribute('src', expect.stringContaining(`/elevations/${stem}-front.webp`));
    fireEvent.click(screen.getByRole('button', {name: 'Street three-quarter'}));
    expect(screen.getByRole('img', {name: /street three-quarter of the live placement mesh/}))
      .toHaveAttribute('src', expect.stringContaining(`/obliques/${stem}.webp`));
    expect(screen.getByText(/neutral ground is for review only/)).toBeInTheDocument();
  });

  it('does not show a three-quarter button for an obsolete mesh receipt', () => {
    const current = PORTFOLIO_PLACEMENT_DESIGNS[0]!;
    const exteriorAsset = { ...current.exteriorAsset!, sha256: 'a-different-mesh' };
    render(<PortfolioElevationReview home={{ ...current, exteriorAsset }} />);
    expect(screen.queryByRole('button', {name: 'Street three-quarter'})).not.toBeInTheDocument();
  });
});
