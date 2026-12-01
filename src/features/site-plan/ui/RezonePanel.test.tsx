import { describe, it, expect } from 'vitest';
import React, { useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { RezonePanel } from './RezonePanel';
import { rezoneSummary, type RezoneOptions } from '../api/rezoneOptions';

// 2700 W Heiman St (R6, 42.35 ac): fn_rezone_options_app, 2026-12-01 (a subset)
const OPTS: RezoneOptions = {
  district: 'R6', acres: 42.35, source: 'jurisdiction_zoning_standards · Metro code 17.12.020',
  options: [
    { district: 'RM20', subtype: 'Multi Family', lots_max: 491, min_lot_sf: 3750, homes_per_lot: 1, attached_max: 847, mf_max: 847, density_du_ac: 20, mf_far: 0.8, height_ft: 30, max_homes: 847 },
    { district: 'MUL', subtype: 'Mixed Use', lots_max: 491, attached_max: 1229, mixed_far: 1, max_homes: 1229 },
    { district: 'R6', subtype: 'Two Family', current: true, lots_max: 307, min_lot_sf: 6000, homes_per_lot: 2, lot_far: 0.5, max_homes: 614 },
    { district: 'RS10', subtype: 'Single Family', lots_max: 184, homes_per_lot: 1, max_homes: 184 },
  ],
};
const Host = () => { const [t, setT] = useState<string | null>(null); return <RezonePanel options={OPTS} target={t} onTarget={setT} />; };

describe('the rezoning scenario (owner, 12-01: an option to upzone)', () => {
  it('shows the by-right caps and offers only districts that allow more homes', () => {
    render(<Host />);
    expect(screen.getByTestId('rezone-current').textContent).toContain('307 lots (614 homes as two-family)');
    const opts = [...(screen.getByTestId('rezone-select') as HTMLSelectElement).options].map(o => o.textContent);
    expect(opts).toEqual(['By right (R6)', 'RM20 · up to 847 homes', 'MUL · up to 1,229 homes']);
  });
  it('a chosen district shows what it allows and the gain over by right, labelled a scenario', () => {
    render(<Host />);
    fireEvent.change(screen.getByTestId('rezone-select'), { target: { value: 'RM20' } });
    const t = screen.getByTestId('rezone-target').textContent!;
    expect(t).toContain('Rezoned to RM20');
    expect(t).toContain('847 apartments (20 / acre, 30 ft, FAR 0.8)');
    expect(t).toContain('+233 homes over by right');
    expect(screen.getByTestId('rezone-panel').textContent).toContain('A rezoning is a scenario, not by right.');
  });
  it('a district with no density cap says floor area governs its apartments', () => {
    expect(rezoneSummary(OPTS.options[1]!)).toBe('1,229 townhomes · 491 lots · apartments by floor area (FAR 1), no density cap');
  });
});
