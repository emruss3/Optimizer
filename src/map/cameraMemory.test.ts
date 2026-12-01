import { describe, it, expect } from 'vitest';
import { drawerAwarePadding, pushCamera, popCamera, hasPreviousCamera } from './cameraMemory';
import { geometryBounds, framingZoom, PARCEL_MIN_ZOOM as PMZ } from './cameraMemory';

describe('camera memory', () => {
  it('pads the right edge by the drawer only when it is open and beside the map', () => {
    expect(drawerAwarePadding(1440, true).right).toBe(484);
    expect(drawerAwarePadding(1440, false).right).toBe(100);
    // a phone's drawer is a full-screen sheet: no side padding for it
    expect(drawerAwarePadding(390, true).right).toBe(40);
    // never more than the map can give
    expect(drawerAwarePadding(700, true).right).toBeLessThan(400);
  });
  it('returns to the views before each programmatic move, newest first', () => {
    const a = { center: [0, 0] as [number, number], zoom: 10, bearing: 0, pitch: 0 };
    const b = { ...a, zoom: 15 };
    pushCamera(a); pushCamera(b);
    expect(popCamera()).toEqual(b);
    expect(popCamera()).toEqual(a);
    expect(hasPreviousCamera()).toBe(false);
  });
});

describe('framing a searched parcel (audit db04c14)', () => {
  it('reads the bounds of a polygon and a multipolygon, and nothing from an empty geometry', () => {
    expect(geometryBounds({ type: 'Polygon', coordinates: [[[-86.8, 36.1], [-86.7, 36.1], [-86.7, 36.2], [-86.8, 36.1]]] })).toEqual([[-86.8, 36.1], [-86.7, 36.2]]);
    expect(geometryBounds({ type: 'MultiPolygon', coordinates: [[[[-87, 36], [-86.9, 36], [-86.9, 36.05], [-87, 36]]], [[[-86.5, 36.3], [-86.4, 36.3], [-86.4, 36.4], [-86.5, 36.3]]]] })).toEqual([[-87, 36], [-86.4, 36.4]]);
    expect(geometryBounds({ type: 'Polygon', coordinates: [] })).toBeNull();
    expect(geometryBounds(null)).toBeNull();
  });
  it('never frames below the zoom at which parcels draw, so the map does not ask to zoom in after a search', () => {
    expect(framingZoom(12.4)).toBe(PMZ);
    expect(framingZoom(16.2)).toBe(16.2);
    expect(framingZoom(NaN)).toBe(PMZ);
  });
});
