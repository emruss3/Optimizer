import { describe, it, expect, vi } from 'vitest';
import React, { useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
vi.mock('../../../lib/supabase', () => ({ supabase: null }));
import { FinancialsV5, SUBTABS, type SubTab } from './FinancialsV5';
import type { SourcesState } from './sources';
import type { FinancialsResult } from '../api/planFinancials';
import { VANTAGE_FIN, VANTAGE_SOURCES } from './__fixtures__/vantage';

const Host: React.FC<{ fin: FinancialsResult | null; sources: SourcesState }> = ({ fin, sources }) => {
  const [tab, setTab] = useState<SubTab>('Summary');
  return <FinancialsV5 fin={fin} ogcFid={659493} address="45 VANTAGE WAY" drawnUnits={272} gsf={300000} stories={4} stalls={400} sources={sources} tab={tab} onTab={setTab} />;
};

describe('Financials keeps its place while the design is priced (audit db04c14)', () => {
  it('shows all nine views from the start, keeps the chosen one, says which step runs, and fills it in place', () => {
    const { rerender } = render(<Host fin={null} sources={{ status: 'idle' }} />);
    expect(screen.getAllByRole('tab').map(t => t.textContent)).toEqual([...SUBTABS]);
    expect(screen.getByTestId('fin5-step-0').getAttribute('data-state')).toBe('running');
    fireEvent.click(screen.getByTestId('fin5-tab-development-budget'));
    expect(screen.getByTestId('fin5-pricing').textContent).toContain('Development Budget appears here, in place, when pricing finishes.');
    // the engine answers; the database inputs load next
    rerender(<Host fin={VANTAGE_FIN} sources={{ status: 'loading' }} />);
    expect(screen.getByTestId('fin5-step-0').getAttribute('data-state')).toBe('done');
    expect(screen.getByTestId('fin5-step-1').getAttribute('data-state')).toBe('running');
    expect(screen.getByTestId('fin5-tab-development-budget').getAttribute('aria-selected')).toBe('true');
    // everything is in: the budget appears on the tab the user chose
    rerender(<Host fin={VANTAGE_FIN} sources={{ status: 'done', data: VANTAGE_SOURCES }} />);
    expect(screen.getByTestId('fin5-tab-development-budget').getAttribute('aria-selected')).toBe('true');
    expect(screen.getByTestId('fin5-uses')).toBeTruthy();
    expect(screen.getAllByRole('tab')).toHaveLength(9);
  });
});
