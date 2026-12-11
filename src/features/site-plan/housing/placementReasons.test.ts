import { describe, expect, it } from 'vitest';
import type { Element } from '../../../engine/types';
import fixture from '../api/__fixtures__/heiman-550510.json';
import { sfV1ToElements, type SfV1Response } from '../api/sfV1Plan';
import { feature4326To3857 } from '../../../utils/reproject';
import { createGroundFrame } from '../scene/frame';
import { SELECTABLE_HOME_DESIGNS } from './originalDesigns';
import { catalogFitRows, refusalRank, shortReason } from './catalogFit';
import { clearRun, placeHome, residentialHomes } from './placement';
import { designBounds, roofHeight } from './drawings';
import { parentLotOf } from './eligibility';

// One front-load lot on a street, in ground feet: `wide` x `deep`, 20 ft front and rear setbacks, 5 ft at each side.
const frame = createGroundFrame(-9679825, 4334090);
const polygon = (x1: number, y1: number, x2: number, y2: number): Element['geometry'] =>
  ({ type: 'Polygon', coordinates: [[[x1, y1], [x2, y1], [x2, y2], [x1, y2], [x1, y1]].map(p => frame.fromFeet(p))] });
const element = (id: string, name: string, type: Element['type'], geometry: Element['geometry'], properties: Element['properties'] = {}): Element =>
  ({ id, name, type, geometry, properties }) as Element;
function lotPlan(wide = 55, deep = 110, extra: Element[] = []): Element[] {
  return [
    element('lot-1', 'Lot 1', 'other', polygon(0, 0, wide, deep), { homeSetbacksFt: { front: 20, side: 5, rear: 20 } }),
    element('pad-1', 'House 1', 'building', polygon(wide / 2 - 15, 30, wide / 2 + 15, 70), { house: true, lotId: 'lot-1' }),
    element('street', 'Street', 'road', polygon(-40, -30, wide + 40, 0)),
    ...extra,
  ];
}
const home = (name: string) => SELECTABLE_HOME_DESIGNS.find(d => d.name === name)!;
const fit = (name: string, plan = lotPlan()) => placeHome(home(name), plan.find(e => e.id === 'pad-1')!, plan);

describe('a home that does not fit says why, with numbers (owner, 12-10: "it feels very clunky")', () => {
  it('a 55 x 110 ft lot leaves 45.0 x 70.0 ft: a home that fits is placed', () => {
    expect(fit('Station Creek Family Home').placement).toBeTruthy();
  });

  it('too wide: what the home takes against what the side setbacks leave', () => {
    const gladeview = fit('Gladeview Colonial');
    expect(gladeview.placement).toBeUndefined();
    expect(gladeview.reason).toBe('50.9 ft wide, 45.0 ft available.');
    expect(gladeview.check).toMatchObject({ kind: 'width' });
    expect(gladeview.check!.needFt).toBeCloseTo(50.86, 2);
    expect(gladeview.check!.haveFt).toBeCloseTo(45, 1);
    // by two inches
    expect(fit('Dogwood Craftsman').reason).toBe('45.2 ft wide, 45.0 ft available.');
  });

  it('too deep: front to back against what the front and rear setbacks leave', () => {
    const paddock = fit('Paddock Courtyard Villa');
    expect(paddock.reason).toBe('80.7 ft deep, 70.0 ft available.');
    expect(paddock.check).toMatchObject({ kind: 'depth' });
  });

  it('both ways: the check it misses by most leads', () => {
    // 95.6 ft too wide, 1.7 ft too deep
    expect(fit('Harpeth Manor').reason).toBe('140.6 ft wide, 45.0 ft available; 71.7 ft deep, 70.0 ft available.');
    // on a 135 x 80 ft lot it is 31.7 ft too deep and 15.6 ft too wide: depth leads
    const shallow = fit('Harpeth Manor', lotPlan(135, 80));
    expect(shallow.reason).toBe('71.7 ft deep, 40.0 ft available; 140.6 ft wide, 125.0 ft available.');
    expect(shallow.check).toMatchObject({ kind: 'depth' });
  });

  it('prints hundredths where a tenth of a foot would print the two numbers alike', () => {
    // Dogwood Craftsman is 45.17 ft wide; a 55.16 ft lot leaves 45.16 ft, and both round to 45.2
    expect(fit('Dogwood Craftsman', lotPlan(55.16)).reason).toBe('45.17 ft wide, 45.16 ft available.');
    // a 55.13 ft lot leaves 45.13 ft: a tenth tells them apart
    expect(fit('Dogwood Craftsman', lotPlan(55.13)).reason).toBe('45.2 ft wide, 45.1 ft available.');
  });

  it('room on the lot, something in the way: it names what the home would overlap', () => {
    const neighbour = element('shed', 'Existing house', 'building', polygon(8, 22, 47, 88), { house: true });
    const blocked = fit('Station Creek Family Home', lotPlan(55, 110, [neighbour]));
    expect(blocked.placement).toBeUndefined();
    expect(blocked.reason).toBe('It would overlap the home next door wherever it sits on the lot.');
    expect(blocked.check).toEqual({ kind: 'overlap' });
  });

  it('a rear garage with no alley, and a roof over the limit, say so with their own numbers', () => {
    const rear = fit('West Heiman A');
    expect(rear.reason).toBe('The rear garage needs a separately mapped alley.');
    expect(rear.check).toEqual({ kind: 'alley' });
    const plan = lotPlan();
    const tall = placeHome(home('Station Creek Family Home'), plan.find(e => e.id === 'pad-1')!, plan, undefined, 20);
    const ridge = roofHeight(home('Station Creek Family Home'));
    expect(tall.reason).toBe(`The roof height is ${ridge.toFixed(1)} ft; the recorded limit is 20 ft.`);
    expect(tall.check).toMatchObject({ kind: 'height', needFt: ridge, haveFt: 20 });
  });

  it('finds a position that lies between the 4 ft steps, against the setback lines', () => {
    // Station Creek's outline is 35.1 x 54.0 ft. The lot leaves it 1 ft to spare each way, and the engine's pad sits 2 ft
    // off the middle both ways, so every 4 ft step about the pad puts the home 2 ft or more off: only a position within
    // 6 in of the middle of the setback lines holds it.
    const [, , bw, bd] = designBounds(home('Station Creek Family Home'));
    const wide = bw + 1 + 10, deep = bd + 1 + 40;
    const plan: Element[] = [
      element('lot-1', 'Lot 1', 'other', polygon(0, 0, wide, deep), { homeSetbacksFt: { front: 20, side: 5, rear: 20 } }),
      element('pad-1', 'House 1', 'building', polygon(wide / 2 - 13, deep / 2 - 18, wide / 2 + 17, deep / 2 + 22), { house: true, lotId: 'lot-1' }),
      element('street', 'Street', 'road', polygon(-40, -30, wide + 40, 0)),
    ];
    const placed = placeHome(home('Station Creek Family Home'), plan.find(e => e.id === 'pad-1')!, plan);
    expect(placed.reason).toBeUndefined();
    const house = placed.placement!.elements.find(e => e.id === 'pad-1')!;
    // its walls and porches inside the setbacks, and its own driveway out to the street
    const parts = placed.placement!.elements.filter(e => e.id === 'pad-1' || /^pad-1-home-(porch|wing)/.test(e.id));
    for (const p of parts.flatMap(e => (e.geometry.coordinates[0] as number[][]).map(q => frame.toFeet(q)))) {
      expect(p[0]).toBeGreaterThanOrEqual(5 - 0.01);
      expect(p[0]).toBeLessThanOrEqual(wide - 5 + 0.01);
      expect(p[1]).toBeGreaterThanOrEqual(20 - 0.01);
      expect(p[1]).toBeLessThanOrEqual(deep - 20 + 0.01);
    }
    expect(house.properties.housingPlacementStatus).toBe('placed');
    const drive = placed.placement!.elements.find(e => e.name === 'Driveway' && e.id.startsWith('pad-1-home-'))!;
    expect(Math.min(...(drive.geometry.coordinates[0] as number[][]).map(q => frame.toFeet(q)[1]))).toBeLessThan(0.05);
  });

  it('never the old sentence', () => {
    for (const d of SELECTABLE_HOME_DESIGNS) {
      const r = fit(d.name);
      if (r.placement) continue;
      expect(r.reason, d.name).not.toMatch(/No full-size placement|base scheme is available/);
      expect(r.check, d.name).toBeTruthy();
    }
  });
});

describe('the width a lot leaves a home of a given depth (clearRun)', () => {
  const across: [number, number] = [1, 0], back: [number, number] = [0, 1];
  const ring = (pts: Array<[number, number]>) => [[...pts, pts[0]!]];

  it('on a rectangle is its width, whatever the depth, and nothing once the home is deeper than the lot', () => {
    const lot = [ring([[0, 0], [45, 0], [45, 70], [0, 70]])];
    expect(clearRun(lot, across, back, 1)).toBeCloseTo(45, 6);
    expect(clearRun(lot, across, back, 54)).toBeCloseTo(45, 6);
    expect(clearRun(lot, back, across, 35)).toBeCloseTo(70, 6);
    expect(clearRun(lot, across, back, 70.5)).toBe(0);
  });

  it('on a pie lot is the width where the home would have to sit, not the width at the widest', () => {
    // 20 ft across at the street, 60 ft across at the rear, 80 ft deep
    const pie = [ring([[20, 0], [40, 0], [60, 80], [0, 80]])];
    expect(clearRun(pie, across, back, 1)).toBeGreaterThan(59);
    // a home 40 ft deep sits against the rear line: the lot is 40 ft across where its front wall would be
    expect(clearRun(pie, across, back, 40)).toBeCloseTo(40, 1);
    expect(clearRun(pie, across, back, 80)).toBeCloseTo(20, 1);
  });
  it('reads a notch in the side of a lot: a home whose depth must span it gets the narrow width', () => {
    // 60 x 100 ft, cut back to 30 ft across between 40 and 45 ft from the street
    const notched = [ring([[0, 0], [60, 0], [60, 40], [30, 40], [30, 45], [60, 45], [60, 100], [0, 100]])];
    // 50 ft deep clears the notch behind it; 60 ft deep cannot
    expect(clearRun(notched, across, back, 50)).toBeCloseTo(60, 6);
    expect(clearRun(notched, across, back, 60)).toBeCloseTo(30, 6);
    expect(clearRun(notched, across, back, 1)).toBeCloseTo(60, 6);
  });

  it('a long lot with a curved street line is measured in well under a second', () => {
    // One refusal took up to 19 s on 4830 Brittany Park (540-point lot outlines, 24 ways of facing the street): every
    // band re-cut every line it reads. 3,000 points and 1,500 ft deep took about 4 s for this one call; it takes 0.1 s.
    const pts: Array<[number, number]> = [[0, 0], [60, 0]];
    for (let i = 0; i <= 3000; i++) pts.push([60 + 6 * Math.sin(i / 40), (i / 3000) * 1500]);
    pts.push([0, 1500]);
    const started = performance.now();
    const width = clearRun([ring(pts)], across, back, 80);
    expect(performance.now() - started).toBeLessThan(1000);
    // the curve swings 6 ft either side of 60 ft: the widest 80 ft band holds between 54 and 66 ft
    expect(width).toBeGreaterThan(54);
    expect(width).toBeLessThan(66);
  });
});

describe('2400 W Heiman St: every refusal on the 43 lots (owner, 12-10: "All of the house information needs to work correctly")', () => {
  const boundary = feature4326To3857(fixture.parcelGeometry as GeoJSON.Polygon) as Element['geometry'];
  const base = sfV1ToElements(fixture.plan as unknown as SfV1Response).elements;
  const houses = residentialHomes(base);
  const rowsFor = (lot: string) => catalogFitRows(SELECTABLE_HOME_DESIGNS, houses.find(h => parentLotOf(h, base)?.name === lot)!, base, boundary, null,
    { governingRulesLoaded: false, maxStories: fixture.heightStories });

  it('names its check and carries its numbers; none is the one old sentence', () => {
    const kinds = new Map<string, number>();
    let refusals = 0;
    for (const h of houses) {
      const lot = parentLotOf(h, base)?.name;
      for (const r of catalogFitRows(SELECTABLE_HOME_DESIGNS, h, base, boundary, null, { governingRulesLoaded: false, maxStories: fixture.heightStories })) {
        if (r.status === 'fits') continue;
        refusals++;
        const where = `${lot} ${r.design.name}`;
        const check = r.result?.check;
        expect(check, where).toBeTruthy();
        expect(r.result?.reason, where).not.toMatch(/No full-size placement|base scheme is available/);
        kinds.set(check!.kind, (kinds.get(check!.kind) ?? 0) + 1);
        if (check!.kind === 'width' || check!.kind === 'depth') {
          // what the home takes is more than what the lot leaves, and both are in the sentence
          expect(check!.needFt!, where).toBeGreaterThan(check!.haveFt!);
          expect(r.result!.reason, where).toMatch(new RegExp(`${check!.needFt!.toFixed(1)}\\d? ft ${check!.kind === 'width' ? 'wide' : 'deep'}, \\d+\\.\\d+ ft available`));
          expect(r.failure, where).toMatchObject({ category: 'envelope', required: check!.needFt, actual: check!.haveFt });
        } else if (check!.kind !== 'alley') {
          expect(r.result!.reason, where).toMatch(/\d+(\.\d)? ft/);
        }
      }
    }
    // 43 lots x 18 homes, less the 64 that fit: 710 refusals, every one with its own check. The 4 ft grid alone fitted
    // 52; the fine pass along the setback lines places 12 more (Station Creek and Gladeview on Lot 1, and 10 others)
    expect(refusals).toBe(710);
    // main's Warwick revision 8 turns the home by its court's drive face, so its 31 refusals here are on depth, not width.
    // No home is left that fits by the numbers with no position found ("outline": 15 before the fine pass); 3 of those
    // fit the setbacks and are refused because a straight driveway to the street would leave the lot.
    expect(Object.fromEntries(kinds)).toEqual({ alley: 430, width: 134, depth: 126, driveway: 20 });
  }, 240_000);

  it('Lot 12: the homes are too deep for the 48.2 ft its setbacks leave', () => {
    const why = (name: string) => rowsFor('Lot 12').find(r => r.design.name === name)!.result!.reason;
    expect(why('Dogwood Craftsman')).toBe('49.6 ft deep, 48.2 ft available.');
    expect(why('Station Creek Family Home')).toBe('54.0 ft deep, 48.2 ft available.');
  }, 60_000);

  it('Lot 4: a home too wide where it would sit, and one whose driveway would leave the lot', () => {
    const rows = rowsFor('Lot 4');
    const why = (name: string) => rows.find(r => r.design.name === name)!.result!.reason;
    expect(why('Dogwood Craftsman')).toBe('45.2 ft wide, 42.9 ft available for a home 49.6 ft deep.');
    expect(why('Station Creek Family Home')).toBe('Its 19.7 ft wide driveway, 43.9 ft from the garage door to the street, would run outside the lot lines.');
    // the list of refusals leads with the nearest miss and ends with the homes that need an alley
    const ranked = [...rows].sort((a, b) => refusalRank(a) - refusalRank(b));
    expect(ranked[0]!.design.name).toBe('Dogwood Craftsman');
    expect(ranked[ranked.length - 1]!.result!.check).toEqual({ kind: 'alley' });
  }, 60_000);

  it('Lot 1: Station Creek and Gladeview fit between the 4 ft positions, and are placed (seen on live 12-11)', () => {
    // they read "Fits by the numbers ... but no position tried held it. Positions are tried 4 ft apart."
    const rows = rowsFor('Lot 1');
    for (const name of ['Station Creek Family Home', 'Gladeview Colonial']) {
      const row = rows.find(r => r.design.name === name)!;
      expect(row.status, name).toBe('fits');
      expect(row.result!.placement!.elements.some(e => e.name === 'Driveway' && e.id.includes('-home-')), name).toBe(true);
    }
    // Lot 8: Gladeview has 8 in to spare across the lot
    expect(rowsFor('Lot 8').find(r => r.design.name === 'Gladeview Colonial')!.status).toBe('fits');
  }, 60_000);

  it('a badge keeps a whole number: a decimal point does not end the clause', () => {
    expect(shortReason('50.9 ft wide, 45.0 ft available.')).toBe('50.9 ft wide, 45.0 ft available');
    expect(shortReason('76.7 ft deep, 70.0 ft available; 79.6 ft wide, 77.0 ft available.')).toBe('76.7 ft deep, 70.0 ft available');
  });
});
