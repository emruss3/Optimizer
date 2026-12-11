import { describe, expect, it } from 'vitest';
import type { Element } from '../../../engine/types';
import fixture from '../api/__fixtures__/heiman-550510.json';
import { sfV1ToElements, type SfV1Response } from '../api/sfV1Plan';
import { feature4326To3857 } from '../../../utils/reproject';
import { SELECTABLE_HOME_DESIGNS, findHome } from './originalDesigns';
import { homeFactCells, homeFacts, homePrice } from './homeFacts';
import { placeHome, residentialHomes } from './placement';
import { parentLotOf } from './eligibility';
import { housePricingTakeoff } from './pricingTakeoff';

const design = (name: string) => SELECTABLE_HOME_DESIGNS.find(d => d.name === name)!;

describe('the facts a developer needs, one rule per fact (owner, 12-10: "All of the house information needs to work correctly")', () => {
  it('states width by depth, stories, beds, baths, heated area and garage for a portfolio home', () => {
    expect(homeFactCells(homeFacts(design('Dogwood Craftsman')), null)).toEqual({
      size: '45.2 × 49.6', stories: '2', beds: '4', baths: '—', heated: '2,884', garage: '2-car front', price: '—',
    });
    expect(homeFactCells(homeFacts(design('Gladeview Colonial')), null)).toMatchObject({ size: '50.9 × 53.1', beds: '4', heated: '3,309' });
    expect(homeFactCells(homeFacts(design('Conar Corner House')), null)).toMatchObject({ size: '53.7 × 81.6', garage: '3-car rear' });
    expect(homeFactCells(homeFacts(design('Paddock Courtyard Villa')), null)).toMatchObject({ garage: '2-car side', stories: '2' });
  });

  it('prints a dash, never 0, where a design states no baths', () => {
    // the ten portfolio homes carry no bath count; the drawn West Heiman homes do
    const portfolio = SELECTABLE_HOME_DESIGNS.filter(d => d.exteriorAsset);
    expect(portfolio).toHaveLength(10);
    for (const d of portfolio) {
      expect(homeFacts(d).baths, d.name).toBeNull();
      expect(homeFactCells(homeFacts(d), null).baths, d.name).toBe('—');
    }
    expect(homeFactCells(homeFacts(design('West Heiman A')), null)).toMatchObject({ beds: '3', baths: '2.5', garage: '2-car rear', stories: '3' });
  });

  it('every offered home states a size, stories, beds, a heated area and a garage', () => {
    for (const d of SELECTABLE_HOME_DESIGNS) {
      const f = homeFacts(d);
      expect(f.widthFt, d.name).toBeGreaterThan(15);
      expect(f.depthFt, d.name).toBeGreaterThan(15);
      expect(f.stories, d.name).toBeGreaterThanOrEqual(1);
      expect(f.beds, d.name).toBeGreaterThanOrEqual(2);
      expect(f.heatedSf, d.name).toBeGreaterThan(1000);
      expect(f.garage, d.name).toMatch(/^\d-car (front|side|rear)$/);
    }
  });

  it('prices a home at the pro forma\'s sale rate per heated sq ft times its own heated area, to the nearest $1,000', () => {
    const dogwood = homeFacts(design('Dogwood Craftsman'));
    // 2,883.84 heated sq ft at $286.00 a sq ft = $824,778
    expect(homePrice(dogwood, 286)).toBe(825_000);
    expect(homeFactCells(dogwood, homePrice(dogwood, 286)).price).toBe('$825,000');
    // no price until the plan is priced, and none for a home with no stated area
    expect(homePrice(dogwood, null)).toBeNull();
    expect(homePrice(dogwood, 0)).toBeNull();
    expect(homePrice({ heatedSf: null }, 286)).toBeNull();
    // SF-5 / LIVE-3: when the engine priced this heated area, prefer that price over the blended rate
    expect(homePrice(dogwood, 286, { [dogwood.heatedSf!]: 516_094 })).toBe(516_000);
    expect(homePrice(dogwood, 286, new Map([[dogwood.heatedSf!, 516_094]]))).toBe(516_000);
  });

  it('the table\'s beds and heated area are the ones the lot stores and the pro forma prices once the home is applied', () => {
    const boundary = feature4326To3857(fixture.parcelGeometry as GeoJSON.Polygon) as Element['geometry'];
    const base = sfV1ToElements(fixture.plan as unknown as SfV1Response).elements;
    const house = residentialHomes(base).find(h => parentLotOf(h, base)?.name === 'Lot 8')!;
    for (const name of ['Dogwood Craftsman', 'Station Creek Family Home', 'Belmont Terrace']) {
      const d = findHome(design(name).id)!;
      const facts = homeFacts(d);
      const placed = placeHome(d, house, base, boundary, null, fixture.heightStories).placement!;
      const on = placed.elements.find(e => e.id === house.id)!;
      expect(on.properties.housingBeds, name).toBe(facts.beds);
      expect(on.properties.housingHeatedSf, name).toBe(facts.heatedSf);
      expect(on.properties.housingStories, name).toBe(facts.stories);
      const priced = housePricingTakeoff(placed.elements, residentialHomes(base).length)!;
      expect(priced.byDesign, name).toHaveLength(1);
      expect(priced.byDesign[0]!.heatedSf, name).toBe(facts.heatedSf);
      expect(priced.byDesign[0]!.beds, name).toBe(facts.beds);
    }
  }, 120_000);
});
