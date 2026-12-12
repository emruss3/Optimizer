import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import type { Element } from '../../../engine/types';
import { SELECTABLE_HOME_DESIGNS } from './originalDesigns';
import FillAllLotsPanel from './FillAllLotsPanel';

function house(id: string, designId: string | null): Element {
  return {
    id,
    name: id,
    type: 'building',
    geometry: {
      type: 'Polygon',
      coordinates: [[[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]]],
    },
    properties: {
      house: true,
      ...(designId ? { housingDesignId: designId } : {}),
    },
  } as unknown as Element;
}

describe('FillAllLotsPanel empty-only scope', () => {
  it('disables empty-only and says no empty lots when every pad already has a home', async () => {
    render(
      <FillAllLotsPanel
        elements={[
          house('h1', 'tn-middle-gh02-v1'),
          house('h2', 'tn-middle-mj01-v1'),
        ]}
        designs={SELECTABLE_HOME_DESIGNS}
        onCommit={() => true}
      />,
    );
    screen.getByTestId('fill-all-lots').setAttribute('open', '');
    const scope = screen.getByTestId('fill-all-scope') as HTMLSelectElement;
    await waitFor(() => expect(scope.value).toBe('all'));
    const emptyOpt = Array.from(scope.options).find(o => o.value === 'empty');
    expect(emptyOpt?.disabled).toBe(true);
    expect(emptyOpt?.textContent).toMatch(/no empty lots/i);
    expect(screen.getByTestId('fill-all-apply')).toHaveTextContent(/Fill all 2 lots/);
  });

  it('keeps empty-only when empty pads remain', () => {
    render(
      <FillAllLotsPanel
        elements={[house('h1', null), house('h2', 'tn-middle-gh02-v1')]}
        designs={SELECTABLE_HOME_DESIGNS}
        onCommit={vi.fn(() => true)}
      />,
    );
    screen.getByTestId('fill-all-lots').setAttribute('open', '');
    const scope = screen.getByTestId('fill-all-scope') as HTMLSelectElement;
    expect(scope.value).toBe('empty');
    const emptyOpt = Array.from(scope.options).find(o => o.value === 'empty');
    expect(emptyOpt?.disabled).toBe(false);
    expect(emptyOpt?.textContent).toMatch(/All empty lots \(1\)/);
  });
});
