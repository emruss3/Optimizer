/** The engine's grading reaches the sheet, the 3D and the proforma (owner, 12-07: the cut/fill and retaining-wall model
 *  "should also add costs to the proforma"). */
import { describe, expect, it } from 'vitest';
import fixture from './__fixtures__/brightwood-594571.json';
import { sfV1ToElements, type SfV1Response } from './sfV1Plan';
import { financialsPlan } from './planFinancials';
import { buildMassingData } from '../ui/massingData';

const lot = (fixture as unknown as { lots_wkt: string }).lots_wkt;
const firstVertex = /\(\(\(([-\d.]+) ([-\d.]+)/.exec(lot)!;
const [x0, y0] = [Number(firstVertex[1]), Number(firstVertex[2])];
const graded = {
  ...(fixture as unknown as SfV1Response),
  grading: {
    status: 'graded', cut_cy: 1840, fill_cy: 920,
    pads: [{ id: 1, elev_ft: 512.4 }],
    walls: [{ wkt: `LINESTRING(${x0 + 20} ${y0 + 10},${x0 + 60} ${y0 + 10})`, height_ft: 4.5 }],
  },
} as SfV1Response;

describe('the engine grading on the sheet', () => {
  it('carries the pad elevation, the retaining wall and the earth moved', () => {
    const { elements, summary } = sfV1ToElements(graded);
    expect(elements.find(e => e.id === 'sfv1-pad-1')?.properties.padElevationFt).toBe(512.4);
    const wall = elements.find(e => e.properties.kind === 'retaining-wall')!;
    expect(wall.name).toBe('Retaining wall');
    expect(wall.properties.wallHeightFt).toBe(4.5);
    expect(summary.earthworkCy).toBe(1840);
    const data = buildMassingData(elements);
    expect(data.padElevationFt).toEqual({ 'sfv1-pad-1': 512.4 });
    expect(data.retainingWalls?.[0]?.heightM).toBeCloseTo(4.5 * 0.3048, 4);
    // the wall is drawn as a wall by the grading, not as a flat band
    expect(data.polygons.some(p => p.id === wall.id)).toBe(false);
  });

  it('sends the earth moved to the proforma, and nothing when the plan was not graded', () => {
    expect(financialsPlan({ kind: 'sf', units: 24, earthworkCy: 1840, retainingWallSf: 300 })?.metrics).toMatchObject({ earthwork_cy: 1840, retaining_wall_sf: 300 });
    expect(sfV1ToElements({ ...(fixture as unknown as SfV1Response), grading: null }).summary.earthworkCy).toBeNull();
  });
});
