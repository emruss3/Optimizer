/** A geometry engine, not an occupancy or jurisdiction rule table.
 * Intersections connect only at explicit nodes. Coordinates are true feet. */
export type RoutePoint = readonly [x:number,y:number,z?:number];
export type RouteNode = {id:string;at:RoutePoint};
export interface EgressLink {
  from:string;
  to:string;
  /** Direction from origin toward egress. No reverse connection is implied. */
  kind:'exit-access'|'exit'|'discharge';
  points:readonly RoutePoint[];
  accessible:boolean|null;
}
export interface EgressNetwork {
  nodes:readonly RouteNode[];
  links:readonly EgressLink[];
  exitDoors:readonly string[];
  publicWays:readonly string[];
}
type Step = {to:string; cost:number; points:readonly RoutePoint[]};
const gap = (a:RoutePoint,b:RoutePoint) => Math.hypot(a[0]-b[0],a[1]-b[1],(a[2]??0)-(b[2]??0));
const valid = (p:RoutePoint) => Number.isFinite(p[0])&&Number.isFinite(p[1])&&(p[2]==null||Number.isFinite(p[2]));
export const routeLengthFt = (pts:readonly RoutePoint[]) =>
  pts.length<2 || !pts.every(valid) ? null : pts.slice(1).reduce((n,p,i)=>n+gap(p,pts[i]!),0);

export function buildEgressNetwork(g:EgressNetwork) {
  const nodes=new Map(g.nodes.map(n=>[n.id,n.at]));
  const doors=new Set(g.exitDoors);
  const ways=new Set(g.publicWays);
  const issues:string[]=[];
  if(nodes.size!==g.nodes.length||g.nodes.some(n=>!valid(n.at)||!n.id)) issues.push('Invalid or duplicate route nodes');
  if([...doors,...ways].some(id=>!nodes.has(id))||[...doors].some(id=>ways.has(id))) issues.push('Invalid exit or public-way node');
  const edges=g.links.flatMap((l,i)=>{
    const a=nodes.get(l.from), b=nodes.get(l.to), cost=routeLengthFt(l.points);
    if(!a||!b||!valid(a)||!valid(b)||cost==null||cost<=0||
      gap(a,l.points[0]!)>.02||gap(b,l.points.at(-1)!)>.02){
      issues.push(`Link ${i+1} does not join its drawn endpoints`);
      return [];
    }
    return [{...l,cost}];
  });
  const graph=(phase:'access'|'discharge', accessible:boolean)=>{
    const out=new Map<string,Step[]>();
    for(const e of edges) {
      if((phase==='access')!==(e.kind==='exit-access')||(accessible&&e.accessible!==true)) continue;
      const list=out.get(e.from)??[];
      list.push({to:e.to,cost:e.cost,points:e.points});
      out.set(e.from,list);
    }
    return out;
  };
  const graphs={
    access:graph('access',false), discharge:graph('discharge',false),
    accessibleAccess:graph('access',true), accessibleDischarge:graph('discharge',true),
  };
  function trace(origin:string, fromExit = false, accessible = false){
    if(issues.length||!nodes.has(origin)||(fromExit&&!doors.has(origin))) return [];
    const targets=fromExit?ways:doors;
    const connections=fromExit?(accessible?graphs.accessibleDischarge:graphs.discharge):(accessible?graphs.accessibleAccess:graphs.access);
    const best=new Map<string,number>([[origin,0]]);
    const prev=new Map<string,{from:string;step:Step}>();
    const todo=new Set([origin]);
    const paths:{target:string;distanceFt:number;points:RoutePoint[]}[]=[];
    while(todo.size){
      let id:string|undefined;
      for(const candidate of todo) if(id==null||best.get(candidate)!<best.get(id)!) id=candidate;
      if(id==null) break;
      todo.delete(id);
      const d=best.get(id)!;
      // Never allow travel through an exit to locate a different exit.
      if(targets.has(id)){
        const chunks: (readonly RoutePoint[])[]=[];
        let key=id, link=prev.get(key);
        while(link){chunks.push(link.step.points);key=link.from;link=prev.get(key);}
        const points=chunks.reverse().flatMap((p,i)=>i?p.slice(1):p);
        paths.push({target:id,distanceFt:d,points:points.length?points:[nodes.get(id)!]});
        continue;
      }
      for(const step of connections.get(id)??[]){
        const next=d+step.cost;
        if(next>=(best.get(step.to)??Infinity)) continue;
        best.set(step.to,next);
        prev.set(step.to,{from:id,step});
        todo.add(step.to);
      }
    }
    return paths;
  }
  return {issues,trace};
}
