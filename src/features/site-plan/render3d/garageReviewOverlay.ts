import * as THREE from 'three';
import type { GarageReviewLevel } from './garageReview';
import { reviewLevelData } from './garageReview';

const FT=.3048;
/** Review-only linework, independent of building meshes and render exports.
 * All coordinates come from the same facility used by the floor plan. */
export function makeGarageReviewOverlay(
  selected:GarageReviewLevel, toLocal:(xy:number[])=>number[], floorBaseM:number,
  frontage?:number[][]|null, groundAt?:(x:number,y:number)=>number,
  streetBreak?: {from:number[];to:number[]}|null,
) {
  const group=new THREE.Group();
  const {level}=selected;
  const z=(level.elevationFt??0);
  const data=reviewLevelData(selected);
  const v=(x:number,y:number,ft=z):THREE.Vector3=>{
    const q=toLocal([x,y]);
    return new THREE.Vector3(q[0]??0,q[1]??0,floorBaseM+ft*FT+.08);
  };
  const ground=(p:number[])=>{
    const q=v(p[0]!,p[1]!,0);
    q.z=(groundAt?groundAt(q.x,q.y):floorBaseM)+.10;
    return q;
  };
  const batches = new Map<string,number[]>();
  function draw(key:string,pts:THREE.Vector3[],close=false){
    const batch=batches.get(key)??[];
    for(let i=1;i<pts.length;i++)batch.push(...pts[i-1]!.toArray(),...pts[i]!.toArray());
    if(close&&pts.length>2)batch.push(...pts[pts.length-1]!.toArray(),...pts[0]!.toArray());
    batches.set(key,batch);
  }
  for(const ring of level.slab?.coordinates??[])draw('outline',ring.map(([x,y])=>v(x!,y!)),true);
  for(const s of data.stalls)draw('stalls',s.footprint!.map(([x,y])=>v(x!,y!)),true);
  for(const a of data.aisles)draw('aisles',a.centerlineFt.map(p=>v(p.x,p.y)));
  for(const r of data.reservations)for(const ring of r.polygon.coordinates)draw('reserved',ring.map(([x,y])=>v(x!,y!)),true);
  for(const r of data.ramps)draw('ramps',r.centerlineFt.map(p=>v(p.x,p.y,p.zFt??z)));
  if((level.streetEntry??level.index===1)&&frontage)draw('frontage',frontage.map(ground));
  if((level.streetEntry??level.index===1)&&streetBreak) {
    const a=ground(streetBreak.from),b=ground(streetBreak.to);
    const n=Math.max(1,Math.min(40,Math.ceil(a.distanceTo(b)/2.4)));
    for(let i=0;i<n;i++)draw('break',[a.clone().lerp(b,i/n),a.clone().lerp(b,(i+.55)/n)]);
  }
  for(const [a,b] of data.shapeLinks) {
    const p=ground([a.x,a.y]),q=v(b.x,b.y,b.zFt??z);
    const n=Math.max(1,Math.min(100,Math.ceil(p.distanceTo(q)/2.4)));
    for(let i=0;i<n;i++)draw('diagnostic',[p.clone().lerp(q,i/n),p.clone().lerp(q,(i+.45)/n)]);
  }
  for(const s of data.residentRoute?.segments??[])draw(s.kind==='core transfer'?'resident-core':'resident-walk',s.points.map(p=>v(p.x,p.y,p.zFt??z)));
  const residentBreak=data.residentRoute?.gap?.at;
  if(residentBreak){
    const p=v(residentBreak.x,residentBreak.y,residentBreak.zFt??z);
    draw('resident-break',[p.clone().add(new THREE.Vector3(-.7,-.7,0)),p.clone().add(new THREE.Vector3(.7,.7,0))]);
    draw('resident-break',[p.clone().add(new THREE.Vector3(.7,-.7,0)),p.clone().add(new THREE.Vector3(-.7,.7,0))]);
  }
  for(const a of data.access)if(a.atFt){
    const p=a.kind==='curb'?ground([a.atFt.x,a.atFt.y]):v(a.atFt.x,a.atFt.y,a.atFt.zFt??z);
    draw('portal',[p.clone().add(new THREE.Vector3(-1,0,0)),p.clone().add(new THREE.Vector3(1,0,0))]);
    draw('portal',[p.clone().add(new THREE.Vector3(0,-1,0)),p.clone().add(new THREE.Vector3(0,1,0))]);
    draw('portal',[p,p.clone().add(new THREE.Vector3(0,0,2))]);
  }
  const colors:Record<string,number>={outline:0x073646,stalls:0x72f3d2,aisles:0x008a9f,ramps:0x23bef4,reserved:0xfad170,frontage:0x22959b,diagnostic:0xe5a10c,break:0xe84444,portal:0xffcc6b,'resident-walk':0xb445e8,'resident-core':0xe18aff,'resident-break':0xff5555};
  for(const [name,batch] of batches)if(batch.length){
    const geometry=new THREE.BufferGeometry().setAttribute('position',new THREE.Float32BufferAttribute(batch,3));
    const material=new THREE.LineBasicMaterial({color:colors[name]??0xffffff,depthTest:false,depthWrite:false,transparent:true,opacity:name==='stalls'?.94:1,toneMapped:false});
    const lines=new THREE.LineSegments(geometry,material);
    lines.name=name;
    lines.renderOrder=800;group.add(lines);
  }
  return {group,dispose:()=>{group.removeFromParent();for(const object of group.children)if(object instanceof THREE.LineSegments){object.geometry.dispose();object.material.dispose();}}};
}
