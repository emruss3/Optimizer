import { describe, it, expect } from 'vitest';
import { drawerAwarePadding, pushCamera, popCamera, hasPreviousCamera } from './cameraMemory';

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
