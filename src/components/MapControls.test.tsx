import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import MapControls from './MapControls';
import { useUIStore } from '../store/ui';

describe('MapControls area filter', () => {
  beforeEach(() => useUIStore.getState().clearAllFilters());

  it('offers Any area, 5,000+ SF and 20,000+ SF under Area', () => {
    render(<MapControls />);
    expect(screen.getByTestId('area-preset-any').textContent).toBe('Any area');
    expect(screen.getByTestId('area-preset-any').getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByTestId('area-preset-20k'));
    expect(useUIStore.getState().areaRange).toEqual({ minSf: 20000, maxSf: null });
    expect(screen.getByTestId('area-preset-20k').getAttribute('aria-pressed')).toBe('true');
  });

  it('applies a custom range in acres as square feet', () => {
    render(<MapControls />);
    fireEvent.change(screen.getByTestId('area-unit'), { target: { value: 'ac' } });
    fireEvent.change(screen.getByTestId('area-min'), { target: { value: '0.5' } });
    fireEvent.change(screen.getByTestId('area-max'), { target: { value: '2' } });
    fireEvent.submit(screen.getByTestId('area-custom'));
    expect(useUIStore.getState().areaRange).toEqual({ minSf: 21780, maxSf: 87120 });
    expect(screen.getByTestId('area-custom-active')).toBeTruthy();
  });

  it('shows Only on every legend class without hover, and Reset legend restores the legend only', () => {
    useUIStore.getState().setColorMode('zoning');
    useUIStore.getState().setAreaRange({ minSf: 5000, maxSf: null });
    render(<MapControls />);
    const only = screen.getByTestId('legend-only-rm');
    expect(only.className).not.toContain('opacity-0');
    fireEvent.click(only);
    expect(useUIStore.getState().legendHidden.zoning).not.toContain('rm');
    fireEvent.click(screen.getByTestId('legend-show-all'));
    expect(useUIStore.getState().legendHidden.zoning).toEqual([]);
    expect(useUIStore.getState().areaRange.minSf).toBe(5000);
  });

  it('says on the folded toggle how many restrictions are on', () => {
    useUIStore.getState().setAreaRange({ minSf: 5000, maxSf: null });
    useUIStore.getState().setZoningFilters({ activeZones: ['RM20'] });
    render(<MapControls />);
    fireEvent.click(screen.getByTestId('map-tools-toggle'));
    expect(screen.getByTestId('map-tools-active-count').textContent).toBe('2 filters on');
    expect(screen.getByTestId('map-tools-toggle').getAttribute('aria-expanded')).toBe('false');
  });
});
