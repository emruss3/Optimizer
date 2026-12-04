import type { Pt } from '../scene/frame';
import type { Rect, UnitFit } from './unitStudy';

/**
 * A wide, single-exposure split-bedroom apartment. The service rooms line the
 * corridor side. The foyer opens onto kitchen, dining and daylight directly
 * ahead, with private and shared bedroom access branching left and right.
 * Original proportions, not a trace of a leasing exhibit. The kitchen /
 * shared-room split and corridor-side wet walls were informed by ten recent
 * Nashville and Charlotte leasing plans (see the design notes).
 */
export function fitThreeBedroom(w: number, d: number): UnitFit | null {
  if (w < 49.5 || d < 28.5) return null;
  const p=13.5, r=w-22, middle=(p+r)/2;
  const foyerX=p+11.3, hallFront=9.3, hallBack=13.6, hallY=(hallFront+hallBack)/2;
  const primaryHallStart=4.2;
  const rooms: UnitFit['roomRects']=[];
  const furniture: UnitFit['furniture']=[];
  const partitions: UnitFit['partitions']=[];
  const openings: UnitFit['openings']=[];
  const room=(name:string,kind:UnitFit['roomRects'][number]['kind'],...box:Rect)=>rooms.push({name,kind,box});
  const furnish=(kind:UnitFit['furniture'][number]['kind'],...box:Rect)=>furniture.push({kind,box});
  const hz=(y:number,a:number,b:number)=>{ if(b-a>.001)partitions.push([[a,y],[b,y]]); };
  const vt=(x:number,a:number,b:number)=>{ if(b-a>.001)partitions.push([[x,a],[x,b]]); };
  const door=(a:Pt,b:Pt,swing:NonNullable<UnitFit['openings'][number]['swing']>,kind:'entry'|'interior'='interior',pocket=false)=>openings.push({a,b,kind,swing,...(pocket?{pocket}: {})});
  const wallDoor=(y:number,left:number,right:number,x:number,dir:'up'|'down',width=3,pocket=false)=>{
    hz(y,left,x);hz(y,x+width,right);door([x,y],[x+width,y],dir,'interior',pocket);
  };

  hz(0,0,foyerX-1.5);hz(0,foyerX+1.5,w);vt(0,0,d);vt(w,0,d);
  door([foyerX-1.5,0],[foyerX+1.5,0],'down','entry');
  vt(p,0,hallFront+.5);vt(p,hallFront+3.65,d);
  door([p,hallFront+.5],[p,hallFront+3.65],'left','interior',true);
  vt(r,0,hallFront+.45);vt(r,hallFront+3.85,d);
  // No door leaf at the shared hall opening.

  // Private primary suite.
  const bathEdge=7.7;
  room('En suite','bath',0,0,bathEdge,hallFront);
  room('Walk-in closet','storage',bathEdge,0,p-bathEdge,hallFront);
  room('Suite hall','entry',primaryHallStart,hallFront,p-primaryHallStart,hallBack-hallFront);
  room('Linen','storage',0,hallFront,primaryHallStart,hallBack-hallFront);
  vt(primaryHallStart,hallFront,hallBack);
  furnish('wardrobe',.4,hallFront+.35,1.65,hallBack-hallFront-.7);
  room('Primary bedroom','bed',0,hallBack,p,d-hallBack);
  vt(bathEdge,0,hallFront);
  wallDoor(hallFront,0,bathEdge,4.35,'up');
  wallDoor(hallFront,bathEdge,p,9,'up',3,true);
  wallDoor(hallBack,0,primaryHallStart,2.7,'up',2.8,true);
  wallDoor(hallBack,primaryHallStart,p,p-4.1,'down');
  furnish('shower',.4,.4,3.25,4.6);
  furnish('vanity',.38,5.4,1.85,3.55);
  furnish('wc',5.48,.45,1.48,2.2);
  furnish('wardrobe',bathEdge+.28,.35,1.75,8.5);
  furnish('bed',.55,d-8.65,6.8,6.3);
  furnish('table',.58,d-2.05,1.55,1.45);
  furnish('wardrobe',p-2.1,hallBack+3.55,1.65,4.8);

  // Shared service band and bedroom hall.
  const m=r+8.1, n=m+5.6, split=r+11;
  room('Hall bath','bath',r,0,m-r,hallFront);
  room('Laundry','laundry',m,0,n-m,hallFront);
  room('Utility','storage',n,0,w-n,4.1);
  room('Household storage','storage',n,4.1,w-n,hallFront-4.1);
  wallDoor(4.1,n,w,n+2.5,'up',3,true);
  room('Bedroom hall','entry',r,hallFront,w-r,hallBack-hallFront);
  vt(m,0,hallFront);vt(n,0,hallFront);
  wallDoor(hallFront,r,m,r+4.15,'up');
  wallDoor(hallFront,m,n,m+1.25,'up',3,true);
  wallDoor(hallFront,n,w,n+2.8,'up',3,true);
  furnish('tub',r+.42,.35,2.65,5.1);
  furnish('vanity',r+.4,6.1,1.85,2.7);
  furnish('wc',m-2,.5,1.5,2.2);
  furnish('washer',m+.32,.45,2.33,2.45);
  furnish('washer',m+2.83,.45,2.33,2.45);
  furnish('wardrobe',m+.35,4.1,1.65,3.9);
  furnish('wardrobe',n+.5,.45,w-n-1,1.9);
  furnish('wardrobe',w-2.15,4.4,1.72,4.05);
  furnish('wardrobe',n+.42,4.4,1.35,3.9);

  const bed=(number:number,x:number,right:number)=>{
    room('Bedroom '+number,'bed',x,hallBack+5.2,right-x,d-hallBack-5.2);
    room('', 'entry', x,hallBack,right-x-2.35,5.2);
    wallDoor(hallBack,x,right,x+1.05,'down');
    // Enclosed reach-in with a slider. It shortens the usable bedroom
    // depth at the entry without taking frontage from the sleeping area.
    const closet=right-2.35, closetEnd=hallBack+5.2;
    room('Closet','storage',closet,hallBack,right-closet,5.2);
    vt(closet,hallBack,hallBack+.6);vt(closet,closetEnd-.55,closetEnd);
    door([closet,hallBack+.6],[closet,closetEnd-.55],'left','interior',true);
    hz(closetEnd,closet,right);
    furnish('wardrobe',right-1.1,hallBack+.28,.85,4.64);
    furnish('bed',x+.56,d-7.65,6.65,5);
    furnish('table',x+.58,d-2.25,1.4,1.35);
  };
  bed(2,r,split);bed(3,split,w);vt(split,hallBack,d);

  // Central living zone. The island is sized around actual walk space:
  // 3.55 ft on the working side and at least 4.85 ft on the entry side.
  room('Kitchen','kitchen',p,0,10.05,9.5);
  room('Foyer','entry',p+10.05,0,r-p-10.05,9.5);
  room('Dining','living',p,9.5,r-p,9.5);
  room('Living','living',p,19,r-p,d-19);
  furnish('fridge',p+.3,.38,2.2,2.8);
  furnish('kitchen',p+.3,3.18,2.2,2.26);
  furnish('range',p+.3,5.44,2.2,2.45);
  furnish('wardrobe',p+.3,7.89,2.2,1.5); // kitchen pantry cabinet
  furnish('kitchen',p+6.05,2,3,6.1);
  furnish('sink',p+6.42,4.3,1.65,1.78);
  furnish('chair',p+9.17,4.05,1.3,1.3);
  furnish('chair',p+9.17,6.5,1.3,1.3);
  furnish('wardrobe',r-1.72,.35,1.4,4.35);
  furnish('table',middle-1.8,13.45,3.6,4.4);
  furnish('chair',middle-.65,12.04,1.3,1.25);
  furnish('chair',middle-.65,18,1.3,1.25);
  furnish('chair',middle-3.22,15.05,1.26,1.32);
  furnish('chair',middle+1.96,15.05,1.26,1.32);
  furnish('sofa',p+.55,d-8.65,2.65,7.2);
  furnish('table',p+4.35,d-7.7,2.15,3.35);
  furnish('wardrobe',r-1.7,d-8.2,1.28,6);
  furnish('chair',p+6.7,d-2.85,2.6,2.38);
  const windows: Array<[Pt,Pt]>=[[[2.3,d],[11.2,d]],[[p+2,d],[r-2,d]],[[r+2,d],[split-2,d]],[[split+2,d],[w-2,d]]];
  return {width:w,depth:d,facadeInsetFt:0,entry:[foyerX,0],outside:[[0,d],[w,d]],roomRects:rooms,partitions,openings,furniture,windows,
    path:[[foyerX,0],[p+12,8.8],[p+12,hallY],[r-2.45,hallY],[r-2.45,21.1]],
    branches:[[[p+12,hallY],[p,hallY],[p-2.6,hallY],[p-2.6,hallBack+.7]],[[p+12,hallY],[r,hallY],[w-3.9,hallY]]]};
}
