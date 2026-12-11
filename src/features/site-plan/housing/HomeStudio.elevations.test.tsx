import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import HomeStudio from './HomeStudio';
import type { HomeDesign } from './originalDesigns';
import { HOME_DESIGNS } from './originalDesigns';

const stockWithoutElevations: HomeDesign = {
  ...HOME_DESIGNS[0]!,
  id: 'abhp:1754-00010',
  name: 'ABHP stock stand-in',
  setting: 'Buildable stock',
};

/** Elevations can be reviewed in the unfiltered library, behind "Browse all plans". */
function openConceptElevations() {
  fireEvent.click(screen.getByTestId('home-browse-all'));
  expect(screen.getByRole('tab', { name: /Plan library/ }).getAttribute('aria-selected')).toBe('true');
  fireEvent.click(screen.getByRole('button', { name: 'Elevations' }));
}

describe('HomeStudio Elevations — photoreal vs diagram', () => {
  it('defaults Elevations to Diagram for designs with photoreal assets', () => {
    const withAssets = HOME_DESIGNS.find((h) => h.id === 'tn-west-heiman-b2-study-v1')!;
    render(
      <HomeStudio
        elements={[]}
        designs={[withAssets]}
        stockPlans={[]}
        onClose={() => undefined}
        onPreview={() => undefined}
      />,
    );
    openConceptElevations();
    expect(screen.getByTestId('home-elevation-diagram')).toBeTruthy();
    expect(screen.queryByTestId('home-elevation-photo')).toBeNull();
    expect(screen.getByTestId('home-elevation-photoreal')).toBeTruthy();
  });

  it('shows Photoreal when opted in for a design that has elevation assets', () => {
    const withAssets = HOME_DESIGNS.find((h) => h.id === 'tn-west-heiman-b2-study-v1')!;
    render(
      <HomeStudio
        elements={[]}
        designs={[withAssets]}
        stockPlans={[]}
        onClose={() => undefined}
        onPreview={() => undefined}
      />,
    );
    openConceptElevations();
    fireEvent.click(screen.getByTestId('home-elevation-photoreal'));
    expect(screen.getByTestId('home-elevation-photo')).toBeTruthy();
    const img = screen.getByTestId('home-elevation-photo').querySelector('img');
    expect(img?.getAttribute('src')).toBe(
      '/home-designs/tn-west-heiman-b2-study-v1-elevation-front-v2.webp',
    );
  });

  it('falls back to Diagram and hides Photoreal when elevation assets are missing', () => {
    render(
      <HomeStudio
        elements={[]}
        designs={[stockWithoutElevations]}
        stockPlans={[]}
        onClose={() => undefined}
        onPreview={() => undefined}
      />,
    );
    openConceptElevations();
    expect(screen.getByTestId('home-elevation-diagram')).toBeTruthy();
    expect(screen.queryByTestId('home-elevation-photoreal')).toBeNull();
    expect(screen.queryByTestId('home-elevation-photo')).toBeNull();
  });

  it('onError on a photoreal image falls back to Diagram', () => {
    const withAssets = HOME_DESIGNS.find((h) => h.id === 'tn-west-heiman-b2-study-v1')!;
    render(
      <HomeStudio
        elements={[]}
        designs={[withAssets]}
        stockPlans={[]}
        onClose={() => undefined}
        onPreview={() => undefined}
      />,
    );
    openConceptElevations();
    fireEvent.click(screen.getByTestId('home-elevation-photoreal'));
    const img = screen.getByTestId('home-elevation-photo').querySelector('img')!;
    fireEvent.error(img);
    expect(screen.getByTestId('home-elevation-diagram')).toBeTruthy();
    expect(screen.queryByTestId('home-elevation-photo')).toBeNull();
  });
});

it('defaults to the placement model, offers both faces, and reports missing interiors', () => {
  const cottage = HOME_DESIGNS.find(h => h.id === 'tn-west-heiman-a-presentation-v1')!;
  render(<HomeStudio elements={[]} designs={[cottage]} stockPlans={[]} onClose={() => undefined} onPreview={() => undefined} />);
  fireEvent.click(screen.getByTestId('home-browse-all'));
  const src = () => screen.getByTestId('home-exterior-model').querySelector('img')?.getAttribute('src');
  expect(src()).toContain('model-v1/tn-west-heiman-a-presentation-v1-front.webp');
  fireEvent.click(screen.getByRole('button', { name: 'Rear' }));
  expect(src()).toContain('model-v1/tn-west-heiman-a-presentation-v1-rear.webp');
  fireEvent.error(screen.getByTestId('home-exterior-model').querySelector('img')!);
  expect(screen.getByText(/Model render unavailable/)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Interiors' }));
  expect(screen.getByTestId('home-interiors-missing')).toBeTruthy();
});
