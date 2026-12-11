import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import ReworkToFitNotice from './ReworkToFitNotice';
import { reworkToFitWarning } from '../api/reworkToFit';

describe('ReworkToFitNotice (the line above the sheet, MF-3 and MAX-6)', () => {
  it('shows the plan\'s rework warning, headline first', () => {
    const w = reworkToFitWarning({ rework_to_fit: { skipped: 'no time left in this call for a redraw' } }, 101)!;
    render(<ReworkToFitNotice violations={[
      { code: 'server-unreachable', message: 'The massing service did not respond. The current plan is unchanged.' },
      { code: w.code, message: w.message },
    ]} />);
    const line = screen.getByTestId('rework-to-fit-warning');
    expect(line.getAttribute('role')).toBe('status');
    expect(line.querySelector('strong')?.textContent).toBe('Rework to fit did not run.');
    expect(line.textContent).toBe('Rework to fit did not run. The engine reported "no time left in this call for a redraw", so the buildings were not redrawn to hold all 101 homes and their floors may hold fewer. The count stays at 101 homes.');
  });

  it('shows nothing on a plan with no rework warning', () => {
    render(<ReworkToFitNotice violations={[{ code: 'far_exceeded', message: 'Floor area exceeds the FAR cap.' }]} />);
    expect(screen.queryByTestId('rework-to-fit-warning')).toBeNull();
  });
});
