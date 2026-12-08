import { createGroundFrame, pointInPolygon, type GroundFrame, type Pt } from '../scene/frame';
import type { ScenePolygons } from '../scene/types';

const capture = createGroundFrame(-9663018.100051701,4323888.8461290505);
const a=25*Math.PI/180, c=Math.cos(a), s=Math.sin(a), u=.803,v=.596, k=u*u+v*v;
const civil = ([x,y]:Pt):Pt=>[u*(c*x-s*y)+v*(-s*x-c*y),-v*(c*x-s*y)+u*(-s*x-c*y)];
const ground = ([x,y]:Pt):Pt=>{
  const p=(u*x-v*y)/k, q=(v*x+u*y)/k;
  return [c*p-s*q,-s*p-c*q];
};
const len=(a:Pt,b:Pt)=>Math.hypot(b[0]-a[0],b[1]-a[1]);
const at=(a:Pt,b:Pt,t:number):Pt=>[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t];
const includes=(areas:ScenePolygons,p:Pt)=>areas.some(poly=>pointInPolygon(p[0],p[1],poly));
const box=(x0:number,y0:number,x1:number,y1:number):Pt[]=>[[x0,y0],[x1,y0],[x1,y1],[x0,y1],[x0,y0]];
const frontageGap=(p:Pt,frontage:Pt[])=>Math.min(...frontage.slice(1).map((b,i)=>{
  const a=frontage[i]!,x=b[0]-a[0],y=b[1]-a[1],n=x*x+y*y;
  return len(p,at(a,b,n?Math.min(1,Math.max(0,((p[0]-a[0])*x+(p[1]-a[1])*y)/n)):0));
}));

interface Input {
  parcelId:string;
  revision:string;
  frame:GroundFrame;
  parcel:ScenePolygons;
  frontage:Pt[];
  footprintsAndParking:ScenePolygons;
  drives:ScenePolygons;
  departures:readonly {id:string;door:Pt}[];
}
type PointGrade = {point:Pt; elevationFt:number};
const station=(x:number,y:number,elevationFt:number):PointGrade=>({point:[x,y],elevationFt});
const ffe=503;
const clearWidthFt=5;
const localWestThreshold:Pt=[-177.21,-32.89];
const localEastThreshold:Pt=[-56.93,-22.38];

// Study-only proposals in the archived parcel coordinate frame. The western
// curb is locally shifted to fit the walk. The captured drive is not changed.
const westCrossing=box(-212,-83,-182.48,-77);
const westCurbWork=box(-212,-92,-206.35,-79.5);

export function meharryGradedDischarge(input:Input) {
  if(input.parcelId!=='488278'||input.revision!=='7328defd'||input.departures.length!==2||input.frontage.length<2)return null;
  const fromCivil=(p:Pt)=>input.frame.toFeet(capture.fromFeet(ground(p)));
  const toCivil=(p:Pt)=>civil(capture.toFeet(input.frame.fromFeet(p)));
  const west=input.departures[0]!,east=input.departures[1]!;
  const w=toCivil(west.door),e=toCivil(east.door);
  if(len(w,localWestThreshold)>.35||len(e,localEastThreshold)>.35)return null;
  const design=[
    {id:west.id,label:'West exit',nodes:[
      {point:w,elevationFt:ffe},station(-179.96,w[1],ffe),station(-179.96,-38.89,ffe),
      station(-180,-74,501.40),station(-180,-80,501.31),station(-184.8,-80,501.31),
      station(-206.55,-80,500.34),station(-209.05,-80,500.34),station(-209.05,-82.5,500.34),
      station(-209.05,-90.40,500.00),
    ],crossing:westCrossing,curbWork:westCurbWork,centerlineId:15190},
    {id:east.id,label:'East exit',nodes:[
      {point:e,elevationFt:ffe},station(-51.5,e[1],ffe),station(-51.5,-28.4,ffe),
      station(-51.5,-72,503.36),station(-51.5,-90.78,503.67),
    ],crossing:null,curbWork:null,centerlineId:7710},
  ];
  const routes=design.map(route=>{
    const path=route.nodes.map(x=>fromCivil(x.point));
    const crossing=route.crossing?.map(fromCivil)??null;
    const curbWork=route.curbWork?.map(fromCivil)??null;
    const issues=new Set<string>();
    let maxRunningPct=0,totalFt=0,drivesEncountered=false;
    const maxProposedCrossPct=1; // nominal paving section, not observed or surveyed
    const displacedDrive=(p:Pt)=>!!crossing&&pointInPolygon(p[0],p[1],[crossing])
      ||!!curbWork&&pointInPolygon(p[0],p[1],[curbWork]);
    for(let i=1;i<path.length;i++){
      const a=path[i-1]!,b=path[i]!,d=len(a,b),count=Math.ceil(d*5);
      if(d<.01){issues.add('Coincident grading stations');continue;}
      totalFt+=d;
      maxRunningPct=Math.max(maxRunningPct,100*Math.abs(route.nodes[i]!.elevationFt-route.nodes[i-1]!.elevationFt)/d);
      const nx=(a[1]-b[1])/d*clearWidthFt/2,ny=(b[0]-a[0])/d*clearWidthFt/2;
      for(let j=0;j<=count;j++){
        const p=at(a,b,j/count);
        for(const [x,y] of [[p[0],p[1]],[p[0]+nx,p[1]+ny],[p[0]-nx,p[1]-ny]] as Pt[]){
          const sample:Pt=[x,y];
          if((i>1||j>1)&&includes(input.footprintsAndParking,sample))issues.add('Proposed clear width intersects a building or parking');
          if((i<path.length-1||j<count-2)&&!includes(input.parcel,sample))issues.add('Proposed clear width leaves the parcel before its street tie');
          if(includes(input.drives,sample)){
            drivesEncountered=true;
            if(!displacedDrive(sample))issues.add('Drive overlap outside the proposed crossing and curb work');
          }
        }
      }
    }
    if(maxRunningPct>5||maxProposedCrossPct>100/48)issues.add('Proposed walking-surface slope exceeds screening limits');
    if(frontageGap(path.at(-1)!,input.frontage)>.3)issues.add('Street tie is not on the captured frontage');
    if(crossing&&!drivesEncountered)issues.add('Proposed crossing does not meet the captured driveway');
    // The archived tie points match the edge facing 17th Ave N north of
    // Meharry Blvd (Metro centerline records 15190 and 7710). A nearby
    // mapped street does not verify the sidewalk, access rights, or grades.
    const mappedStreetTie={street:'17th Avenue North',centerlineId:route.centerlineId,publicWayVerified:false as const};
    return {id:route.id,label:route.label,path,crossing,curbWork,clearWidthFt,totalFt,maxRunningPct,maxProposedCrossPct,mappedStreetTie,
      stations:route.nodes.map((n,i)=>({at:path[i]!,elevationFt:n.elevationFt})),issues:[...issues]};
  });
  return {
    id:'meharry-35-unit-graded-discharge-v1',
    sourceRevision:input.revision,ffe,routes,
    // Outdoor design proposals and DEM-based tie estimates cannot establish
    // actual public-way, crossing, civil, rated-stair or accessibility evidence.
    verified:false as const,
    remaining:['Model both sidewalk tie-ins to 17th Avenue North from the standard parcel terrain and frontage; keep unknown connections unverified',
      'Design curb, vehicle profiles, crossing visibility and drainage',
      'Resolve west cut/east fill, retaining and foundation transitions','Verify rated stair continuity and accessible means of egress'],
  };
}
