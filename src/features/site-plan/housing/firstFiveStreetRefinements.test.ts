import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { findAuthoredHome } from '../scene/homeRenderIdentity';
import { portfolioPlanForRevision } from './portfolioFloorPlans';
import { portfolioMeasurement } from './portfolioMeasurement';
import { readCoordinatedGlb } from '../../../../scripts/housing-preview/portfolio/readCoordinatedGlb';

const homes = [
  ['br01','5','6','Lockwood gallery projecting bronze upright'],
  ['br02','6','7','Harpeth dormer 1 raised stone dressings deep cut jamb'],
  ['gh01','8','9','Warwick connector lead cover over street eave'],
  ['gh02','8','9','Belmont terrace cedar soffit batten'],
  ['fr01','5','6','Conar corner porch return fascia'],
] as const;

describe('first five street refinement releases', () => {
  it.each(homes)('retains the exact floor plan and access for %s while adding distinct geometry', (slug,old,revision,detail) => {
    const id=`tn-middle-${slug}-v1`;
    const home=findAuthoredHome(id,revision)!;
    const prior=findAuthoredHome(id,old)!;
    expect(home.modelRevision).toBe(revision);
    expect(home.volumes).toEqual(prior.volumes);
    expect(home.heights).toEqual(prior.heights);
    expect(home.exteriorAsset?.screen).toEqual(prior.exteriorAsset?.screen);
    for (const key of ['garage','court','entry'] as const) {
      expect(home.exteriorAsset?.[key]).toEqual(prior.exteriorAsset?.[key]);
    }
    expect(portfolioPlanForRevision(slug,revision)?.floors).toEqual(portfolioPlanForRevision(slug,old)?.floors);
    expect(portfolioMeasurement(home)?.conditionedSf).toBe(portfolioMeasurement(prior)?.conditionedSf);
    const glb=readFileSync(`public/home-designs/middle-tennessee/placement/${slug}-v${revision}.glb`);
    const document=JSON.parse(glb.toString('utf8',20,20+glb.readUInt32LE(12))) as { nodes: {name:string;mesh?:number}[] };
    expect(document.nodes.some(n=>n.name===detail && n.mesh!==undefined)).toBe(true);
    if (slug==='gh01') {
      const before=readCoordinatedGlb(readFileSync('public/home-designs/middle-tennessee/placement/gh01-v8.glb'))!;
      const after=readCoordinatedGlb(glb)!;
      const connector=(model:typeof after) => model.meshes.find(m=>m.name==='Set-back two-storey connector roof')!;
      expect(connector(before).max[2]-connector(after).max[2]).toBeGreaterThan(4.5);
      expect(connector(after).min[2]).toBeCloseTo(connector(before).min[2],3);
      expect(after.apertures).toEqual(before.apertures);
    }
  });
});
