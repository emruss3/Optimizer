import {describe,expect,it} from 'vitest';
import type {Polygon} from 'geojson';
import {connectedGarageLayout} from './connectedGarageLayout';

const p=(x:number,y:number)=>[-9661500+x,4325350+y];
const rect=(x:number,y:number,w:number,h:number)=>[p(x,y),p(x+w,y),p(x+w,y+h),p(x,y+h),p(x,y)];
const slab=(...coordinates:number[][][]):Polygon=>({type:'Polygon',coordinates});

describe('connected garage layout',()=>{
  it('joins multiple stall rows across a reserved cross aisle without exceeding requested supply',()=>{
    const layout=connectedGarageLayout(slab(rect(0,0,110,75)),290,'P1',0);
    expect(layout.stalls.length).toBeGreaterThan(100);
    const connectors=layout.aisles.filter(a=>a.widthFt===27);
    expect(connectors.length).toBeGreaterThan(0);
    expect(connectors.every(a=>layout.edges.filter(e=>e.includes(a.id)).length===2)).toBe(true);
    const narrow=connectedGarageLayout(slab(rect(0,0,60,18)),100,'small',0);
    expect(narrow.stalls.length).toBeGreaterThan(0);
    const capped=connectedGarageLayout(slab(rect(0,0,110,75)),42,'P1',0);
    expect(capped.stalls.length).toBe(42);
    expect(new Set(capped.stalls.map(s=>s.id)).size).toBe(42);
  });
  it('does not draw a through aisle crossing a void that cuts the entire slab',()=>{
    const layout=connectedGarageLayout(slab(rect(0,0,110,75),rect(40,3,30,69)),600,'B1',-10);
    expect(layout.stalls.length).toBeGreaterThan(0);
    const [left,bottom]=p(40,3);
    const [right,top]=p(70,72);
    expect(layout.stalls.every(s=>s.footprint!.every(([x,y])=>!(x!>left!&&x!<right!&&y!>bottom!&&y!<top!)))).toBe(true);
    expect(layout.aisles.every(a=>{
      const [f,t]=a.centerlineFt;
      if(!f||!t)return false;
      const q={x:(f.x+t.x)/2,y:(f.y+t.y)/2};
      return !(q.x>left!&&q.x<right!&&q.y>bottom!&&q.y<top!);
    })).toBe(true);
  });
});
