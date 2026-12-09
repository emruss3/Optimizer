import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';

const calls = vi.hoisted(() => ({ styles: [] as string[], markers: [] as Array<{ html: string; cls: string; at: [number, number] }>, fit: 0, controls: 0, removes: 0, fail: false, webgl: true }));

vi.mock('../../../lib/mapbox', () => ({ MAPBOX_TOKEN: 'test-token', MAP_STYLE: 'mapbox://styles/mapbox/light-v11' }));
vi.mock('../render3d/quality', () => ({ webGL2Available: () => calls.webgl }));
vi.mock('mapbox-gl/dist/mapbox-gl.css', () => ({}));
vi.mock('mapbox-gl', () => {
  class Map {
    constructor(o: { style: string }) { if (calls.fail) throw new Error('Failed to initialize WebGL'); calls.styles.push(o.style); }
    addControl() { calls.controls++; return this; }
    fitBounds() { calls.fit++; }
    setStyle(s: string) { calls.styles.push(s); }
    remove() { calls.removes++; }
  }
  class Marker {
    el: HTMLElement;
    constructor(o: { element: HTMLElement }) { this.el = o.element; }
    setLngLat(at: [number, number]) { calls.markers.push({ html: this.el.innerHTML, cls: this.el.className, at }); return this; }
    setPopup() { return this; }
    addTo() { return this; }
    remove() {}
  }
  class LngLatBounds { extend() { return this; } }
  class Popup { setText() { return this; } }
  class NavigationControl {}
  class ScaleControl {}
  const api = { Map, Marker, LngLatBounds, Popup, NavigationControl, ScaleControl, accessToken: '' };
  return { default: api, ...api };
});

import { CompsMap } from './CompsMap';

describe('the market comps map (owner, 12-01: zoom and satellite)', () => {
  beforeEach(() => { calls.styles = []; calls.markers = []; calls.fit = 0; calls.controls = 0; calls.removes = 0; calls.fail = false; calls.webgl = true; });

  it('pins the subject and every comp, numbered as the table, blue when it counts', () => {
    render(<CompsMap subject={{ lat: 36.15, lon: -86.78, label: 'Subject parcel' }} radiusMi={3}
      comps={[{ id: 1, n: 1, lat: 36.16, lon: -86.77, label: 'Alpha', inSet: true }, { id: 2, n: 2, lat: 36.2, lon: -86.7, label: 'Beta', inSet: false }]} />);
    expect(calls.markers.map(m => m.html)).toEqual(['1', '2', 'S']);
    expect(calls.markers[0]!.cls).toContain('bg-blue-600');
    expect(calls.markers[1]!.cls).toContain('bg-gray-400');
    expect(calls.markers[2]!.at).toEqual([-86.78, 36.15]);
    expect(calls.fit).toBe(1);
    expect(calls.controls).toBe(2); // zoom buttons and a scale
  });

  it('keeps Financials mounted when the browser cannot initialize WebGL', () => {
    calls.fail = true;
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      render(<><CompsMap subject={{ lat: 36.15, lon: -86.78, label: 'Subject parcel' }} radiusMi={3} comps={[]} />
        <div>Comparable properties table</div></>);
      expect(screen.getByTestId('fin5-comps-map-unavailable').textContent).toContain('Map unavailable');
      expect(screen.getByText('Comparable properties table')).toBeTruthy();
    } finally { warning.mockRestore(); }
  });

  it('uses the table fallback without constructing Mapbox when the device has no WebGL', () => {
    calls.webgl = false;
    render(<CompsMap subject={{ lat: 36.15, lon: -86.78, label: 'Subject parcel' }} radiusMi={3} comps={[]} />);
    expect(screen.getByTestId('fin5-comps-map-unavailable')).toBeTruthy();
    expect(calls.styles).toEqual([]);
  });

  it('cleans up the failed map once and leaves the comp table mounted after context loss', () => {
    render(<><CompsMap subject={{ lat: 36.15, lon: -86.78, label: 'Subject parcel' }} radiusMi={3} comps={[]} />
      <div>Comparable properties table</div></>);
    const container = screen.getByRole('region');
    const canvas = document.createElement('canvas');
    container.appendChild(canvas);
    fireEvent(canvas, new Event('webglcontextlost', { cancelable: true }));
    expect(screen.getByTestId('fin5-comps-map-unavailable')).toBeTruthy();
    expect(screen.getByText('Comparable properties table')).toBeTruthy();
    expect(calls.removes).toBe(1);
  });

  it('switches between the street map and satellite', () => {
    render(<CompsMap subject={{ lat: 36.15, lon: -86.78, label: 'Subject parcel' }} radiusMi={3} comps={[]} />);
    fireEvent.click(screen.getByTestId('fin5-comps-map-satellite'));
    expect(calls.styles[calls.styles.length - 1]).toBe('mapbox://styles/mapbox/satellite-streets-v12');
    expect(screen.getByTestId('fin5-comps-map-satellite').getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByTestId('fin5-comps-map-map'));
    expect(calls.styles[calls.styles.length - 1]).toBe('mapbox://styles/mapbox/light-v11');
  });
});
