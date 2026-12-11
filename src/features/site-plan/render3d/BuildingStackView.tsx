import { meharryGradedDischarge } from './meharryGradedDischarge';
import { modelSiteDischarge } from './siteDischargeStudy';
import { dischargeProfileStudy } from './dischargeProfileStudy';
import { priceFrontageStudy } from '../api/frontageStudyPricing';
import type { Financials } from '../api/planFinancials';
import type { SectionGround } from '../scene/sheetSvg';
import { pointInPolygon } from '../scene/frame';
import { apartmentFloorArea, reconcileApartmentGross } from './apartmentFloorArea';
import { apartmentStudyEgress } from './apartmentStudyEgress';
import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import './buildingStackView.css';
import type { Element, SiteMetrics } from '../../../engine/types';
import type { DrawingScene, ScenePolygons } from '../scene/types';
import type { Pt } from '../scene/frame';
import { buildingLevels, buildStackParking, garageOverlaidBy, parkingStackLevel, type StackLevel } from './buildingStack';
import { reviewLevelData, type GarageReviewModel } from './garageReview';
import { makeGroundFloorStudy, makeUnitStudy, leasingBuildingId, residentialStoryCount, scheduledHomes, RESIDENT_ROOMS } from './unitStudy';
import { circulationDrawn } from './verticalCirculation';
import { rectangularApartmentSchedule } from './rectangularApartmentSchedule';
import { ordinaryIbc2024ReturnStair } from './multifamilyFloorRoutes';
import { compactApartmentRecoveryStudy, compactApartmentStudy } from './compactApartmentStudy';
import { apartmentWindowElevations, floorWindowSpans } from './apartmentWindowElevation';
import { DimensionedUnitPlan } from './UnitStudyView';
import { feetAndInches } from '../ui/plainWords';

const ink = '#274039';
const button = 'bs-btn';
const defaultGap = 28;
type Project = (p: Pt) => Pt;
const path = (rings: Pt[][], project: Project) => rings.map(r => r.length ? 'M'+r.map(p => project(p).join(',')).join('L')+'Z' : '').join('');
const coreInk = '#5b3380';
const coreCaption = (kind: 'stair'|'elevator'|undefined) => kind==='stair'?'Stair':kind==='elevator'?'Elevator':'Core';
const ringCenter = (r: Pt[]): Pt => {const b=bounds(r); return [b.x+b.w/2,b.y+b.h/2];};
const SERVICE_SHORT: Record<string,string> = {'Trash / recycling':'Trash','Electrical / telecom':'Elec.','Mechanical':'Mech.','Resident storage':'Storage','Bike storage':'Bikes','Resident amenity':'Amenity','Lobby / mail':'Lobby','Lobby / leasing office':'Leasing','Leasing office':'Leasing','Lobby / mail / mechanical':'Lobby + mech.','Shaft / chase':'Shaft'};
const shortService = (name?: string) => (name && SERVICE_SHORT[name]) ?? name ?? 'Service';
const points = (pts: Pt[], project: Project) => pts.map(p => project(p).join(',')).join(' ');
const bearing = 25*Math.PI/180;
const east = Math.cos(bearing), north = Math.sin(bearing);
const area = (polygons: ScenePolygons, project: Project) => polygons.map(poly => path(poly,project)).join('');
function bounds(pts: Pt[]) {
  if (!pts.length) return {x:0,y:0,w:100,h:100};
  const x = Math.min(...pts.map(p=>p[0])), y=Math.min(...pts.map(p=>p[1]));
  return {x,y,w:Math.max(1, Math.max(...pts.map(p=>p[0]))-x),h:Math.max(1,Math.max(...pts.map(p=>p[1]))-y)};
}
function boxFor(pts: Pt[]) {
  const {x,y,w,h}=bounds(pts), pad=Math.max(w,h)*.065+4;
  return [x-pad,y-pad,w+2*pad,h+2*pad].join(' ');
}
function count(n: number|null) { return n == null ? 'Not evaluated' : n.toLocaleString(); }

interface Props {
  scene: DrawingScene;
  elements: Element[];
  metrics: SiteMetrics | null;
  parcelRing: number[][] | null;
  frontageLine: number[][] | null;
  selectedId?: string | null | undefined;
  title: string;
  onClose: () => void;
  reviewModel?: GarageReviewModel;
  parkingFloorId?: string | null;
  onParkingFloorChange?: (id:string)=>void;
  onShowIn3D?: (id:string)=>void;
  readEgressGround?: (()=>Promise<SectionGround|null>) | undefined;
  surfaceParkingRatio?: number | null;
}
export default function BuildingStackView({scene,elements,metrics,parcelRing,frontageLine,selectedId,title,onClose,reviewModel,parkingFloorId,onParkingFloorChange,onShowIn3D,readEgressGround,surfaceParkingRatio}: Props) {
  const {supply, garages} = useMemo(() => reviewModel??buildStackParking(scene,elements,metrics,parcelRing,frontageLine),[reviewModel,scene,elements,metrics,parcelRing,frontageLine]);
  const buildings = useMemo(() => scene.buildings.filter(b=>b.use==='apartments'),[scene.buildings]);
  const [id,setId]=useState(selectedId);
  const [floor,setFloor]=useState<string|null>(parkingFloorId??null);
  const [tab,setTab]=useState<'stack'|'plan'|'section'>(parkingFloorId?'plan':'stack');
  const [gap,setGap]=useState(defaultGap);
  const [compareCompact,setCompareCompact]=useState(false);
  const [tryWrap,setTryWrap]=useState(false);
  const [tryRecovery,setTryRecovery]=useState(false);
  const [tryFrontage,setTryFrontage]=useState(false);
  const [showDoorRoutes,setShowDoorRoutes]=useState(false);
  const [showSiteRoutes,setShowSiteRoutes]=useState(false);
  const [egressGround,setEgressGround]=useState<{status:'loading'|'done';data:SectionGround|null}|null>(null);
  const [showFacade,setShowFacade]=useState(false);
  const [unit,setUnit]=useState<number|null>(null);
  const [stall,setStall]=useState<string|null>(null);
  const [routes,setRoutes]=useState(false);
  const [walk,setWalk]=useState(false);
  const [largePlan,setLargePlan]=useState(false);
  const [planShare,setPlanShare]=useState(46);
  const [arrivalRoute,setArrivalRoute]=useState<string|null>(null);
  const [tightPlan,setTightPlan]=useState(false);
  const [isolate,setIsolate]=useState(false);
  const [facing,setFacing]=useState(1);
  const dialog=useRef<HTMLDialogElement>(null);
  const figure=useRef<SVGSVGElement>(null);
  const stackFigure=useRef<SVGSVGElement>(null);
  const unitFigure=useRef<HTMLDivElement>(null);
  const floorButtons=useRef(new Map<string,HTMLButtonElement>());
  const titleId=useId();
  useEffect(()=>{const el=dialog.current; el?.showModal(); return ()=>{if(el?.open)el.close();};},[]);
  const building=buildings.find(b=>b.id===id)??buildings[0];
  const garage=building && garageOverlaidBy(building,garages);
  const levels=useMemo(()=>building ? buildingLevels(building,garage||null) : [],[building,garage]);
  const separate=useMemo(()=>garages.filter(g=>g!==garage).flatMap(g=>g.facility.levels.map(l=>parkingStackLevel(g,l,'Separate garage · '))),[garages,garage]);
  const groups=[
    {label:'Apartments',levels:levels.filter(l=>l.kind==='housing').reverse()},
    {label:'Parking · building',levels:levels.filter(l=>l.kind==='parking').reverse()},
    {label:'Parking · separate garage',levels:separate},
  ].filter(g=>g.levels.length);
  const listed=groups.flatMap(g=>g.levels);
  const firstEntry=[...levels,...separate].find(l=>l.garage?.facility.levels.some(p=>p.id===l.id&&(p.streetEntry??p.index===1)));
  const level=listed.find(l=>l.id===floor)??firstEntry??levels.find(l=>l.kind==='housing')??listed[0];
  const typicalPlate=useMemo(()=>building ? makeUnitStudy(building):null,[building]);
  // the ground floor holds the lobby, and in one building the leasing office and the resident amenity (owner, 12-08)
  const groundPlate=useMemo(()=>building ? makeGroundFloorStudy(building,{leasing:leasingBuildingId(scene.buildings)===building.id,siteHomes:scheduledHomes(scene.buildings)}):null,[building,scene.buildings]);
  const canStudyCompact=!!building?.unitMix?.length&&building.floors.value===4&&building.parkingLevels===0&&!garage;
  const recovery=useMemo(()=>building&&compareCompact&&canStudyCompact&&tryRecovery
    ? compactApartmentRecoveryStudy(building,scene.identity.planRevision):null,[building,compareCompact,canStudyCompact,tryRecovery,scene.identity.planRevision]);
  const originalCompact=useMemo(()=>building&&compareCompact&&canStudyCompact ? compactApartmentStudy(building,tryWrap):null,[building,compareCompact,canStudyCompact,tryWrap]);
  const compact=tryRecovery?recovery?.study??null:originalCompact;
  const canStudyFrontage=!!building?.unitMix?.length&&building.floors.value===5&&building.parkingLevels===0&&!garage;
  const frontageStudy=useMemo(()=>building&&tryFrontage&&canStudyFrontage ? rectangularApartmentSchedule(building,{
    parentRevision:scene.identity.planRevision,stair:ordinaryIbc2024ReturnStair,lobbyWidthFt:16,maxHomesPerFloor:14,
  }):null,[building,tryFrontage,canStudyFrontage,scene.identity.planRevision]);
  const studyFloors=frontageStudy?.floors??compact?.floors;
  const siteDraft=frontageStudy?.routes??recovery?.study.doorRoutes;
  const residentialIndex=levels.filter(l=>l.kind==='housing').indexOf(level!);
  const plate=studyFloors?.[residentialIndex]??(residentialIndex===0?groundPlate:typicalPlate);
  const draftedRoutes=frontageStudy?.routes[residentialIndex]??compact?.doorRoutes[residentialIndex];
  const interiorRoutes=useMemo(()=>showDoorRoutes&&siteDraft?siteDraft.map(f=>f?.checkUnitTravel()??null):[],
    [showDoorRoutes,siteDraft]);
  useEffect(()=>{
    if(!showSiteRoutes||!siteDraft)return;
    let current=true;
    setEgressGround({status:'loading',data:null});
    (readEgressGround?.()??Promise.resolve(null)).then(data=>{
      if(current)setEgressGround({status:'done',data});
    },()=>{if(current)setEgressGround({status:'done',data:null});});
    return ()=>{current=false;};
  },[showSiteRoutes,siteDraft,readEgressGround]);
  const siteDischarge=useMemo(()=>{
    if(!siteDraft||!building||!showSiteRoutes||!reviewModel?.frontageLine||reviewModel.frontageSource!=='mapped')return null;
    const departures=siteDraft[0]?.stairDoors.flatMap(d=>d.exterior?[d.exterior]:[])??[];
    if(departures.length!==2)return null;
    const obstacles=scene.features.filter(f=>f.role==='building'||f.role==='parking'||
      /wetland|floodway|retaining wall|no.build/i.test(f.name)).flatMap(f=>f.polygons);
    const drives=scene.features.filter(f=>f.role==='drive').flatMap(f=>f.polygons);
    const input={parcel:scene.parcel?.polygons??[],obstacles:[...obstacles,...drives],
      frontage:reviewModel.frontageLine.map(p=>scene.frame.toFeet(p)),departures,
      ground:egressGround?.data??null,buildingId:building.id};
    const study=modelSiteDischarge(input);
    if(!study)return null;
    // Show a design clue when the strict route is blocked. Only flag this
    // alternative when it actually crosses a recorded drive. It cannot pass.
    const alternate=study.routes.some(r=>!r.path.length)&&drives.length?modelSiteDischarge({...input,obstacles}):null;
    const authored=recovery?meharryGradedDischarge({parcelId:scene.identity.parcelId,revision:scene.identity.planRevision,
      frame:scene.frame,parcel:input.parcel,frontage:input.frontage,footprintsAndParking:obstacles,drives,departures}):null;
    const crossingCandidates=(alternate?.routes??[]).filter((r,i)=>
      !study.routes[i]?.path.length&&r.stations.some(({at:[x,y]})=>drives.some(poly=>pointInPolygon(x,y,poly))));
    const aligned=frontageStudy&&crossingCandidates.length?modelSiteDischarge({...input,obstacles,crossingPavement:drives}):null;
    const frontageProfile=frontageStudy?dischargeProfileStudy({...input,obstacles,drives,
      walks:study.routes.map(r=>({id:r.id,path:r.path.length?r.path:aligned?.routes.find(c=>c.id===r.id)?.path??[],
        allowCrossing:!r.path.length&&crossingCandidates.some(c=>c.id===r.id)})),
    }):null;
    return {...study,authored,crossingCandidates,frontageProfile};
  },[siteDraft,recovery,frontageStudy,building,showSiteRoutes,reviewModel,scene,egressGround]);
  const [studyPrice,setStudyPrice]=useState<{ studyKey:string; value:Financials|null }|null>(null);
  const priceRequest=useRef(0);
  useEffect(()=>()=>{priceRequest.current++;},[]);
  const profile=siteDischarge?.frontageProfile;
  const studyStalls=metrics?.stallsEligibleSurface??null;
  const studyTarget=frontageStudy&&surfaceParkingRatio!=null&&surfaceParkingRatio>0
    ?Math.ceil(frontageStudy.modeledHomes*surfaceParkingRatio):null;
  const canPrice=frontageStudy&&profile?.commonFloorFt!=null&&profile.routes.every(r=>r.terrainComplete&&!r.issues.length)
    &&frontageStudy.gross.status==='within-tolerance'&&frontageStudy.floorAreas.every(a=>a&&!a.issues.length)
    &&frontageStudy.units.every(u=>u.fitted)&&!frontageStudy.unresolvedOpenings.length
    &&studyStalls!=null&&studyTarget!=null&&studyStalls>=studyTarget;
  const studyKey=canPrice?JSON.stringify([frontageStudy.studyId,studyStalls,studyTarget,profile.commonFloorFt,
    profile.routes.map(r=>[r.lengthFt,r.tieFt])]):null;
  const currentStudyPrice=studyKey&&studyPrice?.studyKey===studyKey?studyPrice:null;
  const priceStudy=async()=>{
    if(!studyKey||!frontageStudy||studyStalls==null||studyTarget==null)return;
    const call=++priceRequest.current;
    setStudyPrice({studyKey,value:null});
    const units=frontageStudy.units.reduce<Record<string,number>>((m,u)=>(m[u.type]=(m[u.type]??0)+1,m),{});
    const value=await priceFrontageStudy({fid:Number(scene.identity.parcelId),studyId:frontageStudy.studyId,
      sourceRevision:frontageStudy.parentRevision,grossSf:frontageStudy.gross.modeledSf,stories:frontageStudy.floors.length,
      units,stalls:studyStalls,parkingTarget:studyTarget}).catch(()=>({available:false,reason:'Study pricing could not complete.'} as const));
    if(call===priceRequest.current)setStudyPrice({studyKey,value});
  };
  const [showAreaLedger,setShowAreaLedger]=useState(false);
  const floorAreas=useMemo(()=>{
    if(!showAreaLedger||!building)return [];
    const housing=levels.filter(l=>l.kind==='housing');
    return housing.map((l,i)=>{
      const floor=studyFloors?.[i]??typicalPlate;
      return floor?apartmentFloorArea(floor,l.id):null;
    });
  },[showAreaLedger,building,levels,studyFloors,typicalPlate]);
  const floorAreaLedger=floorAreas[residentialIndex];
  const grossCheck=building&&building.parkingLevels===0&&floorAreaLedger
    ? reconcileApartmentGross(floorAreas,building.grossSqFt?.value??null,building.floors.value):null;
  const geometryEgress=useMemo(()=>compact?.egress[residentialIndex]??(plate?apartmentStudyEgress(plate):null),[compact,plate,residentialIndex]);
  const studyDrawing=!!studyFloors&&level?.kind==='housing';
  const apertures=useMemo(()=>plate&&studyDrawing?floorWindowSpans(plate):[],[plate,studyDrawing]);
  const elevations=useMemo(()=>showFacade&&studyFloors?apartmentWindowElevations(studyFloors):[],[showFacade,studyFloors]);
  const pick=(l:StackLevel)=>{setFloor(l.id);setUnit(null);setStall(null);setArrivalRoute(null);if(l.kind==='parking')onParkingFloorChange?.(l.id);};
  function floorKeys(event:KeyboardEvent<HTMLButtonElement>,id:string){
    const i=listed.findIndex(l=>l.id===id);
    const next=event.key==='ArrowDown'?Math.min(i+1,listed.length-1):event.key==='ArrowUp'?Math.max(0,i-1):event.key==='Home'?0:event.key==='End'?listed.length-1:-1;
    const l=listed[next];
    if(!l)return;
    event.preventDefault();pick(l);floorButtons.current.get(l.id)?.focus();
  }
  const fit=plate?.units.find(u=>u.key===unit)?.fit;
  // what this floor draws for stairs and elevator, said as drawn (owner, 12-11: "You have to have vertical circulation"),
  // and, where the engine's code program counted another building, that the plates drew the rulebook's for this one
  const circulationNote=plate?(()=>{
    const stairs=plate.coreKinds.filter(k=>k==='stair').length, banks=plate.coreKinds.filter(k=>k==='elevator-bank').length;
    const drawn=!stairs&&!banks?(building&&residentialStoryCount(building)>1?'No stair or elevator is drawn on this floor.':'No stair or elevator: one story, the exits are doors at grade.')
      :`This floor draws ${circulationDrawn({stairs,elevatorBanks:banks})} (concept cores, sized to the rulebook).`;
    return building?.buildingCode?.source==='rulebook'&&building.buildingCode.finding?`${drawn} ${building.buildingCode.finding}`:drawn;
  })():'';
  const facility=level?.garage?.facility;
  const parkingLevel=facility?.levels.find(l=>l.id===level?.id);
  const stalls=facility?.stalls.filter(s=>s.levelId===level?.id&&!!s.footprint)??[];
  const parkingDetails=facility&&parkingLevel&&level?.garage?reviewLevelData({facility,level:parkingLevel,garageId:level.garage.feature.id,residentRoutes:level.garage.residentRoutes[parkingLevel.id]??[]}):null;
  const arrivals=level?.kind==='housing'?garages.flatMap(g=>Object.values(g.residentRoutes).flat())
    .filter(r=>r.arrival?.buildingId===building?.id&&r.arrival?.levelId===level.id):[];
  const arrivalDetails=arrivals.find(r=>r.id===arrivalRoute)??arrivals.find(r=>r.complete)??arrivals[0];
  const activeTransfer=arrivalDetails??parkingDetails?.residentRoute;
  const transferPoints=activeTransfer?.segments.find(s=>s.kind==='core transfer')?.points;
  const selectedStall=stalls.find(s=>s.id===stall);
  const parkingCountLine=parkingLevel&&!facility?.schematic ? [
    parkingLevel.slab&&(stalls.length>0||parkingLevel.candidateStalls!=null)?`${stalls.length} stalls drawn`:'Stall geometry not modeled',
    parkingLevel.candidateStalls!=null?` (the engine planned ${parkingLevel.candidateStalls} on this level)`:'',
    ' · Concept layout',
  ] as const : null;
  const xy=(p:{x:number;y:number})=>scene.frame.toFeet([p.x,p.y]);

  const siteFeatures=scene.features.filter(f=>['street','drive','parking'].includes(f.role) && f.styleRole!=='garage');
  const parcel=scene.parcel?.polygons??[];
  const site=parcel.length ? parcel : (building?.polygons ?? level?.polygons ?? []);
  const siteBounds=bounds(site.flat(2));
  // Road context is frequently citywide. Retain the nearby portions and clip
  // in SVG instead of zooming out to the end of every street.
  const margin=Math.max(siteBounds.w,siteBounds.h)*.22+35;
  const frontage=(reviewModel?reviewModel.frontageLine:frontageLine)?.map(p=>scene.frame.toFeet(p))??[];
  const roads=scene.context.roads.flatMap((r)=>r.path.slice(1).flatMap((b,i)=>{
    const a=r.path[i]!;
    const inside = ([x,y]:Pt)=>x>=siteBounds.x-margin&&x<=siteBounds.x+siteBounds.w+margin&&y>=siteBounds.y-margin&&y<=siteBounds.y+siteBounds.h+margin;
    const mid:Pt=[(a[0]+b[0])/2,(a[1]+b[1])/2];
    return inside(a)||inside(b)||inside(mid) ? [{a,b,name:r.name}] : [];
  }));
  // A lateral, orthographic viewpoint keeps verticals straight and makes
  // the depth of a slab visible without suggesting perspective distortion.
  const planProject:Project=([x,y])=>[facing*(east*x-north*y),facing*(-north*x-east*y)];
  const iso=(z:number):Project=>(p)=>{const [x,y]=planProject(p);return [x,y*.55-z];};
  const parkingDeck=(l:StackLevel)=>l.garage?.facility.levels.find(d=>d.id===l.id);
  const shortLabel=(l:StackLevel)=>l.label.replace('Separate garage · ','');
  const slabAccent=level?.kind==='parking'?'#12655d':'#8a531c';
  const plateCirculation=(project:Project, showLabels:boolean)=><g data-testid={showLabels?'residential-circulation-plan':undefined} pointerEvents="none">
    {plate?.corridors.map((c,i)=><g key={i}><polyline points={points(c,project)} stroke="#b5c6d0" strokeWidth={plate?.corridorFt} fill="none"/>
      <polyline points={points(c,project)} stroke="#edf3f6" strokeWidth=".65" strokeDasharray="3 2" fill="none"/></g>)}
    {plate?.services.map((ring,i)=>{
      const [x,y]=project(ringCenter(ring));
      return <g key={i} data-testid={showLabels?"interior-service-space":undefined}>
        <path d={path([ring],project)} fill={RESIDENT_ROOMS.has(plate.serviceNames[i]??'')?'#cfe3d3':'#c4cbd3'} stroke={RESIDENT_ROOMS.has(plate.serviceNames[i]??'')?'#3f6b4c':'#526276'} strokeWidth=".9"/>
        {showLabels&&<text x={x} y={y+1.4} textAnchor="middle" fontSize="3.6" fontWeight="700" fill={RESIDENT_ROOMS.has(plate.serviceNames[i]??'')?'#2c4d36':'#34445b'}>{shortService(plate.serviceNames[i])}</text>}
        <title>{plate.serviceNames[i]??'Service'} · {RESIDENT_ROOMS.has(plate.serviceNames[i]??'')?'resident space on the ground floor, in place of homes':'back-of-house room off the corridor'}</title>
      </g>;
    })}
    {plate?.cores.map((ring,i)=>{
      const elevator=plate.coreKinds[i]==='elevator-bank';
      const [x,y]=project(ringCenter(ring));
      return <g key={i} data-core-kind={plate.coreKinds[i]}>
        <path d={path([ring],project)} fill={elevator?'#c4cee8':'#d9c6e9'} stroke={coreInk} strokeWidth="1.1" strokeDasharray="3 1.5"/>
        {showLabels&&<text x={x} y={y+1.4} textAnchor="middle" fontSize="4.7" fontWeight="700" fill={coreInk}>{elevator?'Elevators':'Stair'}</text>}
        <title>{elevator?'Grouped elevator bank':'Stair'} reservation · configuration unverified</title>
      </g>;
    })}
  </g>;
  const transferMark=(project:Project, i:number)=>{
    const p=transferPoints?.[i];
    if(!p)return null;
    const [x,y]=project(xy(p));
    return <g data-testid="recorded-core-landing" pointerEvents="none">
      {activeTransfer?.coreFootprint&&<path d={path(activeTransfer.coreFootprint.coordinates.map(r=>r.map(scene.frame.toFeet)),project)}
        fill="#c3a1dd" fillRule="evenodd" fillOpacity=".75" stroke={coreInk} strokeWidth="1.2"/>}
      <rect x={x-3} y={y-3} width="6" height="6" rx="1" fill={coreInk} stroke="white" strokeWidth=".8"/>
      <text x={x+5} y={y-4} fontSize="5.7" fontWeight="700" fill={coreInk} stroke="#fcfbf9" strokeWidth="1.8" paintOrder="stroke">{coreCaption(activeTransfer?.coreKind)} landing</text>
    </g>;
  };
  const renderSite=(project:Project)=><g>
    <path d={area(parcel,project)} fill="#eeeee4" stroke="#889d89" strokeWidth=".8"/>
    {roads.map(({a,b},i)=><polyline key={i} points={points([a,b],project)} stroke="#c0c8c3" strokeWidth="8"/>)}
    {!!frontage.length&&<polyline points={points(frontage,project)} stroke="#788f81" strokeDasharray="4 2" fill="none"/>}
    {siteFeatures.map(f=><path key={f.id} d={area(f.polygons,project)} fillRule="evenodd" fill={f.role==='parking'?'#b9d6ca':'#d5dad4'} stroke="#a0ada3" strokeWidth=".6"/>)}
    {scene.buildings.filter(b=>b.id!==building?.id).map(b=><path key={b.id} d={area(b.polygons,project)} fillRule="evenodd" fill="#d8d4c6" stroke="#a2a69b" strokeWidth=".6"/>)}
    {garages.filter(g=>g!==garage).map(g=><path key={g.feature.id} d={area(g.feature.polygons,project)} fillRule="evenodd" fill="#9bb3b4" stroke="#61777a" strokeWidth=".7"/>)}
    {roads.find(r=>r.name)&&(()=>{const r=roads.find(r=>r.name)!;const p=project(r.a);return <text x={p[0]} y={p[1]-4} fontSize="6" fill={ink}>{r.name}</text>;})()}
  </g>;
  const deck=(l:StackLevel,z:number)=>{
    const hi=level?.id===l.id, proj=iso(z), roof=iso(z-3);
    const supporting=l.kind==='parking';
    const showStalls=hi&&supporting&&(isolate||gap===0);
    return <g key={l.id} data-stack-level={l.id} onClick={()=>pick(l)} className="cursor-pointer" data-selected={hi?"true":"false"} opacity={hi?1:supporting ? .57 : .45}>
      {l.polygons.map(([ring],i)=>ring?.slice(0,-1).map((a,j)=>{
        const b=ring[(j+1)%ring.length]!;
        return <polygon key={i+'-'+j} points={[proj(a),proj(b),roof(b),roof(a)].map(p=>p.join(',')).join(' ')} fill={supporting?'#668689':'#b49a78'}/>;
      }))}
      <path d={area(l.polygons,proj)} fillRule="evenodd" fill={supporting?(hi?'#6ea8a0':'#b0c5c0'):(hi?'#efcea1':'#e7dbc5')} stroke={hi?slabAccent:supporting?'#426260':'#8e7958'} strokeWidth={hi?2.4:1.25}/>
      {hi&&!supporting&&plateCirculation(proj,false)}
      {hi&&!supporting&&plate?.units.map(u=><path key={u.key} d={path([u.ring],proj)} data-selected-unit={u.key===unit?u.key:undefined} fill={u.key===unit?'#eb9c49':'none'} stroke={u.key===unit?'#723f18':'#887a67'} strokeWidth={u.key===unit?1.8:.55}/>)}
      {showStalls&&l.garage?.facility.stalls.filter(s=>s.levelId===l.id&&s.footprint).map(s=><path key={s.id} d={path([s.footprint!.map(p=>scene.frame.toFeet(p))],proj)} fill="#e1edeb" stroke="#6b8b87" strokeWidth=".5"/>)}

    </g>;
  };
  const residentDiagram=(r:NonNullable<NonNullable<typeof parkingDetails>['residentRoute']>, kind:'garage walk'|'residential corridor', project:Project, z:number|null|undefined)=>{
    const gap=r.gap?.at;
    const marker=gap&&z!=null&&Math.abs((gap.zFt??z)-z)<.1?project(xy(gap)):null;
    return <g data-testid="stack-resident-route" pointerEvents="none">
      {r.segments.filter(s=>s.kind===kind).map((s,i)=><polyline key={i} points={points(s.points.map(xy),project)} fill="none" stroke="#8328ab" strokeWidth="2.4"/>)}
      {marker&&<g><circle data-testid="stack-resident-gap" cx={marker[0]} cy={marker[1]} r="3" fill="#fff" stroke="#b72f3e" strokeWidth="1.8"/><title>{r.gap?.reason}</title></g>}
    </g>;
  };
  const parkingPaths=(project:Project)=> {
    if(!facility || !level) return null;
    if(!parkingDetails)return null;
    const {aisles,access,ramps,reservations}=parkingDetails;
    const joins=(a:string,b:string)=>facility.drivingGraph.edges.some(([u,v])=>(u===a&&v===b)||(u===b&&v===a));
    const curb=access.find(a=>a.kind==='curb'&&!a.assumed&&a.atFt);
    const aisle=aisles.find(a=>selectedStall&&joins(a.id,selectedStall.id));
    const portal=aisle&&curb&&access.find(a=>a.kind==='portal'&&joins(curb.id,a.id)&&joins(a.id,aisle.id));
    const snap=(p:Pt,a:Pt,b:Pt):Pt=>{
      const dx=b[0]-a[0],dy=b[1]-a[1], d=dx*dx+dy*dy;
      const t=d?Math.max(0,Math.min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dy)/d)):0;
      return [a[0]+dx*t,a[1]+dy*t];
    };
    const line=aisle?.centerlineFt.map(xy);
    const portalPt=portal?.atFt&&xy(portal.atFt);
    const stallPt=selectedStall?.centroidFt&&xy(selectedStall.centroidFt);
    const highlight=curb?.atFt&&portalPt&&stallPt&&line?.[0]&&line[1]
      ? [xy(curb.atFt),portalPt,snap(portalPt,line[0],line[1]),snap(stallPt,line[0],line[1]),stallPt] : null;
    return <g>
      {aisles.map(a=><g key={a.id}>
        <polyline points={points(a.centerlineFt.map(xy),project)} stroke="#a3bdb7" strokeWidth={a.widthFt??24} fill="none"/>
        <polyline points={points(a.centerlineFt.map(xy),project)} stroke="#edf3ee" strokeWidth=".9" strokeDasharray="6 3" fill="none"/>
      </g>)}
      {stalls.map(s=><path key={s.id} data-stack-stall={s.id} onClick={()=>setStall(s.id)} className="cursor-pointer"
        d={path([s.footprint!.map(p=>scene.frame.toFeet(p))],project)} fill={s.id===stall?'#76b9a6':'#d9e7e2'} stroke="#5e8279" strokeWidth=".7"><title>{s.id}</title></path>)}
      {reservations.map((r,i)=><path key={i} d={path(r.polygon.coordinates.map(ring=>ring.map(p=>scene.frame.toFeet(p))),project)} fill={r.kind==='pedestrian'?'#f3e0af':'#b9a176'} stroke="#7d6649" strokeWidth=".9" fillRule="evenodd"><title>Reserved {r.kind}</title></path>)}
      {ramps.map(r=><g key={r.id}><polyline points={points(r.centerlineFt.map(xy),project)} stroke="#69b4cb" strokeWidth={r.widthFt??2} opacity=".5" fill="none"/>
        <polyline points={points(r.centerlineFt.map(xy),project)} stroke="#285965" strokeWidth="1.5" strokeDasharray="4 3" fill="none"><title>Modeled ramp · {r.gradePct}% geometric slope</title></polyline></g>)}
      {access.map(a=>{const [x,y]=project(xy(a.atFt!));return <g key={a.id}><circle cx={x} cy={y} r="3" fill={a.kind==='portal'?'#285965':'#237552'}/><text x={x+4} y={y-4} fontSize="6" fill={ink}>{a.kind==='portal'?'Garage portal':'Frontage connection'}</text></g>;})}
      {walk&&parkingDetails.residentRoute&&residentDiagram(parkingDetails.residentRoute,'garage walk',project,parkingLevel?.elevationFt)}
      {transferMark(project,0)}
      {routes&&<>
        {(parkingLevel?.streetEntry??parkingLevel?.index===1)&&reviewModel?.streetBreak&&<polyline data-testid="stack-access-break"
          points={points([reviewModel.streetBreak.from,reviewModel.streetBreak.to].map(p=>scene.frame.toFeet(p)),project)}
          stroke="#c03d36" strokeWidth="2" strokeDasharray="3 3" fill="none"><title>Missing street connection</title></polyline>}

        {highlight&&<polyline data-testid="garage-stall-access-graph" points={points(highlight,project)} stroke="#17664e" strokeWidth="2.1" strokeDasharray="3 4" fill="none"/>}
        {!highlight&&facility.drivingGraph.edges.map(([a,b])=>{
          const from=access.find(p=>p.id===a)?.atFt, to=access.find(p=>p.id===b)?.atFt;
          if(!from||!to) return null;
          // A graph edge has no swept path. It is only a diagnostic link.
          return <polyline key={a+'-'+b} points={points([xy(from),xy(to)],project)} stroke="#17664e" strokeWidth="2" strokeDasharray="2 4" fill="none"/>;
        })}
      </>}
    </g>;
  };
  const stackLevels=useMemo(()=>[...new Map([...levels,...separate].map(l=>[l.id,l])).values()].sort((a,b)=>a.baseFt-b.baseFt),[levels,separate]);
  const visibleLevels=isolate&&level?.polygons.length?[level]:gap>0&&level?
    [...stackLevels.filter(l=>l.id!==level.id),level]:stackLevels;
  const displayedZ=(l:StackLevel)=>{
    if(isolate||gap===0)return l.baseFt;
    if(l.kind==='housing'){
      const storiesBelow=levels.filter(x=>x.kind==='housing'&&x.baseFt<l.baseFt).length;
      return l.baseFt+gap*(storiesBelow+(l.baseFt>0&&!!garage?1:0));
    }
    const d=parkingDeck(l);
    // Keep split zones standing on their own datums. Space stacked stories,
    // not two halves of the same deck.
    const storey=(d?.deckGroup||d?.displayLabel!=null) ? 0 : (d?.index??1);
    return l.baseFt+gap*(storey<0?storey*.5:Math.max(0,storey-1));
  };
  const resLevels=levels.filter(l=>l.kind==='housing');
  const lowerRes=resLevels[0], upperRes=resLevels[resLevels.length-1];
  const reservedCoreLines=!isolate&&lowerRes&&upperRes&&lowerRes!==upperRes
    ? (plate?.cores??[]).map(r=>{
      const p=ringCenter(r);
      return [iso(displayedZ(lowerRes))(p),iso(displayedZ(upperRes)+4)(p)];
    }) : [];
  const transferLower=activeTransfer?stackLevels.find(l=>l.garage?.residentRoutes[l.id]?.includes(activeTransfer)):undefined;
  const transferUpper=stackLevels.find(l=>l.id===activeTransfer?.arrival?.levelId);
  const recordedCoreLine=!isolate&&transferPoints?.length===2&&transferLower&&transferUpper
    ? transferPoints.map((p,i)=>iso(displayedZ(i===0?transferLower:transferUpper))(xy(p))) : null;
  const floorGeometry=(l:StackLevel)=>l.polygons.flat(2).map(iso(displayedZ(l)));
  const canvasPoints=[...site.flat(2).map(iso(0)),...visibleLevels.flatMap(floorGeometry)];
  const stackSize=bounds(canvasPoints);
  const annotSize=Math.max(stackSize.w,stackSize.h)*.03;
  const activeAnchor=level&&floorGeometry(level).reduce<Pt|null>((right,pt)=>!right||pt[0]>right[0]?pt:right,null);
  const activeLabel=level?shortLabel(level):'';
  const labelWidth=(activeLabel.length*.56+1.45)*annotSize;
  const stackFit:Pt[]=activeAnchor
    ? [...canvasPoints,[activeAnchor[0]+labelWidth+annotSize*2,activeAnchor[1]+annotSize]]
    : canvasPoints;
  const planPoints=(level?.kind==='parking' && !tightPlan ? [...site.flat(2),...(level.polygons.flat(2)),...(facility?.accessPoints.filter(a=>a.atFt&&!a.assumed).map(a=>xy(a.atFt!))??[])] : showSiteRoutes && siteDischarge ? [...site.flat(2),...siteDischarge.routes.flatMap(r=>r.path),...siteDischarge.crossingCandidates.flatMap(r=>r.path),...(siteDischarge.authored?.routes.flatMap(r=>r.path)??[])] : (level?.polygons.flat(2)??[])).map(planProject);
  const planBounds=bounds(planPoints);
  const scaleFt=[200,100,50,25,10,5].find(n=>n<=planBounds.w*.22);
  const {x:sectionX,w:sectionWidth}=bounds(stackLevels.flatMap(l=>l.polygons.flat(2)));
  const minBase=Math.min(0,...stackLevels.map(l=>l.baseFt));
  const top=Math.max(10,building?.height.aboveGradeFt??0,...stackLevels.map(l=>l.baseFt));
  const sectionRight=sectionX+sectionWidth;
  const sectionPoints:Pt[]=[[sectionX-12,-top-8],[sectionRight+96,-minBase+24]];
  let lastCallY=-Infinity;
  const sectionBands=[...stackLevels].reverse().filter(l=>l.polygons.length>0).map(l=>{
    const {x,w}=bounds(l.polygons.flat(2));
    const y=-l.baseFt;
    // Stagger only the callouts, never an actual deck elevation.
    const labelY=Math.max(y,lastCallY+10);
    lastCallY=labelY;
    sectionPoints.push([sectionRight+96,labelY+8]);
    return {l,x,w,y,labelY};
  });
  const isSection=tab==='section';
  const defaultPlan=level?.kind==='parking'?'Garage plan':'Floor plan';
  const titleLine=level?.label??'No modeled floor';
  const floorPosition=level?.kind==='parking'&&parkingLevel?.elevationFt==null?'Elevation not recorded'
    :level&&level.baseFt<0?`${Math.abs(level.baseFt).toLocaleString()} ft below 0 ft`
    :level&&level.baseFt>0?`${level.baseFt.toLocaleString()} ft above 0 ft`
    :level?'Reference elevation · 0 ft':'';
  const hasSlab=!!level?.polygons.length;
  const compactLevel=(id:string)=>{const l=listed.find(x=>x.id===id);if(l)pick(l);};
  const missingUnit=!isSection&&level?.kind==='housing'&&unit!=null&&!fit;
  function download() {
    const active=!isSection&&fit ? unitFigure.current?.querySelector('svg') : figure.current;
    if(!active)return;
    const ns='http://www.w3.org/2000/svg';
    const svg=document.createElementNS(ns,'svg');
    svg.setAttribute('xmlns',ns);svg.setAttribute('width','1520');svg.setAttribute('height','960');svg.setAttribute('viewBox','0 0 1520 960');
    svg.setAttribute('font-family','Arial, sans-serif');
    const titleNode=document.createElementNS(ns,'title');
    titleNode.textContent=`${title} · ${titleLine} · ${scene.identity.planRevision}`;svg.append(titleNode);
    const rect=(x:number,y:number,w:number,h:number,fill:string,stroke?:string)=>{
      const n=document.createElementNS(ns,'rect');
      Object.entries({x,y,width:w,height:h,fill,...(stroke?{stroke}:{})}).forEach(([key,v])=>n.setAttribute(key,String(v)));
      svg.append(n);
    };
    const txt=(x:number,y:number,content:string,size:number,ink:string,bold=false)=>{
      const n=document.createElementNS(ns,'text');n.setAttribute('x',String(x));n.setAttribute('y',String(y));
      n.setAttribute('font-size',String(size));n.setAttribute('fill',ink);
      if(bold)n.setAttribute('font-weight','bold');
      n.textContent=content.slice(0,180);svg.append(n);
    };
    const drawing=(source:SVGSVGElement,x:number,w:number)=>{
      const n=source.cloneNode(true) as SVGSVGElement;
      n.setAttribute('x',String(x));n.setAttribute('y','174');n.setAttribute('width',String(w));n.setAttribute('height','610');
      svg.append(n);
    };
    rect(0,0,1520,960,'#f2f5ef');rect(0,0,1520,109,'#223731');
    txt(30,33,'PARCEL PROFORMA  /  BUILDING STACK',15,'#b9d7c7',true);
    txt(30,75,title,29,'#ffffff',true);
    const stack=stackFigure.current;
    if(stack){rect(24,130,724,668,'#fafcf8','#ccd7ce');txt(44,160,'Building stack',19,ink,true);drawing(stack,34,704);}
    rect(stack?770:24,130,stack?724:1470,668,'#fafcf8','#ccd7ce');
    txt(stack?790:44,160,`${isSection?'Elevation diagram':defaultPlan} · ${titleLine}`,19,ink,true);
    drawing(active,stack?780:34,stack?704:1450);
    txt(28,827,`Scheme ${scene.identity.schemeId} · revision ${scene.identity.planRevision} · ${titleLine} · ${new Date().toISOString().slice(0,10)} UTC`,14,ink,true);
    const status=parkingDetails?[...(parkingCountLine?[parkingCountLine.join('')]:[]),parkingDetails.status,...(walk?[parkingDetails.residentStatus]:[])]:[frontageStudy?`Frontage floor study · ${frontageStudy.modeledHomes} of ${frontageStudy.targetHomes} scheduled units · unpriced.`:compact&&studyDrawing?`Compact geometry study · ${compact!.fitted} of ${compact!.target} scheduled units · unpriced.`:arrivalDetails?.status??(plate&&plate===groundPlate&&typicalPlate&&groundPlate.units.length<typicalPlate.units.length?`Ground floor · ${[...new Set(groundPlate.serviceNames.filter(n=>RESIDENT_ROOMS.has(n)))].join(', ').toLowerCase()} in place of ${typicalPlate.units.length-groundPlate.units.length} homes; the floors above repeat the typical plate.`:plate?'Representative plate · not a story-specific drawing.':'Floor plan not modeled.'),...(!garages.length?['No garage modeled for this scheme.']:[])];
    const coreNote=transferPoints?`${coreCaption(activeTransfer?.coreKind)} transfer shown between recorded landings.`:
      parkingDetails?'Apartment stair or elevator connection not modeled.':
      plate?.cores.length?'Concept core reservations. Connections to the garage are not assumed.':null;
    [...status,...(coreNote?[coreNote]:[])].forEach((q,i)=>txt(28,853+i*21,q,14,ink));
    txt(28,929,'Teal denotes parking. Tan denotes residential. Dashed access marks are not swept paths.',12,'#4c6559');
    txt(28,947,'Concept drawing · floor separation in the stack is for display only. Not a surveyed section.',12,'#4c6559');
    const url=URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg)],{type:'image/svg+xml'}));
    const a=document.createElement('a');a.href=url;a.download='building-stack-exhibit.svg';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  return <dialog ref={dialog} aria-labelledby={titleId} onCancel={e=>{e.preventDefault();onClose();}} onKeyDown={e=>{if(e.key==='Escape')e.stopPropagation();}} className="bs-dialog">
    <div className="bs-shell">
      <header className="bs-header">
        <div><h2 id={titleId}>Building stack</h2><p>{title} {building&&`· ${building.display.title}`}{building?.apartmentBrief&&` · ${feetAndInches(building.apartmentBrief.corridorFt)} hall from Planner Context`}</p></div>
        <button type="button" className="bs-back" onClick={onClose}>Back to site</button>
      </header>
      <div className="bs-tools">
        <div className="bs-tool-group" aria-label="View presets">
          <button type="button" className={button+' bs-compact-only'} aria-pressed={tab==='stack'} onClick={()=>{setTab('stack');setLargePlan(false);}}>Stack</button>
          <button type="button" className={button} aria-pressed={tab==='plan'} onClick={()=>setTab('plan')}>Floor plan</button>
          <button type="button" className={button} aria-pressed={isSection} onClick={()=>setTab('section')}>Section</button>
          <button type="button" className={button+' bs-desktop-only'} aria-pressed={largePlan} onClick={()=>{setLargePlan(v=>!v);setTab('plan');}}>Expand plan</button>

        </div>
        <div className="bs-tool-group">
          {parkingLevel&&onShowIn3D&&<button type="button" className={button} onClick={()=>onShowIn3D(parkingLevel.id)}>Show this level in 3D</button>}
          <button type="button" className={button} disabled={missingUnit} onClick={download}>Export exhibit</button>
        </div>
      </div>
      <div className="bs-selection" data-kind={level?.kind} aria-live="polite">
        <span className="bs-selection-label">Selected floor</span>
        <strong>{level?shortLabel(level):titleLine}</strong>
        <span className="bs-selection-position">{floorPosition}</span>
        {level?.kind==='parking'&&lowerRes&&plate&&<button className="bs-housing-link" type="button" onClick={()=>{pick(lowerRes);setTab('plan');}}>See apartment floor plan →</button>}
      </div>
      <div className="bs-grid" data-testid="building-stack-workspace" data-plan-zoom={largePlan?"true":"false"} style={{'--bs-plan-share':`${planShare}fr`,'--bs-stack-share':`${100-planShare}fr`} as CSSProperties}>
        <aside className="bs-rail" aria-label="Floor navigator">
          <h3 className="bs-rail-title">Choose a floor</h3>
          {buildings.length>1&&<label>Apartment building
            <select className="bs-select" value={building?.id??''} onChange={e=>{setId(e.target.value);setCompareCompact(false);setTryWrap(false);setTryRecovery(false);setShowDoorRoutes(false);setShowSiteRoutes(false);setShowFacade(false);setFloor(null);setUnit(null);setStall(null);setArrivalRoute(null);}}>
              {buildings.map(b=><option key={b.id} value={b.id}>{b.display.title}</option>)}
            </select>
          </label>}
          <div className="bs-compact-only"><label>Selected floor
            <select className="bs-select" aria-label="Selected floor" value={level?.id??''} onChange={e=>{compactLevel(e.target.value);setTab('plan');}}>
              {groups.map(g=><optgroup label={g.label} key={g.label}>{g.levels.map(l=><option key={l.id} value={l.id}>{l.label}</option>)}</optgroup>)}
            </select>
          </label></div>
          <div className="bs-level-rail" aria-label="Levels">
            {groups.map(g=><div key={g.label}><h3 className="bs-group-label">{g.label}</h3>
              {g.levels.map(l=><button className="bs-floor" key={l.id} type="button" aria-label={l.label} aria-pressed={level?.id===l.id}
                ref={el=>{if(el)floorButtons.current.set(l.id,el);else floorButtons.current.delete(l.id);}}
                tabIndex={level?.id===l.id?0:-1} onKeyDown={e=>floorKeys(e,l.id)}
                onClick={()=>{pick(l);if(!isSection)setTab('plan');}}><span>{shortLabel(l)}</span><span className="bs-floor-elev" aria-hidden="true">{l.id===level?.id?'→':null}</span></button>)}
            </div>)}
          </div>
          <details className="bs-facts"><summary>Scheme evidence</summary>
            <dl><dt>Surface stalls · plan</dt><dd>{count(supply.drawnSurface)}</dd>{(supply.structuredAuthoritative!=null||!garages.length)&&<><dt>Structured · engine</dt><dd>{count(supply.structuredAuthoritative)}</dd></>}<dt>Parking required</dt><dd>{count(supply.codeRequired)}</dd>
              {reviewModel&&<><dt>Mapped frontage</dt><dd>{reviewModel.frontageSource==='mapped'?'Mapped':'Unavailable'}</dd></>}
              {facility&&!facility.schematic&&facility.counts.candidate!=null&&<><dt>Garage · reported</dt><dd>{count(facility.counts.candidate)}</dd><dt>Garage · drawn</dt><dd>{count(facility.counts.placed)}</dd></>}
            </dl>
            {!garages.length&&<p>No structured parking in this scheme.</p>}
          </details>
        </aside>
        <section className="bs-card" data-compact-hidden={tab!=='stack'?"true":"false"} style={largePlan?{display:'none'}:undefined} aria-label="Building stack drawing">
          <div className="bs-panel-head"><div><strong>Where it sits</strong><p>Highlighted slab shows the floor you selected.</p></div>
            <details className="bs-view-settings">
              <summary className={button}>View options</summary>
              <div className="bs-view-menu">
                <label>Floor spacing <input type="range" min="0" max="65" value={gap} onChange={e=>setGap(+e.currentTarget.value)}/></label>
                <label className="bs-desktop-only">Plan width <input type="range" min="38" max="62" value={planShare} onChange={e=>setPlanShare(+e.currentTarget.value)}/></label>
                <button type="button" className={button} onClick={()=>setFacing(-facing)}>Opposite side</button>
                <button type="button" className={button} aria-pressed={isolate} onClick={()=>setIsolate(!isolate)}>Isolate floor</button>
                <button type="button" className={button} onClick={()=>{setFacing(1);setGap(defaultGap);setIsolate(false);setPlanShare(46);}}>Reset</button>
              </div>
            </details>
          </div>
          <div className="bs-canvas">
            <svg ref={stackFigure} viewBox={boxFor(stackFit)} role="img" aria-label="Exploded building with site parking" data-active-floor={level?.id}>
              {renderSite(iso(0))}
              {visibleLevels.map(l=>deck(l,displayedZ(l)))}
              {reservedCoreLines.map((line,i)=><g key={i} data-testid="concept-core-stack" pointerEvents="none">
                <polyline points={points(line,p=>p)} stroke="#fff" strokeWidth="2.7" fill="none"/>
                <polyline points={points(line,p=>p)} stroke={coreInk} strokeWidth="1.55" strokeDasharray="3 2" fill="none"/>
                {line.map(([x,y],j)=><circle key={j} cx={x} cy={y} r="2.4" fill="#f4e8ff" stroke={coreInk} strokeWidth="1.1"/>)}
                <title>Concept residential core alignment only. No connection to the garage is assumed.</title>
              </g>)}
              {recordedCoreLine&&<g data-testid="recorded-core-stack" pointerEvents="none">
                <polyline points={points(recordedCoreLine,p=>p)} stroke="#fff" strokeWidth="4" fill="none"/>
                <polyline points={points(recordedCoreLine,p=>p)} stroke={coreInk} strokeWidth="2.1" fill="none"/>
                {recordedCoreLine.map(([x,y],i)=><circle key={i} cx={x} cy={y} r="3" fill={coreInk} stroke="#fff" strokeWidth=".9"/>)}
                <title>{coreCaption(activeTransfer?.coreKind)} connection between documented landings</title>
              </g>}
              {activeAnchor&&<g data-testid="active-slab-label" pointerEvents="none" fontFamily="system-ui, sans-serif" transform={`translate(${activeAnchor.join(' ')})`}>
                <circle r={annotSize*.19} fill={slabAccent} stroke="#fff" strokeWidth={annotSize*.11}/>
                <path d={`M0 0 H${annotSize*1.25}`} stroke={slabAccent} strokeWidth={annotSize*.12}/>
                <rect x={annotSize*1.25} y={-annotSize*.83} width={labelWidth} height={annotSize*1.66} rx={annotSize*.32} fill={slabAccent}/>
                <text x={annotSize*1.8} y={annotSize*.34} fontSize={annotSize} fill="#fff" fontWeight="700">{activeLabel}</text>
              </g>}
            </svg>
            {!hasSlab&&<p className="bs-drawing-note">This floor has no modeled slab.</p>}
          </div>
          <div className="bs-stack-key"><span data-tone="home">Apartments</span>{!!garages.length&&<span data-tone="parking">Garage</span>}{reservedCoreLines.length>0&&<span data-tone="core">Stairs and elevator bank</span>}{recordedCoreLine&&<span data-tone="recorded">{coreCaption(activeTransfer?.coreKind)} connection</span>}<span className="bs-display-note">Floors are spread apart for clarity.</span></div>
        </section>
        <section className="bs-card" data-compact-hidden={tab==='stack'?"true":"false"} aria-label="Building drawing">
          <div className="bs-panel-head"><div><strong>{isSection?'Building heights':fit?'Apartment rooms':level?.kind==='housing'?'Apartment floor plan':defaultPlan}</strong>
            <p>{isSection?'Relative floor elevations':fit?'Looking down into the selected unit':'Same orientation as the stack, seen from above'}</p></div>
            {level&&<span className="bs-badge" data-kind={level.kind}>{shortLabel(level)}</span>}
          </div>
          {!isSection&&<div className="bs-panel-tools">
            {parkingDetails&&<>
              <button type="button" className={button} aria-pressed={routes} onClick={()=>setRoutes(!routes)}>Vehicle route</button>
              <button type="button" className={button} aria-pressed={walk} onClick={()=>setWalk(!walk)}>Resident route</button>
              <button type="button" className={button} aria-pressed={tightPlan} onClick={()=>setTightPlan(!tightPlan)}>Zoom to garage</button>
              {!!stalls.length&&<select className="bs-btn" aria-label="Garage stall" value={stall??''} onChange={e=>setStall(e.target.value||null)}>
                <option value="">All stalls</option>{stalls.map((s,i)=><option key={s.id} value={s.id}>Stall {i+1}</option>)}
              </select>}
            </>}
            {level?.kind==='housing'&&canStudyCompact&&<button type="button" className={button}
              aria-pressed={compareCompact} onClick={()=>{setCompareCompact(!compareCompact);setTryFrontage(false);setTryRecovery(false);setShowDoorRoutes(false);setShowSiteRoutes(false);setShowFacade(false);setUnit(null);setTab('plan');}}>
              {compareCompact?'Return to typical floor':'Study individual floors'}
            </button>}
            {level?.kind==='housing'&&canStudyFrontage&&<button type="button" className={button}
              aria-pressed={tryFrontage} onClick={()=>{setTryFrontage(v=>!v);setCompareCompact(false);setTryRecovery(false);
                setShowDoorRoutes(false);setShowSiteRoutes(false);setShowFacade(false);setUnit(null);setTab('plan');}}>
              {tryFrontage?'Return to typical floor':'Study frontage floor schedule'}
            </button>}
            {compareCompact&&canStudyCompact&&level?.kind==='housing'&&<button type="button" className={button}
              aria-pressed={tryRecovery} onClick={()=>{setTryRecovery(v=>!v);setShowSiteRoutes(false);setUnit(null);setShowFacade(false);}}>
              Separate mix and egress study
            </button>}
            {draftedRoutes&&<button type="button" className={button} aria-pressed={showDoorRoutes}
              onClick={()=>{setShowDoorRoutes(v=>!v);setShowFacade(false);setUnit(null);}}>Draw unit doors to stairs</button>}
            {siteDraft&&level?.kind==='housing'&&<button type="button" className={button} aria-pressed={showSiteRoutes}
              onClick={()=>{setShowSiteRoutes(v=>!v);setShowFacade(false);setUnit(null);}}>Model both exits to mapped frontage</button>}
            {studyDrawing&&<>
              {compact&&<button type="button" className={button} aria-pressed={tryWrap}
                onClick={()=>{setTryWrap(v=>!v);setUnit(null);}}>Test wraparound 2-beds</button>}
              <button type="button" className={button} aria-pressed={showFacade}
                onClick={()=>{setShowFacade(v=>!v);setUnit(null);}}>Exterior window alignment</button>
            </>}
            {level?.kind==='housing'&&plate&&<select className="bs-btn" aria-label="Apartment module" value={unit??''} onChange={e=>setUnit(e.target.value===''?null:+e.target.value)}>
                <option value="">Full floor plate</option>{plate.units.map(u=><option key={u.key} value={u.key}>{u.label} · {u.key+1}{u.fit?'':' · No fit'}</option>)}
            </select>}
            {unit!=null&&<button type="button" className={button} onClick={()=>setUnit(null)}>Back to floor</button>}
            {parkingDetails?.residentRoute?.arrival&&<button type="button" className={button} onClick={()=>{
              const r=parkingDetails.residentRoute!;
              setId(r.arrival!.buildingId);setFloor(r.arrival!.levelId);setArrivalRoute(r.id);setUnit(null);setStall(null);setTab('plan');
            }}>Show residential arrival</button>}
          </div>}
          <div className="bs-canvas">
            {!isSection&&studyDrawing&&showFacade&&unit==null&&elevations.length>0 ? (
              <svg ref={figure} className="h-full w-full" role="img" aria-label="Apartment exterior window alignment"
                viewBox={`-7 -3 ${Math.max(...elevations.map(e=>e.length))+14} ${(building!.height.aboveGradeFt+14)*elevations.length}`}>
                {elevations.map((face,fi)=>{
                  const h=building!.height.aboveGradeFt;
                  const baseY=(h+14)*fi+h+5;
                  const y=(z:number)=>baseY-z;
                  return <g key={face.wall}>
                    <text x={0} y={y(h+2)} fontSize="3.7" fill={ink}>Residential façade {fi+1}</text>
                    <rect x={0} y={y(h)} width={face.length} height={h} fill="#ddd3bc" stroke="#4f695e" strokeWidth=".7"/>
                    {face.byFloor.map((list,i)=>{
                      const z=resLevels[i]?.baseFt??0;
                      const storyTop=resLevels[i+1]?.baseFt??h;
                      const head=Math.min(storyTop-.65,z+7.15);
                      const sill=Math.min(head-.2,z+2.65);
                      return <g key={i} data-facade-floor={i+1}>
                        {i===residentialIndex&&<rect x={0} y={y(storyTop)} width={face.length} height={storyTop-z} fill="#efe2c4"/>}
                        <path d={`M0 ${y(z)}H${face.length}`} stroke="#879387" strokeWidth=".4"/>
                        {list.map(o=><rect key={o.key} data-aperture={o.key} x={o.x} y={y(head)} width={o.w} height={head-sill}
                          fill={o.wrapped?'#226e77':'#76939a'} stroke="#fff" strokeWidth=".28"><title>{o.label} · unit {o.unit+1}{o.wrapped?' · wraparound two-bedroom':''}</title></rect>)}
                      </g>;
                    })}
                  </g>;
                })}
              </svg>
            ) : !isSection&&level?.kind==='housing'&&unit!=null ? (fit?<div ref={unitFigure} className="bs-unit"><DimensionedUnitPlan fit={fit} showFixtures={false}/></div>:<p className="p-4 text-sm">{plate?.units.find(u=>u.key===unit)?.reason??'Room fit not available.'}</p>) :
              <svg ref={figure} className="h-full w-full" role="img" aria-label={isSection?'Building level elevation diagram':level?.kind==='parking'?'Selected garage plan':studyDrawing?'Compact residential floor study':'Representative residential floor plan'}
                viewBox={boxFor(isSection?sectionPoints:planPoints)} fill={ink}>
                {tab==='section'&&<>
                  <line x1={sectionX-8} y1="0" x2={sectionRight+4} y2="0" stroke="#476458" strokeDasharray="3 2"/>
                  {sectionBands.map(({l,x,w,y,labelY})=>{
                    const active=level?.id===l.id;
                    return <g key={l.id}>
                      <rect x={x} y={y-1.35} width={w} height="2.7" fill={l.kind==='parking'?'#7eaaa7':'#cdb084'} stroke={active?'#225d49':'#9baba2'} strokeWidth={active?"1.1":".4"}/>
                      <polyline points={`${x+w},${y} ${sectionRight+5},${y} ${sectionRight+11},${labelY}`} fill="none" stroke="#84998b" strokeWidth=".5"/>
                      <text x={sectionRight+14} y={labelY+1.5} fontSize="4.9" fontWeight={active?"700":"400"}>{l.label.replace('Separate garage · ','')} · {l.baseFt.toFixed(1)} ft</text>
                    </g>;
                  })}
                  <text x={sectionX-3} y={7} fontSize="4.8" fill="#496b5d">Relative datum</text>
                </>}
                {!isSection&&level?.kind==='parking'&&<>
                  {renderSite(planProject)}
                  <path d={area(level.polygons,planProject)} fillRule="evenodd" fill="#b8cdca" stroke={slabAccent} strokeWidth="1.5"/>
                  {parkingPaths(planProject)}
                </>}
                {!isSection&&level?.kind==='housing'&&plate&&<>
                  {showSiteRoutes&&siteDischarge&&renderSite(planProject)}
                  <path d={area(plate.footprint,planProject)} fillRule="evenodd" fill="#eae5d7" stroke="#49665a" strokeWidth="1"/>
                  {plate.units.map(u=>{
                    const b=bounds(u.ring.map(planProject));
                    const locate=u.roomToFloor;
                    const roomProject=locate?(p:Pt)=>planProject(locate(p)):null;
                    return <g key={u.key} className="cursor-pointer" onClick={()=>setUnit(u.key)}>
                      <path d={path([u.ring],planProject)} fill={u.fit?'#f4dfbb':'#f1ede1'} stroke="#867961" strokeWidth=".76"/>
                      {u.fit&&roomProject&&<g data-testid="in-place-apartment-walls">
                        {u.fit.partitions.map((wall,i)=><polyline key={i} points={points(wall,roomProject)} stroke="#a38258" strokeWidth=".5" fill="none"/>)}
                        {u.fit.openings.filter(o=>o.kind==='entry').map((o,i)=><polyline key={i} points={points([o.a,o.b],roomProject)} stroke="#53708b" strokeWidth="1.5" fill="none"/>)}
                      </g>}
                      <text x={b.x+b.w/2} y={b.y+b.h/2} textAnchor="middle" fontSize="4.6" fontWeight="700" fill="#423629" stroke="#f7eddb" strokeWidth="1.1" paintOrder="stroke">{u.label}</text>
                      <title>{u.fit?'Select to read the room plan':u.reason??'Room plan unavailable'}</title>
                    </g>;
                  })}
                  {plateCirculation(planProject,true)}
                  {showDoorRoutes&&draftedRoutes&&<g aria-label="Draft door-to-stair routes" pointerEvents="none">
                    {draftedRoutes.routes.flatMap(route=>route.paths.map(p=><polyline key={`${route.unitId}:${p.target}`}
                      points={points(p.points.map(([x,y]):Pt=>[x,y]),planProject)} stroke="#305c92" strokeWidth=".4" opacity=".55" fill="none"/>))}
                    {draftedRoutes.stairDoors.map(d=><g key={d.id}>
                      {[d.frontLanding,d.rearLanding,...d.flights].map((ring,i)=><path key={i} d={path([ring],planProject)} fill="#eee8f4" stroke="#554378" strokeWidth=".45"/>)}
                      <polyline points={points(d.doorEnds,planProject)} stroke="#305c92" strokeWidth="1.2" fill="none"/>
                    </g>)}
                  </g>}
                  {showDoorRoutes&&interiorRoutes[residentialIndex]?.interior.map(u=>u.longest.length>1&&
                    <polyline key={u.id} points={points(u.longest,planProject)} stroke="#804018" strokeWidth=".45" fill="none" pointerEvents="none"/>)}
                  {showSiteRoutes&&siteDischarge?.routes.map(r=>r.path.length>1&&
                    <polyline key={r.id} points={points(r.path,planProject)} stroke="#13725b" strokeWidth="1.5" fill="none" pointerEvents="none"/>)}
                  {showSiteRoutes&&siteDischarge?.crossingCandidates.map(r=>
                    <polyline key={r.id} points={points(r.path,planProject)} stroke="#b46b21" strokeWidth="1.5" strokeDasharray="4 2" fill="none" pointerEvents="none"/>)}
                  {showSiteRoutes&&siteDischarge?.frontageProfile?.routes.map(r=><g key={`frontage-profile-${r.id}`} pointerEvents="none">
                    {r.crossing.map((p,i)=><path key={i} d={path(p,planProject)} fill="#ecc36f" fillOpacity=".65"
                      stroke="#955707" strokeWidth="1" fillRule="evenodd"><title>Proposed driveway crossing, not verified</title></path>)}
                    {r.path.length>1&&<polyline points={points(r.path,planProject)} fill="none" stroke="#7838a7" strokeWidth="1.4"
                      strokeDasharray="5 3"><title>Proposed walk profile, not a verified exit</title></polyline>}
                  </g>)}
                  {showSiteRoutes&&siteDischarge?.authored?.routes.map(r=><g key={`design-${r.id}`} pointerEvents="none">
                    {r.crossing&&<path d={path([r.crossing],planProject)} fill="#baa6dd" fillOpacity=".65" stroke="#6e409d" strokeWidth=".5"/>}
                    <polyline points={points(r.path,planProject)} stroke="#6e409d" strokeWidth="2" fill="none"/>
                    {r.stations.map((n,i)=>{
                      const [cx,cy]=planProject(n.at);
                      return <circle key={i} cx={cx} cy={cy} r=".85" fill="#6e409d"><title>{n.elevationFt.toFixed(2)} ft NAVD88 · proposed</title></circle>;
                    })}
                  </g>)}
                  {apertures.map(o=><polyline key={o.key} data-plan-aperture={o.key} points={points(o.span,planProject)}
                    stroke={o.wrapped?'#226e77':'#76939a'} strokeWidth="1.5" fill="none" pointerEvents="none"><title>{o.label}</title></polyline>)}
                  {arrivalDetails&&residentDiagram(arrivalDetails,'residential corridor',planProject,level.baseFt)}
                  {transferMark(planProject,1)}
                </>}
                {!isSection&&level?.kind==='housing'&&!plate&&arrivalDetails&&<>
                  <path d={area(level.polygons,planProject)} fillRule="evenodd" fill="#eae5d7" stroke="#49665a" strokeWidth="1"/>
                  {residentDiagram(arrivalDetails,'residential corridor',planProject,level.baseFt)}
                  {transferMark(planProject,1)}
                </>}
                {!isSection&&planPoints.length>0&&<g aria-hidden="true" fill="#3c584c">
                  <g transform={`translate(${planBounds.x+10} ${planBounds.y+6})`}>
                    <g transform={`rotate(${facing===1?-25:155})`}>
                      <path d="M0 2 V-7 M-2 -4 L0 -7 L2 -4" stroke="currentColor" strokeWidth=".75" fill="none"/>
                    </g>
                    <text x={-facing*6} y={-facing*10} fontSize="5" textAnchor="middle">N</text>
                  </g>
                  {scaleFt&&<g transform={`translate(${planBounds.x+3} ${planBounds.y+planBounds.h+7})`}>
                    <path d={`M0 -2 V0 H${scaleFt} V-2`} fill="none" stroke="#3c584c" strokeWidth=".65"/>
                    <text x={scaleFt+2} y="1.4" fontSize="4.7">{scaleFt} ft</text>
                  </g>}
                </g>}
              </svg>}
          </div>
          <div className="bs-status" aria-live="polite">
            {isSection?<p>Relative elevation diagram, not a surveyed section. Transfer structure and vehicle clearance are not verified.</p>:<>
              {level?.kind==='housing'&&tryRecovery&&compareCompact&&!recovery&&<p>No same-footprint alternate demonstrated the target count and two drawn stair approaches. Saved geometry is unchanged.</p>}
              {level?.kind==='housing'&&!tryRecovery&&compareCompact&&!compact&&<p>This four-floor study needs a supported rectangular plate and a complete unit mix. The typical floor is still shown.</p>}
              {studyDrawing&&recovery&&<p data-testid="apartment-recovery-release">Separate mix study · unpriced. {recovery.study.doorRoutes.reduce((n,f)=>n+(f?.connectedToBoth??0),0)} unit entries connect to both drafted stair doors across four stories. In-unit travel, finished accessibility clearances and exterior discharge remain unverified.</p>}
              {showDoorRoutes&&interiorRoutes.length>0&&<p data-testid="interior-egress-study">
                In-unit centerline study · {interiorRoutes.reduce((n,f)=>n+(f?.complete??0),0)} units have paths from every sampled room corner to their entry.
                Finished clearances and obstructions are not verified.
              </p>}
              {showSiteRoutes&&siteDraft&&<div data-testid="site-egress-study">
                {egressGround?.status==='loading'&&<p>Loading the planner’s terrain and designed grades…</p>}
                {!siteDischarge&&<p>No route test. Two exterior departures and mapped frontage are required.</p>}
                {siteDischarge?.routes.map((r,i)=><p key={r.id}>Exit {i+1} · {r.path.length>1?
                  `Draft to mapped frontage. Running ${r.maxRunningPct==null?'unknown':r.maxRunningPct.toFixed(1)+'%'} · cross slope ${r.maxCrossPct==null?'unknown':r.maxCrossPct.toFixed(1)+'%'} · threshold tie ${r.thresholdDeltaFt==null?'unknown':r.thresholdDeltaFt.toFixed(2)+' ft'}. ${r.walkingSurfaceScreen==='needs-redesign'?'Grade or threshold needs redesign.':r.walkingSurfaceScreen==='unmeasured'?'Grade or threshold is unmeasured.':'Sampled walking-surface limits only.'}`
                  :'No unobstructed route found on the available site geometry.'}</p>)}
                {!!siteDischarge?.crossingCandidates.length&&<p>Dashed amber is a possible route across a drawn drive. A designed pedestrian crossing and grade tie are required. It is excluded from the exit pass.</p>}
                {siteDischarge?.frontageProfile&&<section data-testid="frontage-grade-profile">
                  <p><strong>Proposed walk profiles · purple</strong> · {siteDischarge.frontageProfile.commonFloorFt==null
                    ?'Common threshold not established.':`Common threshold ${siteDischarge.frontageProfile.commonFloorFt.toFixed(2)} ft in model datum.`}</p>
                  {siteDischarge.frontageProfile.routes.map((r,i)=><p key={r.id}>
                    Exit {i+1} · {r.lengthFt.toFixed(1)} ft · {r.maxRunningPct==null?'running grade unknown':`${r.maxRunningPct.toFixed(2)}% proposed running grade`}
                    {r.crossingDetail?` · ${r.crossingDetail.surfaceSf.toFixed(1)} SF overlap with drawn drive`:''}
                    {r.sidewalkTie?.modelElevationFt!=null?` · ${r.sidewalkTie.landingFt.toFixed(1)} ft nominal landing at ${r.sidewalkTie.modelElevationFt.toFixed(2)} ft`:''}
                    {!!r.issues.length&&` · ${r.issues.join('; ')}`}.
                  </p>)}
                  <p>Crossfall is a design assumption. Footpath bends, sidewalk tie, driveway grades and finished clearances remain unverified. The original underwriting is unchanged.</p>
                  {studyStalls!=null&&studyTarget!=null&&<p>{studyStalls} stalls pass the modeled vehicle screen vs. {studyTarget} under the project’s per-unit parking assumption.</p>}
                  {studyKey&&<button className={button} type="button" disabled={currentStudyPrice?.value===null} onClick={()=>void priceStudy()}>
                    {currentStudyPrice?.value===null?'Pricing study…':'Price separate study'}
                  </button>}
                  {currentStudyPrice?.value?.available===false&&<p role="status">{currentStudyPrice.value.reason}</p>}
                  {currentStudyPrice?.value?.available&&<p data-testid="frontage-conditional-price">
                    <strong>Conditional 5-year scenario</strong> · {currentStudyPrice.value.units} homes · total cost {count(currentStudyPrice.value.uses?.total_uses??null)} USD ·
                    {' '}stabilized NOI {count(currentStudyPrice.value.revenue?.stabilized_noi??null)} USD. Crossing, curb and grading work have no separate priced takeoff.
                  </p>}
                </section>}
                {siteDischarge?.authored&&<section data-testid="meharry-graded-discharge">
                  <p><strong>Separate graded discharge concept · purple</strong> · Proposed shared floor elevation {siteDischarge.authored.ffe.toFixed(2)} ft NAVD88.</p>
                  {siteDischarge.authored.routes.map(r=><p key={r.id}>{r.label} · {r.totalFt.toFixed(1)} ft · {r.clearWidthFt} ft proposed clear ·
                    {' '}{r.maxRunningPct.toFixed(1)}% proposed maximum running slope · {r.maxProposedCrossPct.toFixed(1)}% assumed crossfall (not measured) · {r.mappedStreetTie.street} tie {r.stations.at(-1)?.elevationFt.toFixed(2)} ft (public-way connection unverified).
                    {r.crossing?' The regraded pedestrian crossing and curb shift require off-site/curb approval.':''}
                    {!!r.issues.length&&` Recheck: ${r.issues.join('; ')}.`}</p>)}
                  <p>Concept only. {siteDischarge.authored.remaining.join(' · ')}. Not used for underwriting.</p>
                </section>}
                <p>{siteDischarge?.groundSource??'Terrain unavailable'} · conceptual routes only. Frontage does not verify the public sidewalk, exit protection or finished grades.</p>
              </div>}
              {tryFrontage&&canStudyFrontage&&!frontageStudy&&<p>This study needs a supported rectangular footprint, story heights and unit mix. The typical floor remains shown.</p>}
              {studyDrawing&&frontageStudy&&<div data-testid="frontage-apartment-summary">
                <p><strong>Separate frontage study</strong> · {frontageStudy.modeledHomes} of {frontageStudy.targetHomes} scheduled units fit across five drawn floors. This floor shows {plate?.units.filter(u=>u.fit).length??0} fits.</p>
                <p>Revision {frontageStudy.parentRevision} · unchanged exterior footprint. Floor counts {frontageStudy.floors.map(f=>f.units.filter(u=>u.fit).length).join(' / ')}.</p>
                <p>Unpriced concept. Draft stair approaches and window positions are modeled. Site discharge, wet-stack alignment, finished accessibility, height applicability and approvals are not verified.</p>
              </div>}
              {studyDrawing&&compact&&<div data-testid="compact-apartment-summary">
                <p><strong>Compact study · Floor {residentialIndex+1}</strong> · {plate?.units.filter(u=>u.fit).length??0} room fits on this floor. {compact.fitted} of {compact.target} scheduled units across all four floors.</p>
                <p>{compact.schedule.filter(r=>r.target>0).map(r=>`${r.label} ${r.fit}/${r.target}`).join(' · ')}</p>
                {tryWrap&&<p>{compact.wrapped} wraparound two-bedrooms have an exterior window in each bedroom and the living room. Teal marks their windows in plan and elevation.</p>}
                {!tryWrap&&compact.frontageRequiredFt>compact.frontageAvailableFt&&<p>
                  The rectangular module area heuristic calls for {Math.round(compact.frontageRequiredFt-compact.frontageAvailableFt)} ft more frontage. This is independent of the drawn unit count and flags a separate layout review.
                </p>}
                {showFacade&&<p>Elevations use the floor plans’ exact window locations. Sill and head heights are illustrative. Doors have not been designed.</p>}
                <p>Blank areas are unassigned. Core and lobby boxes are reservations, not verified stairs, shafts or access. This study does not change the saved plan or its underwriting.</p>
              </div>}
              {level?.kind==='housing'&&!studyDrawing&&<p>{plate?(fit?'Concept room plan.':'Concept floor plan. '+circulationNote+' Every part of the floor is a home, a core, the corridor or a named back-of-house room (gray)'+(plate===groundPlate&&typicalPlate&&groundPlate.units.length<typicalPlate.units.length?`; on the ground floor the resident spaces (green: ${[...new Set(groundPlate.serviceNames.filter(n=>RESIDENT_ROOMS.has(n)))].join(', ').toLowerCase()}) take the ${typicalPlate.units.length-groundPlate.units.length} homes nearest the core, the back-of-house rooms are on this floor only, and the floors above are all homes`:'')+'. Select a unit to read its rooms.'):arrivalDetails?'Only the documented arrival is shown. The rest of this floor is not modeled.':'Floor plan not modeled.'}</p>}
              {level?.kind==='housing'&&plate&&<details onToggle={event=>setShowAreaLedger(event.currentTarget.open)} data-testid="apartment-area-ledger">
                <summary>Floor area and placement ledger</summary>
                {floorAreaLedger?<><p>{Math.round(floorAreaLedger.grossSf).toLocaleString()} gross SF from the drawn footprint · {Math.round(floorAreaLedger.categories.unit).toLocaleString()} SF fitted modules · {Math.round(floorAreaLedger.categories.corridor).toLocaleString()} SF corridor · {Math.round(floorAreaLedger.categories.core).toLocaleString()} SF core including shaft reservations · {Math.round(floorAreaLedger.categories.service).toLocaleString()} SF common/service · {Math.round(floorAreaLedger.unassignedSf).toLocaleString()} SF unassigned.</p>
                  <p>These are gross allocations, not rentable area. Wall thickness and any undrawn shafts remain unresolved.</p>
                  {grossCheck?.deltaSf!=null&&<p>{Math.round(grossCheck.modeledSf).toLocaleString()} gross SF across drawn floors vs. {Math.round(grossCheck.target!).toLocaleString()} SF scheduled. Difference {Math.round(grossCheck.deltaSf).toLocaleString()} SF · {grossCheck.status==='within-tolerance'?'Within':'Outside'} {Math.round(grossCheck.toleranceSf!).toLocaleString()} SF tolerance.</p>}
                  {floorAreaLedger.issues.map((row,i)=><p key={`${row.id}:${i}`}>{row.id} · {row.reason}{row.areaSf!=null?` · ${row.areaSf.toFixed(1)} SF`:''}</p>)}</>:<p>No area allocation available.</p>}
              </details>}
              {level?.kind==='housing'&&geometryEgress&&<details data-testid="apartment-egress-evidence" open>
                <summary>Egress geometry · not verified</summary>
                <p data-testid="apartment-exit-travel">
                  Worst exit-access travel along the corridor to the nearer stair reservation (approx from unit centre; IBC 1017.3 is from the most remote point inside the unit):{' '}
                  {geometryEgress.longestDoorToStairReservationFt!=null
                    ? `${geometryEgress.longestDoorToStairReservationFt.toFixed(0)} ft`
                    : 'not measured'}{' '}
                  · limit {geometryEgress.limits.exitTravelFt} ft ({geometryEgress.limits.citation}).
                  {geometryEgress.networkTravel?.withinTravel===false
                    ? ' Over the limit on this plate measure.'
                    : geometryEgress.networkTravel?.withinTravel===true
                      ? ' Within the code travel limit on this plate measure.'
                      : ''}
                </p>
                {(geometryEgress.minExitStairs!=null&&geometryEgress.stairsPlaced>geometryEgress.minExitStairs)&&(
                  <p data-testid="apartment-exit-travel-homes-cost">
                    IBC exit-access travel (Table 1017.2) added {geometryEgress.stairsPlaced-geometryEgress.minExitStairs} stair{geometryEgress.stairsPlaced-geometryEgress.minExitStairs===1?'':'s'} beyond the exit-count minimum on this plate
                    {geometryEgress.homesCostOnPlate!=null&&geometryEgress.homesCostOnPlate>0
                      ? `, costing ${geometryEgress.homesCostOnPlate} home${geometryEgress.homesCostOnPlate===1?'':'s'} a floor${building?` (about ${geometryEgress.homesCostOnPlate*Math.max(1,building.floors.value-building.parkingLevels)} homes across ${Math.max(1,building.floors.value-building.parkingLevels)} residential floors)`:''}`
                      : ', without reducing the home count on this plate (homes widened to fill)'}.
                    {' '}Only the code travel limit may take homes.
                  </p>
                )}
                <p>{geometryEgress.nominalWidthFt.toFixed(2)} ft nominal hall · {geometryEgress.connectedDoors} drawn unit entries connect to it · {geometryEgress.stairsPlaced} stair reservation{geometryEgress.stairsPlaced===1?'':'s'}.</p>
                {geometryEgress.separationFt!=null&&<p>Stair reservation approaches are {geometryEgress.separationFt.toFixed(1)} ft apart. This is not a measurement between confirmed stair doors.</p>}
                {geometryEgress.endBranchesFt&&<p>Hall beyond stair approaches (dead-end length): {geometryEgress.endBranchesFt.map(n=>n.toFixed(1)).join(' ft / ')} ft · limit {geometryEgress.limits.deadEndFt} ft. Confirm the actual door locations before evaluating dead ends.</p>}
                <p data-testid="apartment-exit-travel-engine-pending">Engine building check still tests stair separation only; exit-access travel on the engine is pending (behind a flag). This panel is the app plate measure, not an engine pass.</p>
                <p>Needs verification: {geometryEgress.pending.join(' · ')}.</p>
              </details>}
              {selectedStall&&<p>Selected stall · {selectedStall.reachable==null?'Reachability not evaluated':selectedStall.reachable?'Linked in the access graph':'Not linked in the access graph'}</p>}
            </>}
            {!garages.length&&<p>No garage modeled for this scheme{ supply.drawnSurface==null?'':` · ${count(supply.drawnSurface)} surface stalls reported as drawn`}.</p>}
            {parkingCountLine&&<p><strong>{parkingCountLine[0]}</strong>{parkingCountLine[1]}{parkingCountLine[2]}</p>}
            {parkingDetails&&<><p>{parkingDetails.status}</p>{walk&&!facility?.schematic&&<p>{parkingDetails.residentStatus}</p>}</>}
            {arrivalDetails&&<p>{arrivalDetails.status}</p>}
            {level?.kind==='parking'&&!transferPoints&&<p>Stair or elevator connection to apartments not modeled.</p>}
          </div>
        </section>
      </div>
      <footer className="bs-footer"><span>Drawn geometry is conceptual unless a source is stated. Dashed links are not a swept path.</span><span>Revision {scene.identity.planRevision}</span></footer>
    </div>
  </dialog>;
}
