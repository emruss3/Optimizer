import { DEFAULT_INTERIOR_RULES } from '../../../components/site-planner/interiorRules';
import { describe, expect, it } from 'vitest';
import { apartmentFloorplateBrief } from './apartmentFloorplateBrief';
import type { SolverBrief } from './plannerContext';
import { computeFloorplate } from '../../../components/site-planner/unitLayout';
import { fitStudyUnit } from '../render3d/unitStudy';
import type { Pt } from '../scene/frame';

const selected={contextId:'selected',brief:{parcel_ogc_fid:488614,typology:'multifamily',unit_program:{
  corridor_clear_ft:5.75,core:{width_ft:12,length_ft:25,max_spacing_ft:250},
}} as SolverBrief};

describe('compiled apartment floorplate allowances',()=>{
  it('only reads the snapshot attached to this scheme and parcel',()=>{
    expect(apartmentFloorplateBrief(selected,'selected',488614)).toEqual({
      contextId:'selected',corridorFt:5.75,coreWidthFt:12,coreLengthFt:25,rules:DEFAULT_INTERIOR_RULES,
    });
    expect(apartmentFloorplateBrief(selected,'other-scheme',488614)).toBeNull();
    expect(apartmentFloorplateBrief(selected,'selected',469303)).toBeNull();
    expect(apartmentFloorplateBrief(selected,null,488614)).toBeNull();
    expect(apartmentFloorplateBrief({...selected,brief:{...selected.brief,unit_program:{corridor_clear_ft:-1}}},'selected',488614)).toBeNull();
  });

  it('uses the same hall dimensions for the unit banks, reservations and room-fit check',()=>{
    const brief=apartmentFloorplateBrief(selected,'selected',488614)!;
    const footprint=[[0,0],[125,0],[125,19.5],[0,19.5],[0,0]];
    const plate=computeFloorplate(footprint,[{type:'1br',count:150,avgSqft:720}],5,[],brief);
    const feet=([x,y]:number[]):Pt=>[x!/.3048,y!/.3048];
    const corridor=plate.corridors.map(([a,b]):[Pt,Pt]=>[feet(a),feet(b)]);
    const hallY=corridor[0]![0][1];
    const unit=plate.units[0]!;
    expect(Math.min(...unit.ring.map(p=>Math.abs(feet(p)[1]-hallY)))).toBeCloseTo(5.75/2,6);
    expect(fitStudyUnit(unit.type,unit.ring.map(feet),corridor,[[footprint.map(feet)]],brief.corridorFt).fit).not.toBeNull();
    const stairs=plate.cores.filter(c=>c.kind==='stair');
    expect(stairs).toHaveLength(2);
    expect(plate.cores.filter(c=>c.kind==='elevator-bank')).toHaveLength(1);
    for(const s of stairs){
      const xs=s.ring.map(p=>feet(p)[0]);
      expect(Math.max(...xs)-Math.min(...xs)).toBeCloseTo(12,6);
    }
  });
});
