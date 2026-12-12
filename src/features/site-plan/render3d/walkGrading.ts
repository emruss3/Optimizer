// The concrete, model terrain and grading checks read the same sections.
// Coordinates are local, true ground metres, and elevations are above DEM zero.
export type XY = [number, number];
export type XYZ = [number, number, number];
export const PROTECTED_WALK_M = 5 * .3048;
export const SITE_WALK_GRADE = .05;
export const PUBLIC_WALK_GRADE = .085;
export const WALK_CROSS_GRADE = .02;

export const distance = (a: XY, b: XY) => Math.hypot(b[0] - a[0], b[1] - a[1]);
export const towards = (a: XY, b: XY, t: number): XY => [a[0] + (b[0]-a[0])*t, a[1] + (b[1]-a[1])*t];
const clamp = (t: number, a = 0, b = 1) => Math.max(a, Math.min(b, t));
const bounds = (p: readonly number[][]) => [Math.min(...p.map(q=>q[0]!)), Math.max(...p.map(q=>q[0]!)), Math.min(...p.map(q=>q[1]!)),Math.max(...p.map(q=>q[1]!))] as const;
const norm = (a: XY, b: XY): XY => { const d = distance(a, b) || 1; return [(a[1]-b[1])/d, (b[0]-a[0])/d]; };

interface Sample { at: XY; z: number }
interface Triangle { pts: [XYZ, XYZ, XYZ]; bounds: ReturnType<typeof bounds> }
export interface FinishedWalk {
  id: string;
  kind: 'entry' | 'frontage' | 'public';
  widthM: number;
  stations: Sample[];
  sections: [XYZ, XYZ][];
  triangles: Triangle[];
  bounds: ReturnType<typeof bounds>;
  maxRunningPct: number;
  maxCrossPct: number;
  maxAdjustmentM: number;
  /** Physical top of concrete, not the neighbouring terrain or a draw offset. */
  heightAt(x: number, y: number): number | null;
  /** The nearest point of the centreline within reach: its level, how far, and where (a driveway apron reads which side
   *  of the street the walk is on from it). */
  near(x: number, y: number): { z: number; distanceM: number; at: XY } | null;
}

export function sampleWalk(path: XY[], step = .8): { at: XY; s: number; turn: boolean }[] {
  const nodes = path.filter((p, i) => !i || distance(p, path[i-1]!) > .04);
  if (nodes.length < 2) return [];
  const out = [{at: nodes[0]!, s: 0, turn: false}];
  for(let i=1;i<nodes.length;i++) {
    const a=nodes[i-1]!, b=nodes[i]!, c=nodes[i+1], len=distance(a,b), n=Math.ceil(len/step);
    const p=norm(a,b), q=c?norm(b,c):null;
    const turn=!!q&&(p[0]*q[0]+p[1]*q[1]<.993);
    const start=out[out.length-1]!.s;
    for(let j=1;j<=n;j++)out.push({at:towards(a,b,j/n),s:start+len*j/n,turn:j===n&&turn});
  }
  return out;
}

/** Project a measured line onto a continuous slope-limited profile. The
 * upper and lower envelopes split the grade change rather than dragging
 * an entire street to the elevation of its steepest corner. */
export function fitSidewalk(path: XY[], datum: (x: number, y: number) => number, maxGrade = PUBLIC_WALK_GRADE) {
  const nodes=sampleWalk(path);
  if(nodes.length<2)return [];
  const closed=distance(nodes[0]!.at,nodes[nodes.length-1]!.at)<.05;
  const length=nodes[nodes.length-1]!.s;
  const corners=nodes.filter(p=>p.turn).map(p=>p.s);
  if(closed)corners.push(0,length);
  const z=nodes.map(p=>datum(...p.at));
  if(z.some(a=>!Number.isFinite(a)))return [];
  const cap=[0];
  for(let i=1;i<nodes.length;i++){
    const a=nodes[i-1]!.s,b=nodes[i]!.s;
    const level=corners.some(s=>a<s+1.05&&b>s-1.05);
    cap.push(cap[i-1]!+(level?0:maxGrade*(b-a)));
  }
  const middle=cap[cap.length-1]!;
  const n=closed?z.length-1:z.length;
  const copy=(count:number)=>Array.from({length:n*count},(_,k)=>z[k%n]!);
  const l=copy(closed?3:1),u=[...l], at=(k:number)=>cap[k%n]!+Math.floor(k/n)*middle;
  for(let j=1;j<l.length;j++) {
    const d=at(j)-at(j-1);
    l[j]=Math.min(l[j]!,l[j-1]!+d);
    u[j]=Math.max(u[j]!,u[j-1]!-d);
  }
  for(let j=l.length-2;j>=0;j--){
    const d=at(j+1)-at(j);
    l[j]=Math.min(l[j]!,l[j+1]!+d);
    u[j]=Math.max(u[j]!,u[j+1]!-d);
  }
  return nodes.map((p,i)=>{
    const k=closed?n+i%n:i;
    return {at:p.at,z:(l[k]!+u[k]!)/2};
  });
}

/** Small spatial buckets bound the cost of sampling long subdivision
 * sidewalks for terrain, earthwork, drive tie-ins and model meshes. */
function lookup<T>(pieces: readonly T[], boxOf: (piece:T)=>ReturnType<typeof bounds>, extend=0) {
  const cells=new Map<number,T[]>(),size=3;
  const key=(i:number,j:number)=>i*100003+j;
  for(const p of pieces){
    const [a,b,c,d]=boxOf(p);
    for(let i=Math.floor((a-extend)/size);i<=Math.floor((b+extend)/size);i++)
      for(let j=Math.floor((c-extend)/size);j<=Math.floor((d+extend)/size);j++){
        const k=key(i,j), row=cells.get(k);
        if(row)row.push(p);else cells.set(k,[p]);
      }
  }
  return (x:number,y:number)=>cells.get(key(Math.floor(x/size),Math.floor(y/size)))??[];
}

export function sectionWalk(id: string, kind: FinishedWalk['kind'], raw: Sample[], widthM: number,
  baseline?: (x: number, y: number) => number, join?: (x:number,y:number)=>number|null): FinishedWalk | null {
  const stations=raw.filter((p,i)=>Number.isFinite(p.z)&&(!i||distance(p.at,raw[i-1]!.at)>.035));
  if(stations.length<2)return null;
  const closed=stations.length>3&&distance(stations[0]!.at,stations[stations.length-1]!.at)<.04;
  const section=stations.map(({at,z},i)=>{
    const prev=stations[i-1]??(closed?stations[stations.length-2]:null);
    const next=stations[i+1]??(closed?stations[1]:null);
    const a=prev?norm(prev.at,at):norm(at,next!.at), b=next?norm(at,next.at):a;
    const scale=widthM/2/Math.max(.6,1+a[0]*b[0]+a[1]*b[1]);
    const x=(a[0]+b[0])*scale, y=(a[1]+b[1])*scale;
    const l:XYZ=[at[0]+x,at[1]+y,z], r:XYZ=[at[0]-x,at[1]-y,z];
    if(join&&i>=stations.length-4)for(const p of [l,r])p[2]=join(p[0],p[1])??z;
    return [l,r] as [XYZ,XYZ];
  });
  const triangles: Triangle[]=[];
  let maxRunningPct=0,maxCrossPct=0;
  const uv=(pts: Triangle['pts'], a:XY,b:XY) => {
    const [p,q,r]=pts,x=q[0]-p[0],y=q[1]-p[1],xx=r[0]-p[0],yy=r[1]-p[1],det=x*yy-y*xx;
    if(Math.abs(det)<1e-10)return false;
    triangles.push({pts,bounds:bounds(pts)});
    const gx=((q[2]-p[2])*yy-(r[2]-p[2])*y)/det, gy=(x*(r[2]-p[2])-xx*(q[2]-p[2]))/det,len=distance(a,b);
    maxRunningPct=Math.max(maxRunningPct,100*Math.abs(gx*(b[0]-a[0])+gy*(b[1]-a[1]))/len);
    maxCrossPct=Math.max(maxCrossPct,100*Math.abs(gx*(a[1]-b[1])+gy*(b[0]-a[0]))/len);
    return true;
  };
  for(let i=1;i<stations.length;i++){
    const [l,r]=section[i-1]!,[ll,rr]=section[i]!,a=stations[i-1]!.at,b=stations[i]!.at;
    uv([l,r,rr],a,b);uv([l,rr,ll],a,b);
  }
  if(!triangles.length|| (join && section[section.length-1]!.some(p=>join(p[0],p[1])==null)))return null;
  const box=bounds(section.flat());
  const at=lookup(triangles,t=>t.bounds);
  const along=lookup(stations.slice(1).map((b,i)=>({a:stations[i]!,b})),q=>bounds([q.a.at,q.b.at]),widthM/2+3);
  const edge=(x:number,y:number, reach:number)=>{
    let best=reach*reach,bk=-1,bt=0;
    const list=along(x,y);
    for(let k=0;k<list.length;k++){
      const {a,b}=list[k]!,dx=b.at[0]-a.at[0],dy=b.at[1]-a.at[1],ll=dx*dx+dy*dy;
      const t=clamp(((x-a.at[0])*dx+(y-a.at[1])*dy)/ll);
      const dd=(x-a.at[0]-t*dx)**2+(y-a.at[1]-t*dy)**2;
      if(dd<best){best=dd;bk=k;bt=t;}
    }
    if(bk<0)return null;
    // (the nearest worked out once, at the end: it was made anew for each nearer one found)
    const {a,b}=list[bk]!,dx=b.at[0]-a.at[0],dy=b.at[1]-a.at[1];
    return {z:a.z+(b.z-a.z)*bt,distanceM:Math.sqrt(best),at:[a.at[0]+bt*dx,a.at[1]+bt*dy] as XY};
  };
  return {id,kind,widthM,stations,sections:section,triangles,bounds:box,maxRunningPct,maxCrossPct,
    maxAdjustmentM:baseline?Math.max(...stations.map(p=>Math.abs(p.z-baseline(...p.at)))):0,
    near:(x,y)=>edge(x,y,widthM/2+3),
    heightAt(x,y){
      const [xmin,xmax,ymin,ymax]=box;
      if(x<xmin-.001||x>xmax+.001||y<ymin-.001||y>ymax+.001)return null;
      // (indexed, not destructured: the ground reads this a hundred thousand times a model)
      const list=at(x,y);
      for(let k=0;k<list.length;k++){
        const t=list[k]!,bb=t.bounds,p=t.pts[0],q=t.pts[1],r=t.pts[2];
        if(x<bb[0]-.001||x>bb[1]+.001||y<bb[2]-.001||y>bb[3]+.001)continue;
        const dx=q[0]-p[0],dy=q[1]-p[1],ex=r[0]-p[0],ey=r[1]-p[1],det=dx*ey-dy*ex;
        const u=((x-p[0])*ey-(y-p[1])*ex)/det, v=(dx*(y-p[1])-dy*(x-p[0]))/det;
        if(u>=-1e-7&&v>=-1e-7&&u+v<=1+1e-7) return p[2]+u*(q[2]-p[2])+v*(r[2]-p[2]);
      }
      return null;
    }};
}

/** Extend only the local cut/fill around a finished walk. Vehicle pavement
 * and buildings are callers' exclusions, with no changed data off-site. */
export function walkGround(walks: FinishedWalk[], x: number, y: number, base: number, tie: boolean,
  /** the walks were asked already with tie false and none has a top here: a walk whose bounds hold the point is not asked again */
  noTop=false) {
  let result: number | null=null, nearest=Infinity, topZ: number | null=null;
  for(const w of walks){
    const [a,b,c,d]=w.bounds,fade=tie?3:0;
    if(x<a-fade||x>b+fade||y<c-fade||y>d+fade)continue;
    const top=noTop&&x>=a&&x<=b&&y>=c&&y<=d?null:w.heightAt(x,y);
    if(top!=null){topZ=topZ==null?top:Math.max(topZ,top);continue;}
    if(!tie)continue;
    const q=w.near(x,y);
    if(!q||q.distanceM>=nearest)continue;
    const edge=Math.max(0,q.distanceM-w.widthM/2);
    const weight=clamp(1-edge/fade);
    if(weight>0){nearest=q.distanceM;result=base+(q.z-base)*weight;}
  }
  return topZ??result??base;
}

/** The perimeter of the exact 3D deck in plan coordinates, including a loop's interior void. */
export function finishedWalkRings(walk: FinishedWalk): XY[][] {
  const left = walk.sections.map(([p]) => [p[0], p[1]] as XY);
  const right = walk.sections.map(([,p]) => [p[0], p[1]] as XY);
  const closed = walk.stations.length > 3 && distance(walk.stations[0]!.at, walk.stations[walk.stations.length - 1]!.at) < .04;
  const close = (r: XY[]) => distance(r[0]!,r[r.length-1]!) < 1e-6 ? r : [...r,r[0]!];
  if (!closed) return [close([...left, ...right.reverse()])];
  const area = (r: XY[]) => Math.abs(r.reduce((a,[x,y],i) => {
    const p = r[(i+1)%r.length]!;
    return a + x*p[1] - y*p[0];
  },0));
  return area(left) >= area(right) ? [close(left),close(right)] : [close(right),close(left)];
}

/** Fit an existing-grade datum inside fixed threshold/frontage elevations.
 * Allowed rise is measured along the route. Repeated allowance at the
 * entry and corners holds those sections level. */
export function fitAnchoredWalk(datum: readonly number[], allowance: readonly number[], startZ: number, endZ: number, maxGrade: number): number[] | null {
  if (datum.length < 2 || datum.length !== allowance.length || !datum.every(Number.isFinite)) return null;
  const length = allowance[allowance.length - 1]!;
  if (Math.abs(startZ - endZ) > maxGrade * length + 1e-8) return null;
  const low: number[] = [], high: number[] = [];
  for (let i = 0; i < datum.length; i++) {
    const fromStart = allowance[i]! * maxGrade, fromEnd = (length - allowance[i]!) * maxGrade;
    const floor = Math.max(startZ - fromStart, endZ - fromEnd);
    const ceil = Math.min(startZ + fromStart, endZ + fromEnd);
    const clipped = Math.max(floor, Math.min(ceil, datum[i]!));
    low.push(clipped); high.push(clipped);
  }
  for (let i = 1; i < datum.length; i++) {
    const rise = (allowance[i]! - allowance[i-1]!) * maxGrade;
    low[i] = Math.min(low[i]!, low[i-1]! + rise);
    high[i] = Math.max(high[i]!, high[i-1]! - rise);
  }
  for (let i = datum.length - 2; i >= 0; i--) {
    const rise = (allowance[i+1]! - allowance[i]!) * maxGrade;
    low[i] = Math.min(low[i]!, low[i+1]! + rise);
    high[i] = Math.max(high[i]!, high[i+1]! - rise);
  }
  return low.map((v,i) => (v + high[i]!) / 2);
}
