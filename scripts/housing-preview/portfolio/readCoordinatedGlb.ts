import { planArea } from '../../../src/features/site-plan/housing/portfolioMeasurement';
import type { Box } from '../../../src/features/site-plan/housing/portfolioFloorPlans';
import { createHash } from 'node:crypto';

const ft=.3048;
type Vec3=readonly [number,number,number];
type AreaUse='conditioned'|'garage'|'service';
type NodeExtras={areaUse?:AreaUse;floor?:number;opening?:number;openingKind?:string;wallSide?:string};
type DetailedAperture={floor:number;opening:number;openingKind:string;wallSide:string;min:Vec3;max:Vec3};
type Node={name:string;mesh?:number;extras?:NodeExtras;matrix?:number[];transform?:number[];translation?:number[];rotation?:number[];scale?:number[];children?:number[]};
type Glb={
  scene?:number;
  scenes:{nodes:number[];extras?:{coordinatedPlanFingerprint?:string;stories?:number;conditionedSf?:number;garageSf?:number;detailedApertures?:string}}[];
  nodes:Node[];
  meshes:{primitives:{attributes:{POSITION:number}}[]}[];
  accessors:{bufferView:number;byteOffset?:number;count:number;type:string;componentType:number}[];
  bufferViews:{byteOffset?:number;byteStride?:number}[];
};
const area=(boxes:Box[])=>planArea(boxes);
export function readCoordinatedGlb(bytes:Buffer) {
  if (bytes.subarray(0,4).toString()!=='glTF') throw Error('Invalid GLB');
  const length=bytes.readUInt32LE(12);
  const j:Glb=JSON.parse(bytes.toString('utf8',20,20+length));
  const scene=j.scenes[j.scene??0]!;
  const provenance=scene.extras;
  if(!provenance?.coordinatedPlanFingerprint || !provenance?.stories) return null;
  const bin=length+28;
  const entries=scene.nodes.map(i=>j.nodes[i]!).filter(n=>n.mesh!==undefined);
  // Builder emits every architectural part in world coordinates. Reject future
  // transformed/nested outputs until the sampler explicitly supports them.
  if(entries.length!==scene.nodes.length || entries.some(n=>n.matrix||n.translation||n.rotation||n.scale||n.children?.length)) {
    throw Error('Expected untransformed root meshes');
  }
  function vertices(n:Node):Vec3[] {
    return j.meshes[n.mesh!]!.primitives.flatMap(p=>{
      const a=j.accessors[p.attributes.POSITION]!,v=j.bufferViews[a.bufferView]!;
      if(a.type!=='VEC3'||a.componentType!==5126) throw Error('Expected float mesh positions');
      const start=bin+(v.byteOffset??0)+(a.byteOffset??0);
      return Array.from({length:a.count},(_,i):Vec3=>{
        const at=start+i*(v.byteStride??12);
        return [bytes.readFloatLE(at)/ft,-bytes.readFloatLE(at+8)/ft,bytes.readFloatLE(at+4)/ft];
      });
    });
  }
  const meshes=entries.map(n=>{
    const points=vertices(n);
    const min=[0,1,2].map(i=>Math.min(...points.map(p=>p[i]!))) as unknown as Vec3;
    const max=[0,1,2].map(i=>Math.max(...points.map(p=>p[i]!))) as unknown as Vec3;
    return {name:n.name,min,max,...n.extras};
  });
  const slabs=meshes.filter(row=>row.areaUse);
  const bounds=(m:typeof slabs[number]):Box=>[m.min[0],m.min[1],m.max[0],m.max[1]];
  const floors=Array.from({length:provenance.stories},(_,floor)=>{
    const floorSlabs=slabs.filter(s=>s.floor===floor);
    const rects=(use:AreaUse)=>floorSlabs.filter(s=>s.areaUse===use).map(bounds);
    return {
      floor,conditionedSf:area(rects('conditioned')),garageSf:area(rects('garage')),serviceSf:area(rects('service')),
      slabBoxes:floorSlabs.map(bounds),z:floorSlabs[0]?.max[2],
    };
  });
  if(floors.some(f=>f.z===undefined)||slabs.some(s=>s.floor===undefined||s.floor>=floors.length)) {
    throw Error('Mesh floor geometry is missing');
  }
  const detailed:DetailedAperture[]=provenance.detailedApertures ? JSON.parse(provenance.detailedApertures) : [];
  const apertures=[...meshes.filter(m=>m.openingKind!==undefined),...detailed];
  if(new Set(apertures.map(a=>`${a.floor}:${a.opening}`)).size!==apertures.length) throw Error('Duplicate mesh aperture');
  return {
    provenance,floors,meshes,apertures,
    meshSha256:createHash('sha256').update(bytes).digest('hex'),
  };
}
