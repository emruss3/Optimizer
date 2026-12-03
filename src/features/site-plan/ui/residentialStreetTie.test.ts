import { describe, expect, it } from 'vitest';
import { residentialStreetTie } from './residentialStreetTie';

type Pt = [number, number];
const driveway: Pt[] = [[-1.3716, 7],[1.3716, 7],[1.3716, 17],[-1.3716, 17]];
describe('a visible house driveway connection', () => {
  it('joins a nine-foot mouth across the verge, without going past the gutter', () => {
    const bridge = residentialStreetTie(driveway, [[[-30,0],[30,0]]])!;
    expect(bridge.slice(0,2)).toEqual(driveway.slice(0,2));
    expect(bridge[2]![1]).toBeCloseTo(3.54);
    expect(bridge[3]![1]).toBeCloseTo(3.54);
  });
  it('does not extend a street past its mapped endpoint, through an oblique gap or without a street', () => {
    expect(residentialStreetTie(driveway, [[[-20,0],[-0.5,0]]])).toBeNull();
    expect(residentialStreetTie(driveway, [[[-40,-90],[100,-90]]])).toBeNull();
    expect(residentialStreetTie(driveway, [])).toBeNull();
  });
  it('does not double a driveway already touching the road', () => {
    expect(residentialStreetTie(driveway.map(([x,y])=>[x,y-3.35]), [[[-30,0],[30,0]]])).toBeNull();
  });
  it('keeps both street-end corners on the same skewed road, without leaving a wedge', () => {
    const bridge = residentialStreetTie(driveway, [[[-20,-3],[20,3]]])!;
    const signed = (p: Pt) => (p[1] - .15*p[0]) / Math.hypot(1,.15);
    expect(bridge.slice(2).map(signed).every(x => Math.abs(x-3.54)<.0001)).toBe(true);
  });
});
