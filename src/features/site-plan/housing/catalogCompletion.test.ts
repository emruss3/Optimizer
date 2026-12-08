import { describe, expect, it } from 'vitest';
import type { Element } from '../../../engine/types';
import { fetchPlanFinancials, financialsPlan } from '../api/planFinancials';
import { sfV1ToElements, type SfV1Response } from '../api/sfV1Plan';
import fixture from '../api/__fixtures__/delk-675423.json';
import { createGroundFrame, pointInPolygon } from '../scene/frame';
import { buildDrawingScene } from '../scene/buildScene';
import { buildMassingData } from '../ui/massingData';
import { assignmentsFromElements, carryAssignments, commitConcept } from './carry';
import { MIDDLE_TENNESSEE_IDS } from './middleTennesseeDesigns';
import { findHome, HOME_DESIGNS } from './originalDesigns';
import { doorAnchors, wallsFor } from './drawings';
import { PORTFOLIO_PLACEMENT_DESIGNS } from './portfolioPlacement';
import { portfolioMeasurement } from './portfolioMeasurement';
import { housePricingTakeoff } from './pricingTakeoff';
import { homesSchedule } from './schedule';

const frame = createGroundFrame(-9679825, 4334090);
const setbacks = { front: 12, rear: 12, side: 3 };
function area(id: string, name: string, type: Element['type'], x: number, y: number, w: number, d: number, properties: Element['properties'] = {}): Element {
  return {
    id, name, type, properties,
    geometry: { type: 'Polygon', coordinates: [[[x,y],[x+w,y],[x+w,y+d],[x,y+d],[x,y]].map(p => frame.fromFeet(p))] },
    metadata: { createdAt: '2026-12-07T00:00:00Z', updatedAt: '2026-12-07T00:00:00Z', source: 'imported' },
  };
}
function plan() {
  const lot = area('test-lot-1', 'Lot 1', 'other', 0, 0, 72, 108, { homeSetbacksFt: setbacks });
  const house = area('test-pad-1', 'House 1', 'building', 12, 20, 48, 64, { house: true, lotId: lot.id });
  return { house, elements: [lot, house,
    area('street', 'Front street', 'road', -10, -16, 94, 16),
    area('alley', 'Rear alley', 'road', -10, 108, 94, 14, { kind: 'alley' }),
    area('link', 'Paved link', 'circulation', -18, -3, 13, 115),
  ] };
}

describe('complete authored housing catalog', () => {
  it('registers 39 distinct authored concepts', () => {
    // Pocket Cottage (tn-pocket-cottage-v1) is an extra catalogue concept on this branch; West Heiman types A, C, D, G
    // and H (the 06/17/2025 presentation set, 11-30) complete The Lanes' eight types.
    expect(HOME_DESIGNS).toHaveLength(39);
    expect(new Set(HOME_DESIGNS.map(h => h.id)).size).toBe(39);
    expect(HOME_DESIGNS.some(h => h.id === 'tn-pocket-cottage-v1')).toBe(true);
  });

  it('places Lockeland on Delk without changing its neighbors', () => {
    const inPlan = sfV1ToElements(fixture.deep as unknown as SfV1Response).elements;
    const before = inPlan.find(e => e.id === 'sfv1-pad-2');
    const applied = commitConcept(MIDDLE_TENNESSEE_IDS[0], 'sfv1-pad-1', inPlan);
    if (!applied.ok) throw new Error(applied.reason);
    expect(applied.elements.find(e => e.id === 'sfv1-pad-2')).toBe(before);
    expect(applied.elements.find(e => e.id === 'sfv1-pad-1')?.properties.housingDesignId).toBe(MIDDLE_TENNESSEE_IDS[0]);
    expect(applied.elements.some(e => e.name === 'Parking pad · 9 × 18 ft')).toBe(true);
  });

  it.each(MIDDLE_TENNESSEE_IDS.slice(1))('places %s through concept apply and restores it after a re-solve', id => {
    const { house, elements: bothFrontages } = plan();
    const rearLoad = id === MIDDLE_TENNESSEE_IDS[1];
    const elements = rearLoad ? bothFrontages : bothFrontages.filter(e => e.id !== 'alley' && e.id !== 'link');
    const applied = commitConcept(id, house.id, elements, undefined, 35);
    if (!applied.ok) throw new Error(applied.reason);
    const selected = applied.elements.find(e => e.id === house.id)!;
    const front = frame.toFeet(selected.properties.homeEntry3857 as number[]);
    const garage = frame.toFeet(selected.properties.homeVehicle3857 as number[]);
    if (rearLoad) expect(garage[1]!).toBeGreaterThan(front[1]! + 40);
    else expect(garage[1]!).toBeCloseTo(front[1]!, 2);
    expect(applied.elements.some(e => e.name === 'Driveway' && e.id.startsWith(house.id + '-home-'))).toBe(true);
    expect(applied.elements.some(e => e.name === 'Walk' && e.id.startsWith(house.id + '-home-'))).toBe(true);
    const scene = buildDrawingScene({ parcelId: 'catalog-test', schemeId: 'test', elements: applied.elements });
    expect(scene?.buildings[0]?.housing?.designId).toBe(id);
    expect(homesSchedule(applied.elements).rows[0]?.kind).toBe('concept');
    expect(buildMassingData(applied.elements).slabs.some(s => s.approach?.kind === 'apron')).toBe(true);
    const restored = carryAssignments(assignmentsFromElements(applied.elements), elements, setbacks, 35);
    expect(restored.lost).toHaveLength(0);
    expect(restored.kept[0]?.designId).toBe(id);
    if (rearLoad) {
      expect(commitConcept(id, house.id, elements.filter(e => e.id !== 'alley'))).toMatchObject({ ok: false, reason: expect.stringMatching(/alley/) });
      expect(doorAnchors(findHome(id)!).find(d => d.kind === 'garage')).toMatchObject({ face: 'back', width: 9 });
    }
  });

  it.each(PORTFOLIO_PLACEMENT_DESIGNS)('places $name with its own mesh and refuses undersized or inaccessible lots', async home => {
    const side = home.parking === 'side';
    const rear = home.parking === 'rear';
    const width = home.id.includes('br02') ? 186 : home.id.includes('br01') ? 150 : side || home.exteriorAsset?.slug === 'gh01' ? 98 : 90;
    const depth = side ? 130 : 124;
    const lot = area('test-lot-1', 'Lot 1', 'other', 0, 0, width, depth, { homeSetbacksFt: setbacks });
    const house = area('test-pad-1', 'House 1', 'building', 8, 17, width-16, depth-34, { house: true, lotId: lot.id });
    const street = area('street', 'Front street', 'road', -21, -16, width+42, 16);
    const alley = area('alley', 'Rear alley', 'road', -21, depth, width+42, 14, { kind: 'alley' });
    const connection = area('link', 'Paved link', 'circulation', -21, -2, 11, depth+7);
    const elements = [lot, house, street, ...(rear ? [alley, connection] : [])];
    const boundary = area('boundary', 'Boundary', 'other', 0, 0, width, depth).geometry;
    const applied = commitConcept(home.id, house.id, elements, boundary, 49);
    if (!applied.ok) throw new Error(applied.reason);
    const selected = applied.elements.find(el => el.id === house.id)!;
    const measure = portfolioMeasurement(home)!;
    expect(selected.properties).toMatchObject({
      housingHeatedSf: measure.conditionedSf,
      homeGrossSf: measure.enclosedHouseSf,
      housingGarageSf: expect.closeTo(measure.attachedGarageSf + measure.detachedGarageSf),
      housingAreaBasis: 'revision-linked-schematic',
    });
    const reopened = applied.elements.map(el => el.id === selected.id
      ? { ...el, properties: { ...el.properties, housingHeatedSf: 9999 } } : el);
    expect(homesSchedule(reopened).all.heatedSf).toBe(measure.conditionedSf);
    const inventory = housePricingTakeoff(reopened, 1);
    expect(inventory).toMatchObject({
      assignedHomes: 1, assignedHeatedSf: measure.conditionedSf, unassignedHomes: 0,
      byDesign: [{ designId: home.id, version: home.modelRevision, basis: 'revision-linked-schematic' }],
    });
    const fin = financialsPlan({kind:'sf',units:1,houseInventory:inventory});
    const priced = await fetchPlanFinancials(675423, fin!, {}, async (_fid, plan, options) => {
      expect(options.home_sf).toBe(measure.conditionedSf);
      return { available:true, units:1, budget:[{line:'Vertical construction',qty:Number(plan.home_sf)}] };
    });
    expect(priced).toMatchObject({available:true,budget:[{qty:measure.conditionedSf}]});
    const archived = reopened.map(el => el.id === selected.id
      ? { ...el, properties: { ...el.properties, housingAssetVersion: '1' } } : el);
    expect(housePricingTakeoff(archived, 1)).toBeNull();
    expect(selected.properties.homeVehicle3857).toBeDefined();
    expect(applied.elements.some(e => e.name === 'Driveway' && e.id.startsWith(house.id + '-home-'))).toBe(true);
    expect(applied.elements.some(e => e.name === 'Walk' && e.id.startsWith(house.id + '-home-'))).toBe(true);
    if (home.exteriorAsset?.slug === 'mj01' || home.exteriorAsset?.slug === 'fr02' || home.exteriorAsset?.slug === 'fr01') {
      const drive = applied.elements.filter(e => e.name === 'Driveway' && e.id.startsWith(house.id + '-home-'));
      expect(drive).toHaveLength(1);
      const xs = drive[0]!.geometry.coordinates[0]!.map(point => frame.toFeet(point)[0]);
      expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(17);
      const slug = home.exteriorAsset.slug;
      expect(home.cars).toBe(slug === 'mj01' ? 2 : 3);
      expect(selected.properties.housingAssetVersion).toBe(slug === 'mj01' ? '7' : slug === 'fr01' ? '5' : '4');
      const origin = frame.toFeet(selected.properties.homeOrigin as number[]);
      const axis = frame.toFeet(selected.properties.homeAxis as number[]);
      const dx = axis[0] - origin[0], dy = axis[1] - origin[1], den = Math.hypot(dx,dy);
      const approaches = home.exteriorAsset.garage.map(({at, face}): [number, number] => [at[0], at[1] + (face === 'back' ? .6 : -.6)]);
      for (const [x,y] of approaches) {
        const q = [origin[0] + (dx*x-dy*y)/den, origin[1] + (dy*x+dx*y)/den];
        expect(pointInPolygon(q[0]!,q[1]!,drive[0]!.geometry.coordinates.map(r => r.map(p => frame.toFeet(p))))).toBe(true);
      }
      for (const revision of slug === 'mj01' || slug === 'fr01' ? ['2','3','4'] : ['2','3']) {
        const archived = commitConcept(home.id, house.id, elements, boundary, 49, revision);
        if (!archived.ok) throw new Error(archived.reason);
        expect(buildMassingData(archived.elements).portfolioExteriors).toEqual([
          expect.objectContaining({id:house.id,slug,revision}),
        ]);
      }
      const original = commitConcept(home.id, house.id, elements, boundary, 49, '1');
      if (!original.ok) throw new Error(original.reason);
      expect(buildMassingData(original.elements).portfolioExteriors).toEqual([
        expect.objectContaining({id:house.id,slug,revision:'1'}),
      ]);

    }
    if (home.exteriorAsset?.slug === 'br01' || home.exteriorAsset?.slug === 'br02' || home.exteriorAsset?.slug === 'ga01') {
      const { court, garage, slug } = home.exteriorAsset;
      const paths = applied.elements.filter(e => e.id.startsWith(house.id + '-home-') && e.properties.kind === 'driveway');
      expect(paths.filter(p => p.properties.homeManeuveringCourt)).toHaveLength(1);
      expect(paths.filter(p => !p.properties.homeManeuveringCourt)).toHaveLength(1);
      const origin = frame.toFeet(selected.properties.homeOrigin as number[]);
      const axis = frame.toFeet(selected.properties.homeAxis as number[]);
      const dx = axis[0] - origin[0], dy = axis[1] - origin[1], d = Math.hypot(dx,dy);
      const at = (x: number,y: number, target: typeof paths) => {
        const X = origin[0] + (dx*x-dy*y)/d, Y = origin[1] + (dy*x+dx*y)/d;
        return target.some(p => pointInPolygon(X,Y,p.geometry.coordinates.map(r => r.map(q => frame.toFeet(q)))));
      };
      const {at:[doorX,doorY],width} = garage[0]!;
      expect(at(doorX+.3,doorY-width/2+.25,paths.filter(p => p.properties.homeManeuveringCourt))).toBe(true);
      expect(at(doorX+.3,doorY+width/2-.25,paths.filter(p => p.properties.homeManeuveringCourt))).toBe(true);
      expect(at(court!.driveStart[0],court!.driveStart[1]+.3,paths.filter(p => p.properties.homeManeuveringCourt))).toBe(true);
      expect(at(court!.driveStart[0],court!.driveStart[1]-.3,paths.filter(p => !p.properties.homeManeuveringCourt))).toBe(true);
      expect(selected.properties.housingAssetVersion).toBe(home.modelRevision);
      const archived = commitConcept(home.id, house.id, elements, boundary, 49, '2');
      if (!archived.ok) throw new Error(archived.reason);
      expect(buildMassingData(archived.elements).portfolioExteriors).toEqual([
        expect.objectContaining({id:house.id,slug,revision:'2'}),
      ]);
      const original = commitConcept(home.id, house.id, elements, boundary, 49, '1');
      if (!original.ok) throw new Error(original.reason);
      expect(buildMassingData(original.elements).portfolioExteriors).toEqual([
        expect.objectContaining({id:house.id,slug,revision:'1'}),
      ]);
    }
    expect(applied.elements.some(e => e.properties.homeManeuveringCourt === true)).toBe(side);
    if (rear) {
      expect(commitConcept(home.id, house.id, elements.filter(e => e.id !== 'alley'), boundary, 49))
        .toMatchObject({ ok: false, reason: expect.stringMatching(/alley/) });
      expect(commitConcept(home.id, house.id, elements.filter(e => e.id !== 'link'), boundary, 49))
        .toMatchObject({ ok: false, reason: expect.stringMatching(/alley/) });
    }
    expect(buildMassingData(applied.elements).portfolioExteriors).toEqual([
      expect.objectContaining({ id: house.id, slug: home.exteriorAsset!.slug }),
    ]);
    expect(commitConcept(home.id, house.id, elements, boundary, 20)).toMatchObject({ ok: false, reason: expect.stringMatching(/height/) });
    expect(commitConcept(home.id, house.id, elements.filter(e => e.type !== 'road' && e.type !== 'circulation'), boundary, 35)).toMatchObject({ ok: false });
    const tight = area('boundary', 'Boundary', 'other', 14, 10, 22, 55).geometry;
    expect(commitConcept(home.id, house.id, elements, tight, 35)).toMatchObject({ ok: false });
  });

  it('uses Warwick’s width-checked inward court, keeps its front drive, and retains older refits', () => {
    const lotId = 'warwick-lot', houseId = 'warwick-house';
    const lot = area(lotId, 'Lot 1', 'other', 0, 0, 102, 130, { homeSetbacksFt: setbacks });
    const house = area(houseId, 'House 1', 'building', 8, 17, 88, 79, { house: true, lotId });
    const road = area('warwick-street', 'Street', 'road', -10, -16, 122, 16);
    const alley = area('warwick-alley', 'Rear alley', 'road', -10, 130, 122, 16, {kind:'alley'});
    const connection = area('warwick-connector', 'Paved link', 'circulation', -10, -4, 8, 138);
    const homeId = 'tn-middle-gh01-v1';
    const current = commitConcept(homeId, houseId, [lot,house,road], lot.geometry, 40);
    if (!current.ok) throw new Error(current.reason);
    const houseShape = current.elements.find(e => e.id === houseId)!;
    const driveway = current.elements.find(e => e.id.startsWith(houseId+'-home-') && e.name === 'Driveway' && !e.properties.homeManeuveringCourt)!;
    const court = current.elements.find(e => e.id.startsWith(houseId+'-home-') && e.properties.homeManeuveringCourt)!;
    expect(court).toBeDefined();
    expect(driveway).toBeDefined();
    const origin = frame.toFeet(houseShape.properties.homeOrigin as number[]);
    const axis = frame.toFeet(houseShape.properties.homeAxis as number[]);
    const dx = axis[0]-origin[0], dy = axis[1]-origin[1], den = Math.hypot(dx,dy);
    const covers = (x: number,y: number, e: typeof court) => {
      const q: [number, number] = [origin[0]+(dx*x-dy*y)/den,origin[1]+(dy*x+dx*y)/den];
      return pointInPolygon(q[0],q[1],e.geometry.coordinates.map(r => r.map(p => frame.toFeet(p))));
    };
    for (const y of [-8.2,.4,9.0]) expect(covers(54.25,y,court)).toBe(true);
    expect(covers(40,-13.5,court)).toBe(true);
    expect(covers(40,-13.7,driveway)).toBe(true);
    expect(buildMassingData(current.elements).portfolioExteriors).toEqual([
      expect.objectContaining({id:houseId,slug:'gh01',revision:'7'}),
    ]);
    const originalFront = commitConcept(homeId, houseId, [lot,house,road], lot.geometry, 40, '4');
    expect(originalFront.ok).toBe(true);
    if (originalFront.ok) expect(buildMassingData(originalFront.elements).portfolioExteriors[0]?.revision).toBe('4');
    const beforeDepth = commitConcept(homeId, houseId, [lot,house,road], lot.geometry, 40, '2');
    if (!beforeDepth.ok) throw new Error(beforeDepth.reason);
    expect(buildMassingData(beforeDepth.elements).portfolioExteriors).toEqual([
      expect.objectContaining({id:houseId,slug:'gh01',revision:'2'}),
    ]);
    const narrowLot = area(lotId, 'Lot 1', 'other', 0, 0, 85, 130, { homeSetbacksFt: setbacks });
    expect(commitConcept(homeId, houseId, [narrowLot,house,road], narrowLot.geometry, 40)).toMatchObject({ok:false});
    expect(commitConcept(homeId, houseId, [lot,house,road], lot.geometry, 40, '1')).toMatchObject({ok:false,reason:expect.stringMatching(/alley/)});
    const old = commitConcept(homeId, houseId, [lot,house,road,alley,connection], lot.geometry, 40, '1');
    if (!old.ok) throw new Error(old.reason);
    expect(buildMassingData(old.elements).portfolioExteriors).toEqual([
      expect.objectContaining({id:houseId,slug:'gh01',revision:'1'}),
    ]);
  });

  it('keeps Motor Court’s connected upper hall between the two landings', () => {
    const motor = findHome('tn-motor-court-v1')!;
    const links = wallsFor(motor, 1).filter(w => w.other && w.cuts.length > 0)
      .map(w => [w.room, w.other].sort().join('|'));
    expect(links).toEqual(expect.arrayContaining([
      'Rear landing|Stair hall', 'Rear landing|Upper hall', 'Front landing|Upper hall', 'Bedroom 2|Front landing',
    ]));
  });
});
