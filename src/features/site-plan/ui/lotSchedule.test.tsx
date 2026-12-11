import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { sfV1ToElements, type SfV1Response } from '../api/sfV1Plan';
import heiman from '../api/__fixtures__/heiman-550510.json';
import { lotSchedule } from './lotSchedule';
import TabulationPanel from './TabulationPanel';
import type { SiteMetrics } from '../../../engine/types';

describe('lotSchedule (LIVE-10)', () => {
  const { elements, summary } = sfV1ToElements(heiman.plan as unknown as SfV1Response);

  it('lists 43 lots on the Heiman fixture', () => {
    const rows = lotSchedule(elements, { units: summary.lots });
    expect(rows).toHaveLength(43);
    expect(rows[0]?.lot).toMatch(/Lot 1/i);
    expect(rows[0]?.widthFt).toBe(55);
    expect(rows[0]?.depthFt).toBe(110);
    expect(rows[0]?.areaSqFt).toBeGreaterThan(5000);
  });

  it('fills the Schedule tab when there is no apartment unit mix', () => {
    render(
      <TabulationPanel
        elements={elements}
        metrics={{ totalUnits: summary.lots } as SiteMetrics}
        plannerCtx={null}
      />,
    );
    expect(screen.getByTestId('lot-schedule')).toBeTruthy();
    expect(screen.getAllByTestId('lot-schedule-row')).toHaveLength(43);
  });
});
