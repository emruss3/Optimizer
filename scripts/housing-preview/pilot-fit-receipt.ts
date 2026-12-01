import { strict as assert } from 'node:assert';
import data from '../../qa/sites/the-lanes/phase1-envelopes.json';
import { buildLanesBlock, type LanesBlockData } from '../../src/features/site-plan/housing/theLanesBlock';
import {createGroundFrame, type Pt} from '../../src/features/site-plan/scene/frame';

const block = buildLanesBlock(data as unknown as LanesBlockData);
const alley = block.elements.find(e => e.id === 'lanes-alley')!;
const length = (p: Pt) => Math.hypot(...p);
const sub = (a: Pt, b: Pt): Pt => [a[0]-b[0], a[1]-b[1]];
const dot = (a: Pt, b: Pt) => a[0]*b[0]+a[1]*b[1];
const distanceToEdge = (p: Pt, ring: Pt[]) => Math.min(...ring.slice(1).map((b,i) => {
  const a = ring[i]!, v = sub(b,a), q = sub(p,a);
  const t = Math.max(0,Math.min(1,dot(q,v)/(dot(v,v)||1)));
  return length([q[0] - t*v[0], q[1] - t*v[1]]);
}));
const round = (n: number) => Math.round(n * 100) / 100;
const proof = [40,41,45,53].map(n => {
  const h = block.elements.find(e => e.id === 'lanes-house-'+n)!;
  const drive = block.elements.filter(e => e.id.startsWith(h.id+'-') && e.properties.kind === 'driveway');
  assert.equal(drive.length,1);
  const garage = h.properties.homeVehicle3857 as Pt;
  const frame = createGroundFrame(...garage);
  const ring = (e: typeof h) => (e.geometry.coordinates as Pt[][])[0]!.map(p => frame.toFeet(p));
  const a = ring(alley), d = ring(drive[0]!);
  const thresholdGap = distanceToEdge([0,0],d);
  const drivewayToAlley = Math.min(...d.map(p => distanceToEdge(p,a)));
  assert(thresholdGap < 0.15 && drivewayToAlley < 0.15);
  return {
    lot: n, design: h.properties.housingDesignId, mirror: h.properties.housingMirror,
    garageToAlleyEdgeFt: round(distanceToEdge([0,0],a)), thresholdGapFt: round(thresholdGap),
    drivewayToAlleyGapFt: round(drivewayToAlley), fit: 'Reference geometry only', grade: 'No surveyed profile used'
  };
});
console.log(JSON.stringify(proof,null,2));
