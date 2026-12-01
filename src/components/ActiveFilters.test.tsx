import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import ActiveFilters from './ActiveFilters';
import { useUIStore } from '../store/ui';

describe('ActiveFilters', () => {
  beforeEach(() => useUIStore.getState().clearAllFilters());

  it('shows nothing on an unfiltered map', () => {
    render(<ActiveFilters />);
    expect(screen.queryByTestId('active-filters')).toBeNull();
  });

  it('names each applied district, removes one, and clears all, telling the map each time', () => {
    useUIStore.getState().setZoningFilters({ activeZones: ['RM20', 'RS5'] });
    const reloads: unknown[] = [];
    const on = (e: Event) => reloads.push((e as CustomEvent).detail.zoningFilters);
    document.addEventListener('forceMapReload', on);
    render(<ActiveFilters />);
    expect(screen.getByText('2 zoning districts')).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Remove RS5 from the filter'));
    expect(useUIStore.getState().zoningFilters.activeZones).toEqual(['RM20']);
    fireEvent.click(screen.getByTestId('filters-clear-all'));
    expect(useUIStore.getState().zoningFilters.activeZones).toEqual([]);
    expect(reloads).toEqual([['RM20'], []]);
    expect(screen.queryByTestId('active-filters')).toBeNull();
    document.removeEventListener('forceMapReload', on);
  });

  it('summarizes area, zoning and legend together, removes each, and clears all three at once', () => {
    const st = useUIStore.getState();
    st.setColorMode('zoning');
    st.setAreaRange({ minSf: 20000, maxSf: null });
    st.setZoningFilters({ activeZones: ['MUL'] });
    st.toggleLegendClass('zoning', 'rs');
    render(<ActiveFilters />);
    expect(screen.getByTestId('active-filter-area').textContent).toContain('Area 20,000 SF or more');
    expect(screen.getByTestId('active-filter-legend')).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Reset the legend'));
    expect(useUIStore.getState().legendHidden.zoning).toEqual([]);
    fireEvent.click(screen.getByTestId('filters-clear-all'));
    const after = useUIStore.getState();
    expect(after.areaRange).toEqual({ minSf: null, maxSf: null });
    expect(after.zoningFilters.activeZones).toEqual([]);
    expect(screen.queryByTestId('active-filters')).toBeNull();
  });
});
