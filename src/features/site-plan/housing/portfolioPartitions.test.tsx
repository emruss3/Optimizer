import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import PortfolioPlanDiagram from './PortfolioPlanDiagram';
import { PORTFOLIO_FLOOR_PLANS, type StudyFloor } from './portfolioFloorPlans';
import { portfolioPartitions, privateRoomReturns } from './portfolioPartitions';

const publicAndPrivate: StudyFloor = {
  label:'Main', shell:[[0,0,30,10]], openings:[],
  rooms:[['Kitchen',[0,0,10,10],'day'],['Dining',[10,0,20,10],'day'],['Bedroom',[20,0,30,10],'sleep']],
  links:[['Kitchen','Dining'],['Bedroom','Dining']],
  openConnections:[['Kitchen','Dining']],
};
describe('physical walls in portfolio plan views',()=>{
  it('omits the full kitchen/dining boundary and cuts only a door in the bedroom wall',()=>{
    const [open,door]=portfolioPartitions(publicAndPrivate);
    expect(open).toMatchObject({rooms:['Kitchen','Dining'],kind:'open',walls:[]});
    expect(door).toMatchObject({kind:'door', swingBefore:false, opening:{lo:3.5,hi:6.5}, walls:[{lo:0,hi:3.5},{lo:6.5,hi:10}]});
    const {container}=render(<PortfolioPlanDiagram name="Open plan" floor={publicAndPrivate} />);
    expect(container.querySelector('[data-between="Kitchen / Dining"]')).toBeNull();
    expect(container.querySelector('[data-between="Dining / Bedroom"] [aria-label="Hinged door"]')).toBeTruthy();
    const outer=container.querySelector('[aria-label="Exterior walls"]')!;
    expect(outer.querySelectorAll('line')).toHaveLength(4);
  });

  it('keeps shared service walls and supports a cased but not full-width passage',()=>{
    const rooms: StudyFloor['rooms']=[
      ['Kitchen',[0,0,10,10],'day'],['Hall',[10,0,15,10],'circulation'],['Garage',[15,0,23,10],'garage'],
    ];
    const [cased,wall]=portfolioPartitions({rooms,links:[['Kitchen','Hall']]});
    expect(cased).toMatchObject({kind:'cased',opening:{lo:2.875,hi:7.125}});
    expect(wall).toMatchObject({kind:'wall',walls:[{lo:0,hi:10}]});
    expect(portfolioPartitions({rooms,links:[['Kitchen','Hall'],['Hall','Garage']],openConnections:[['Hall','Garage']]})[1]?.kind).toBe('door');
  });

  it('returns a private wall along unlabeled interior, not along the exterior',()=>{
    const floor: StudyFloor={label:'Main',shell:[[0,0,20,10]],rooms:[['Bedroom',[0,0,10,10],'sleep']],openings:[],links:[]};
    expect(privateRoomReturns(floor)).toEqual([{horizontal:false,fixed:10,lo:0,hi:10}]);
    expect(privateRoomReturns(publicAndPrivate)).toEqual([]);
  });

  it.each(Object.entries(PORTFOLIO_FLOOR_PLANS))('draws the intended open zones in %s without affecting enclosed rooms',(_,study)=>{
    let total=0;
    for (const floor of study!.floors) {
      const {container, unmount}=render(<PortfolioPlanDiagram name="Home" floor={floor} />);
      const parts=portfolioPartitions(floor);
      const declared=floor.openConnections ?? [];
      total+=declared.length;
      expect(parts.filter(p=>p.kind==='open')).toHaveLength(declared.length);
      for (const [a,b] of declared) {
        expect(parts.find(p=>(p.rooms.includes(a) && p.rooms.includes(b)))?.walls).toHaveLength(0);
        expect([...container.querySelectorAll('[data-between]')].some(e=>{
          const set=e.getAttribute('data-between')?.split(' / ');
          return set?.includes(a) && set?.includes(b);
        }),`${a} / ${b}`).toBe(false);
      }
      for (const [privateName,,kind] of floor.rooms) {
        if (kind!=='sleep' && kind!=='garage') continue;
        const adjacent=parts.filter(p=>p.rooms.includes(privateName));
        expect(adjacent.length).toBeGreaterThan(0);
        expect(adjacent.every(p=>p.kind==='door' || p.kind==='wall')).toBe(true);
      }
      unmount();
    }
    expect(total).toBeGreaterThan(0);
  });
});
