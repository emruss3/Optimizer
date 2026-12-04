import type { Element } from '../../src/engine/types';
import { commitConcept } from '../../src/features/site-plan/housing/carry';
import { designBounds } from '../../src/features/site-plan/housing/drawings';
import { findHome } from '../../src/features/site-plan/housing/originalDesigns';
import { createGroundFrame } from '../../src/features/site-plan/scene/frame';

const frame = createGroundFrame(-9679825, 4334090);
function area(id: string, name: string, type: Element['type'], x: number, y: number, w: number, d: number, properties: Element['properties'] = {}): Element {
  return {
    id, name, type, properties,
    geometry: { type:'Polygon', coordinates:[[[x,y],[x+w,y],[x+w,y+d],[x,y+d],[x,y]].map(p=>frame.fromFeet(p as [number,number]))] },
    metadata: { source:'ai-generated', createdAt:'', updatedAt:'' },
  };
}

/** Drawn test fixture with no implications for surveying, entitlement or fit on an actual parcel. */
export function envelopeFixture(designId: string) {
  const home = findHome(designId);
  if (!home || home.attached || home.parking === 'side') throw new Error('Unsupported detached fixture: ' + designId);
  const [, , width, depth] = designBounds(home), W = width + 56, D = depth + 52;
  const rear = home.parking === 'rear';
  const site = area('site', 'Synthetic exterior audit site', 'other', -72,-24,W+146,D+50).geometry;
  const front = area('front','Front street','road',-68,-22,W+126,22);
  const sidewalk = area('front-walk','Sidewalk','circulation',-4,0,W+8,5,{ kind:'walk' });
  const lot = area('audit-lot-1','Lot 1','other',0,0,W,D,{
    homeSetbacksFt:{front:12, side:6, rear:10},
    homeFrontage3857:[frame.fromFeet([0,0]),frame.fromFeet([W,0])],
  });
  const house = area('audit-house','Approved study pad','building',22,23,width+12,depth+8,{house:true,lotId:lot.id});
  const back = area('back','Rear alley','road',-68,D,W+126,14,{ kind:'alley'});
  const link = area('link','Connecting street','road',-68,0,20,D);
  const base = [front, sidewalk, lot, house, ...(rear ? [back, link] : [])];
  const placed = commitConcept(designId, house.id, base, site);
  if (!placed.ok) throw new Error(designId + ': ' + placed.reason);
  return {site, targetId:house.id, elements:placed.elements, base };
}
