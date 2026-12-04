import { expect, it, vi } from 'vitest';
import { METERS_PER_FOOT as FT } from '../../../engine/units';
import { authoredHomeRevision, findAuthoredHome } from '../scene/homeRenderIdentity';
import { Kit } from '../ui/architecture/kit';
import { drawHome } from './architecture';
import { designBounds, doorAnchors, floorBase, program, roofHeight } from './drawings';
import { OAKVIEW_ID } from './guidedSmallLotDesigns';
import { findHome } from './originalDesigns';

it('upgrades only appearance and keeps existing Oakview placements resolvable', () => {
  const old = findAuthoredHome(OAKVIEW_ID,'6')!;
  const current = findHome(OAKVIEW_ID)!;
  expect(authoredHomeRevision(current)).toBe('7');
  expect(authoredHomeRevision(old)).toBe('6');
  expect(old.exteriorDetail?.oakviewJoinery).toBeUndefined();
  expect(program(current)).toEqual(program(old));
  expect(designBounds(current)).toEqual(designBounds(old));
  expect(doorAnchors(current)).toEqual(doorAnchors(old));
  expect(roofHeight(current)).toBe(roofHeight(old));
});

it('models distinct entry, garage and patio openings without moving their thresholds', () => {
  const h = findHome(OAKVIEW_ID)!;
  const kit = new Kit(h.id,h.name);
  const door = vi.spyOn(kit,'door'), window = vi.spyOn(kit,'window'), garage = vi.spyOn(kit,'garage');
  const pieces = drawHome(kit,h);
  expect(door.mock.calls.filter(c => c[5].trueGlazedLeaf)).toHaveLength(1);
  expect(garage).toHaveBeenCalledOnce();
  expect(garage.mock.calls[0]![5].lites).toBe(false);
  expect(window.mock.calls.some(([w,, width, z,,opts]) => w.n[1] === 1 && Math.abs(width-4*FT)<1e-7 && z<.35 && opts.glazed)).toBe(true);
  expect(pieces.glass.some(p => p.clear && p.residentialGlass &&
    p.polygon.every(pt => Math.abs(pt[1]!)<.15 && pt[0]!>5.1 && pt[0]!<5.7 && pt[2]!<2.55))).toBe(true);
});

it('joins the two roof wings without an overlapping inner eave or raised ridge', () => {
  const h = findHome(OAKVIEW_ID)!;
  const pieces=drawHome(new Kit(h.id,h.name),h);
  const peak=roofHeight(h)*FT, joint=13*FT, eave=floorBase(h,2)*FT;
  const coords = (p: {polygon: number[][]}) => p.polygon.map(q=>q[0]!);
  const tiles=pieces.flats.filter(p=>p.surface==='residential-shingle');
  expect(tiles).toHaveLength(8); // four pieces per wing, including both ridge slopes.
  expect(tiles.every(p=>Math.max(...coords(p))<=joint+1e-8 || Math.min(...coords(p))>=joint-1e-8)).toBe(true);
  expect(Math.max(...tiles.flatMap(p=>p.polygon.map(q=>q[2]!)))).toBeCloseTo(peak,6);
  const valley=pieces.flats.filter(p=>p.surface==='metalwork' && p.polygon.every(q => Math.abs(q[0]!-joint)<.165 && q[2]!>eave));
  expect(valley).toHaveLength(2);
  expect(pieces.flats.some(p=>p.polygon.every(q=>q[0]!<.01 && q[2]!<eave-.14 && q[2]!>eave-.25))).toBe(true);
});
