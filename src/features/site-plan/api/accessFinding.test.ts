import { describe, it, expect } from 'vitest';
import { accessConflictLine, accessFinding, ACCESS_READING_CONFLICT, NO_STREET_ACCESS } from './accessFinding';
import type { ParcelFrontage } from './parcelFrontage';

const frontage = (over: Partial<ParcelFrontage> = {}): ParcelFrontage => ({
  parcel_ogc_fid: 488278,
  landlocked: false,
  n_segments: 1,
  total_frontage_ft: 401.3,
  primary: {
    length_ft: 401.3,
    bearing_deg: 151.9,
    midpoint_2274: [1731153.12, 669193.73],
    geom_2274: { type: 'LineString', coordinates: [[1731058.6, 669370.7], [1731247.6, 669016.7]] },
  },
  ...over,
});

describe('accessFinding', () => {
  it('reports frontage the parcel map finds, and says it is not a survey', () => {
    const f = accessFinding({ frontage: frontage(), engineAccess: null, flags: [], drives: null });
    expect(f?.state).toBe('verified');
    expect(f?.why).toMatch(/401 ft/);
    expect(f?.why).toMatch(/not a survey/);
    expect(f?.clears).toEqual([]);
    // the engine's line, moved into the plan frame: Nashville is west of Greenwich and north of the equator
    expect(f?.frontageLine).toHaveLength(2);
    expect(f?.frontageLine?.[0]?.[0]).toBeLessThan(-9_600_000);
    expect(f?.frontageLine?.[0]?.[1]).toBeGreaterThan(4_300_000);
    expect(f?.frontageLabel).toBe('Street frontage · 401 ft');
  });

  it('turns a placeholder road edge into a next step with the frontage to look at', () => {
    const f = accessFinding({ frontage: frontage(), engineAccess: null, flags: ['frontage_geometry_is_placeholder_until_road_edge_upgrade'], drives: null });
    expect(f?.state).toBe('needs_verification');
    expect(f?.headline).toBe('Street access needs verification');
    expect(f?.clears.join(' ')).toMatch(/survey or recorded plat/);
    expect(f?.clears.join(' ')).toMatch(/curb cut/);
    expect(f?.frontageLine).not.toBeNull();
  });

  it('asks for an easement when no street is on record, and highlights nothing', () => {
    const f = accessFinding({ frontage: frontage({ landlocked: true, total_frontage_ft: 0, primary: null }), engineAccess: null, flags: [], drives: null });
    expect(f?.headline).toBe('No street access on record');
    expect(f?.clears[0]).toMatch(/access easement/);
    expect(f?.frontageLine).toBeNull();
  });

  it('believes the engine over the frontage layer', () => {
    const f = accessFinding({ frontage: frontage(), engineAccess: { type: 'none', message: 'the only open edge is a railroad' }, flags: [], drives: null });
    expect(f?.headline).toBe('No street access on record');
    expect(f?.why).toBe('the only open edge is a railroad');
  });

  // live finding 12-10 (NEW-2): the engine's "none" beside mapped frontage that a street on the plan meets
  it('engine none, 400 ft of mapped frontage and a plan street on that line: a conflict of readings, not "No street access on record"', () => {
    const f = accessFinding({ frontage: frontage({ total_frontage_ft: 400 }), engineAccess: { type: 'none', message: 'no boundary on a mapped street.' }, flags: [], drives: null, streetOnFrontage: true });
    expect(f?.state).toBe('conflict');
    expect(f?.headline).toBe(ACCESS_READING_CONFLICT);
    expect(f?.headline).not.toBe(NO_STREET_ACCESS);
    expect(f?.why).toBe('The engine\'s reading: no boundary on a mapped street. The parcel map shows 400 ft of street frontage, and a street the plan draws meets the parcel line on it. The frontage is from the parcel map, not a survey, so neither reading is settled.');
    // the frontage stays on show, and a survey settles it
    expect(f?.frontageLabel).toBe('Street frontage · 400 ft');
    expect(f?.frontageLine).toHaveLength(2);
    expect(f?.clears[0]).toMatch(/survey or recorded plat/);
    expect(accessConflictLine(400)).toBe('The engine reads no street access, but the parcel map shows 400 ft of street frontage and the plan draws a street to it. The access reading needs checking.');
  });

  it('mapped frontage alone is no conflict: the engine is still believed where no plan street meets that edge (262 Martingale Dr, 2400 W Heiman St)', () => {
    const none = { type: 'none', message: 'the only open edge is a railroad' };
    for (const streetOnFrontage of [false, undefined]) {
      const f = accessFinding({ frontage: frontage(), engineAccess: none, flags: [], drives: null, ...(streetOnFrontage === false ? { streetOnFrontage } : {}) });
      expect(f?.state).toBe('needs_verification');
      expect(f?.headline).toBe(NO_STREET_ACCESS);
    }
    // nor where the parcel map itself shows no frontage, whatever the plan draws
    const landlocked = accessFinding({ frontage: frontage({ landlocked: true, total_frontage_ft: 0, primary: null }), engineAccess: none, flags: [], drives: null, streetOnFrontage: true });
    expect(landlocked?.headline).toBe(NO_STREET_ACCESS);
    // and a reading other than none is not touched
    const onStreet = accessFinding({ frontage: frontage(), engineAccess: { type: 'public_street', message: null }, flags: [], drives: null, streetOnFrontage: true });
    expect(onStreet?.state).toBe('verified');
  });

  it('says when the drawn drive stops short of the street', () => {
    const f = accessFinding({ frontage: frontage(), engineAccess: null, flags: [], drives: { curb: false, bays: 4, served: 4, drives: 2, stallsServed: null, stallsStriped: null } });
    expect(f?.headline).toBe('The drive does not reach the street');
    expect(f?.clears[0]).toMatch(/marked in red on the plan/);
  });

  it('says when striped bays have no traversable trip to the curb', () => {
    const f = accessFinding({ frontage: frontage(), engineAccess: null, flags: [], drives: { curb: true, bays: 4, served: 1, drives: 2, stallsServed: 12, stallsStriped: 40 } });
    expect(f?.headline).toBe('Parking is drawn without a route to the street');
    expect(f?.why).toMatch(/3 of 4/);
    expect(f?.why).toMatch(/12 of 40 striped stalls are on reachable bays/);
    expect(f?.clears[0]).toMatch(/joins the parking network/);
  });

  it('has nothing to say before any access data arrives', () => {
    expect(accessFinding({ frontage: null, engineAccess: null, flags: [], drives: null })).toBeNull();
  });
});

describe('reconcileBasisAccess (audit 9379472 F2: 2611 W Heiman)', () => {
  it('corrects a connected claim when the drawn drives reach no bay', async () => {
    const { reconcileBasisAccess } = await import('./accessFinding');
    const out = reconcileBasisAccess('28 apartments · access connected · 47 stalls', { evaluated: true, bays: 4, served: 0 });
    expect(out).toBe('28 apartments · access connected (engine summary — the drawn drives reach none of the 4 parking bays from the street) · 47 stalls');
  });
  it('leaves the line alone when some bay is reached or nothing was checked', async () => {
    const { reconcileBasisAccess } = await import('./accessFinding');
    expect(reconcileBasisAccess('access connected', { evaluated: true, bays: 4, served: 1 })).toContain('only 1 of 4 parking bays');
    expect(reconcileBasisAccess('access connected', { evaluated: false, bays: 4, served: 0 })).toBe('access connected');
  });
});
