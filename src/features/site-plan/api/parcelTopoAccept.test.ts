import { describe, expect, it } from 'vitest';
import { acceptTopo, type ParcelTopo } from './parcelTopo';

const grid = { cols: 2, rows: 2, origin_x: 0, origin_y: 0, spacing_ft: 20 };
describe('which surveys the app keeps', () => {
  it('keeps a survey that arrives without contour lines, with none (0 Delk Ave)', () => {
    const t = acceptTopo({ grid, samples: [[0, 0, 408], [1, 0, 409]] } as unknown as ParcelTopo);
    expect(t).not.toBeNull();
    expect(t!.contours).toEqual([]);
  });
  it('refuses an error, a missing grid, or no samples', () => {
    expect(acceptTopo({ error: 'usgs down' } as unknown as ParcelTopo)).toBeNull();
    expect(acceptTopo({ samples: [[0, 0, 1]], contours: [] } as unknown as ParcelTopo)).toBeNull();
    expect(acceptTopo({ grid, samples: [], contours: [] } as unknown as ParcelTopo)).toBeNull();
    expect(acceptTopo(null)).toBeNull();
  });
});
