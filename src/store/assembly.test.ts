import { describe, it, expect, beforeEach } from 'vitest';
import { useAssembly, combinedArea, toTrayParcel } from './assembly';

// a ~100 m × 100 m square near Nashville: about 1 hectare (107,639 SF)
const sq = (x: number) => ({ type: 'Polygon', coordinates: [[[x, 36.16], [x + 0.001117, 36.16], [x + 0.001117, 36.1609], [x, 36.1609], [x, 36.16]]] });

describe('the assembly tray', () => {
  beforeEach(() => useAssembly.getState().cancel());

  it('starts with the parcel the user came from and de-duplicates ids', () => {
    const a = useAssembly.getState();
    a.start({ ogc_fid: 1, address: '1 A St', geometry: sq(-86.78) });
    expect(useAssembly.getState().active).toBe(true);
    expect(a.add({ ogc_fid: '1', address: 'again' })).toBe(false);
    expect(a.add({ ogc_fid: 2, address: '2 B St', geometry: sq(-86.779) })).toBe(true);
    a.start({ ogc_fid: 2 });
    expect(useAssembly.getState().parcels.map(p => p.id)).toEqual(['1', '2']);
  });

  it('removes one parcel; cancel empties and closes the tray', () => {
    const a = useAssembly.getState();
    a.start({ ogc_fid: 1 });
    a.add({ ogc_fid: 2 });
    a.remove('1');
    expect(useAssembly.getState().parcels.map(p => p.id)).toEqual(['2']);
    a.cancel();
    expect(useAssembly.getState()).toMatchObject({ active: false, parcels: [] });
  });

  it('rejects rows without an id', () => {
    expect(toTrayParcel({ address: 'no id' })).toBeNull();
    expect(toTrayParcel({ ogc_fid: 'unknown' })).toBeNull();
  });

  it('sums the mapped area, and says when it fell back to the record', () => {
    const mapped = combinedArea([toTrayParcel({ ogc_fid: 1, geometry: sq(-86.78) })!, toTrayParcel({ ogc_fid: 2, geometry: sq(-86.779) })!]);
    expect(mapped.source).toBe('mapped');
    expect(mapped.sqft).toBeGreaterThan(200000);
    expect(mapped.sqft).toBeLessThan(230000);
    const mixed = combinedArea([toTrayParcel({ ogc_fid: 1, geometry: sq(-86.78) })!, toTrayParcel({ ogc_fid: 3, deeded_acres: 1 })!]);
    expect(mixed.source).toBe('mixed');
    expect(combinedArea([toTrayParcel({ ogc_fid: 4 })!]).source).toBeNull();
  });
});

describe('cancel and finish', () => {
  beforeEach(() => useAssembly.getState().finish());
  it('Cancel returns to the parcel the tray started from; finish does not', async () => {
    const { rememberCamera } = await import('../map/cameraMemory');
    rememberCamera({ center: [-86.78, 36.16], zoom: 16, bearing: 0, pitch: 0 });
    const a = useAssembly.getState();
    a.start({ ogc_fid: 7, address: '7 G St' });
    rememberCamera({ center: [-86.7, 36.1], zoom: 12, bearing: 0, pitch: 0 });
    a.add({ ogc_fid: 8 });
    a.cancel();
    const r = useAssembly.getState().restore!;
    expect(r.origin).toMatchObject({ ogc_fid: 7 });
    expect(r.camera?.zoom).toBe(16);
    a.start({ ogc_fid: 9 });
    a.finish();
    expect(useAssembly.getState().restore).toBeNull();
  });
  it('bounds cover every outline', async () => {
    const { combinedBounds } = await import('./assembly');
    expect(combinedBounds([{ coordinates: [[[0, 0], [1, 2]]] }, { coordinates: [[[[-1, 1], [3, -2]]]] }, null])).toEqual([[-1, -2], [3, 2]]);
    expect(combinedBounds([null])).toBeNull();
  });
});
