import React from 'react';
import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { buildOmDeckModel } from './deckModel';
import { OmDeckThumb, OmSlideView } from './OmDeckPreview';
import { OM_ACCENT, OM_CREAM, OM_DISPLAY, OM_INK } from './omTheme';

describe('OmDeckPreview', () => {
  it('renders Callington theme tokens on the title and overview thumb', () => {
    const model = buildOmDeckModel({
      audience: 'lp',
      address: '1710 Meharry Blvd',
      schemeName: 'Concept A',
      revision: 'r1',
      zoning: 'MUG-A',
      acres: 2.1,
      financials: null,
    });
    const { container } = render(<OmDeckThumb model={model} />);
    const root = container.querySelector('[data-testid="documents-om-preview"]') as HTMLElement;
    expect(root).toBeTruthy();
    expect(root.style.getPropertyValue('--om-ink').toLowerCase()).toBe(`#${OM_INK}`.toLowerCase());
    expect(root.style.getPropertyValue('--om-cream').toLowerCase()).toBe(`#${OM_CREAM}`.toLowerCase());
    expect(root.style.getPropertyValue('--om-accent').toLowerCase()).toBe(`#${OM_ACCENT}`.toLowerCase());
    expect(root.style.getPropertyValue('--om-display')).toContain(OM_DISPLAY);
    expect(root.textContent).toMatch(/matches download/);
    expect(root.textContent).toMatch(/LP Investor/i);
  });

  it('uses the same widescreen aspect as the PPTX for each slide', () => {
    const model = buildOmDeckModel({
      audience: 'lp',
      address: '1 Main',
      schemeName: 'Plan',
      revision: null,
      zoning: null,
      acres: null,
      financials: null,
    });
    const title = model.slides[0];
    const { container } = render(
      <OmSlideView model={model} slide={title} index={0} total={model.slides.length} />,
    );
    const slide = container.querySelector('.om-slide') as HTMLElement;
    expect(slide.style.aspectRatio).toMatch(/13\.333/);
  });
});
