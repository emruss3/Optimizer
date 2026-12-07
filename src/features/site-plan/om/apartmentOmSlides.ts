import { UNIT_LABEL, UNIT_TYPES } from '../finance/devModel';
import { OM_AUDIENCE_LABEL } from './audiences';
import type { OmDeckInput, OmSlide } from './deckModel';
import { image, rect, table, text, type OmPrim } from './omPrims';
import { formatOmAddress } from './omCopy';

const green='163A31', soft='4C645A', accent='AA7739', wash='EBEFE6', red='8E3B39';
const num=(n:number|null|undefined, digits=0)=>n==null || !Number.isFinite(n) ? '—' : n.toLocaleString('en-US',{ maximumFractionDigits:digits, minimumFractionDigits:digits });
const usd=(n:number|null|undefined,d=0)=>n==null || !Number.isFinite(n) ? '—' : n<0 ? `($${num(-n,d)})` : `$${num(n,d)}`;
const pct=(n:number|null|undefined)=>n==null || !Number.isFinite(n) ? '—' : `${num(n*100,2)}%`;
const ratio=(n:number|null|undefined)=>n==null || !Number.isFinite(n) ? '—' : `${num(n,2)}×`;
const chunks=<T,>(list:T[], page:number)=>Array.from({length:Math.ceil(list.length/page)},(_,i)=>list.slice(i*page,(i+1)*page));
const fromRecord=(mix:Record<string,number>)=>UNIT_TYPES.filter(t=>mix[t]).map(t=>`${UNIT_LABEL[t]} ${num(mix[t])}`).join(' · ') || '—';

export function apartmentOmSlides(input: OmDeckInput, supporting: OmSlide[]) {
  const pack=input.apartment!;
  const { identity, monthly, geometry, caseName }=pack;
  const ready = monthly.ready;
  const watermark=ready ? 'MONTHLY FINANCIALS · PROJECTIONS' : 'INTERNAL DRAFT · NOT FOR DISTRIBUTION';
  const mark = `${caseName}   /   ${pack.selectedBasis}   /   Rev ${identity.revision}`;
  const slides:OmSlide[]=[];
  const appendix:OmSlide[]=[];
  const representative:OmSlide[]=[];
  function page(kind:OmSlide['kind'], section:string, title:string, lead:string, content:OmPrim[], note?:string, into=slides) {
    const prims:OmPrim[]=[
      rect(.55,.39,.39,.065,accent),
      text(1.05,.30,11.65,.25,`${section.toUpperCase()}    /    ${watermark}`,10,{color:ready?soft:red,bold:true}),
      text(.56,.70,12.19,.65,title,31,{face:'display',bold:true,color:green}),
      text(.57,1.44,12.14,.65,lead,14,{color:soft,leading:1.22}),
      ...content,
      ...(note ? [text(.57,6.45,12.18,.5,note,10,{color:soft})] : []),
      rect(.56,7.01,12.20,.015,'BFCBC1'),
      text(.57,7.13,12.12,.22,`${formatOmAddress(input.address)}    /    ${mark}`,9,{color:soft}),
    ];
    into.push({kind,title,subtitle:lead,...(note ? {note} : {}),prims,bg:'FFFDF7'});
  }
  const t=(head:string[],body:string[][],colW:number[],opt:{x?:number;y?:number;h?:number;size?:number;bold?:number[];left?:number[]}={})=>
    table({x:opt.x??.57,y:opt.y??2.24,w:colW.reduce((a,b)=>a+b,0),colW,rowH:opt.h??.32,size:opt.size??12,head,body,
      ...(opt.bold?{boldRows:opt.bold}:{}),...(opt.left?{leftCols:opt.left}:{})});
  function kpis(vals:Array<[string,string]>) {
    return vals.flatMap(([label,val],i)=>{
      const w=(12.18-(vals.length-1)*.16)/vals.length, x=.57+i*(w+.16);
      return [rect(x,2.14,w,1.05,wash),text(x+.14,2.25,w-.28,.42,val,25,{face:'display',bold:true,color:green}),text(x+.14,2.79,w-.28,.29,label,11,{color:soft,bold:true})];
    });
  }
  const body = (s:string,x:number,y:number,w:number,h=.8,size=13)=>text(x,y,w,h,s,size,{color:soft,leading:1.20});
  const hero=input.media?.cover;
  const cover=hero?.src??input.stillDataUrl;
  const useCover=cover??geometry.site;
  const audience=input.audience;
  const framing:Record<typeof audience,string>={
    lp:'Project economics and the modeled LP investment.',
    bank:'Senior construction facility, repayment and coverage.',
    mezz:'Senior leverage and modeled cash flow for a potential subordinate position.',
    pref:'Cash available to equity and the modeled sponsor waterfall.',
    ic:'Development feasibility, capital planning and open diligence.',
  };
  page('title',OM_AUDIENCE_LABEL[audience],formatOmAddress(input.address),
    `${input.schemeName} · Multifamily development · ${framing[audience]}`,
    [...(useCover?[image(5.3,2.18,7.45,4.16,{src:useCover,...(hero ? {w:hero.w,h:hero.h} : {})},cover?'cover':'contain')]:[]),
      text(.58,2.30,4.52,.70,ready ? caseName : 'Underwriting pending',25,{face:'display',bold:true,color:ready?green:red}),
      body(ready ? `${num(monthly.model.program.totalUnits)} underwritten homes · ${num(pack.siteUnits)} in the site program` : monthly.reason,.60,3.14,4.42,1),
      body([input.zoning ? `Zoning ${input.zoning}` : null,input.acres!=null?`${num(input.acres,2)} acres`:null,input.marketLabel].filter(Boolean).join(' · '),.60,4.22,4.45,1),
      body(input.thesis?.trim() || 'Concept development package. Building and parking geometry, underwriting basis and diligence travel together.',.60,5.25,4.42,1)],
    cover?'Concept massing. Do not use for dimensional verification.':'Proposed site concept, not a survey.');
  const angles = [...(input.media?.street ? [input.media.street] : []), ...(input.media?.approach ? [input.media.approach] : []),
    ...(input.media?.views ?? []), ...(input.media?.concept ? [input.media.concept] : [])]
    .filter((shot,i,list)=>shot.src!==cover && list.findIndex(s=>s.src===shot.src)===i);
  for (const [i, pair] of chunks(angles,2).entries()){
    const slots = pair.length===1 ? [{x:2.15,w:9.03}] : [{x:.57,w:5.98},{x:6.77,w:5.98}];
    page('design','Development plan',`Proposed building views${angles.length>2?` · ${i+1}`:''}`,
      'Views captured from this plan revision.',pair.flatMap((shot,j)=>{
        const slot=slots[j]!;
        return [image(slot.x,2.18,slot.w,3.78,shot,'contain'),
          body(shot.caption || 'Proposed massing',slot.x,6.06,slot.w,.30,10)];
      }),'Illustrative concept. Not a photograph or final architecture.');
  }
  if(ready){
    const m=monthly.model;
    const first:Array<[string,string]> = [['Total development cost',usd(m.budget.total)],['Stabilized NOI',usd(m.stabilized.noi)],['Yield on cost',pct(m.returns.yieldOnCost)]];
    first.push(audience==='bank'?['Senior commitment',usd(m.budget.loanCommitment)]:
      audience==='lp'?['Modeled LP IRR',pct(m.waterfall.lp.irr)]:['Project levered IRR',pct(m.returns.irr)]);
    const sub:Record<typeof audience,string>={
      lp:'Model outputs are illustrative. LP investment, waterfall and project-level returns are shown separately.',
      bank:'Debt is a modeled construction commitment. The model does not provide a permanent or refinance commitment.',
      mezz:'No separate mezzanine tranche, coupon, attachment or paydown terms are modeled.',
      pref:'No separately sized preferred equity tranche or redemption terms are modeled. The LP waterfall is shown separately.',
      ic:'Assess the case against the plan, engine sizing, modeled returns and unresolved diligence.',
    };
    page('overview','Investment summary','The selected underwriting case',sub[audience],[
      ...kpis(first),
      t(['Program or timing','Monthly model'],[
        ['Underwritten housing',`${num(m.program.totalUnits)} homes · ${num(m.program.gsf)} GSF · ${num(m.program.netSfTotal)} modeled net SF`],
        ['Average asking rent assumption',`${usd(m.program.avgRent)}/home/month`],
        ['Construction / lease-up',`${num(m.timeline.construction)} months / ${num(m.timeline.leaseUp)} months`],
        ['Stabilization / exit',`Month ${m.timeline.stabilization} / month ${m.timeline.exit}`],
        ['Gross exit value / exit cap',`${usd(m.exit.gross)} / ${pct(monthly.values.exit_cap)}`],
      ],[4.0,8.18],{y:3.50,h:.39,left:[0,1]})],
      'Monthly model and Excel use the same editable case inputs. Dollar outputs are rounded for display.');
  } else {
    page('overview','Investment summary','Pricing is not ready',monthly.reason,[
      text(.62,2.4,11.8,1,'Project returns, investor terms and financial schedules are withheld.',24,{face:'display',bold:true,color:red}),
      body('This draft still includes the proposed site, building program and available parking evidence. Open Financials to resolve the current case.',.63,3.38,11,1,16)],'Preliminary engine-screen figures are not substituted.');
  }
  const bld=geometry.buildings;
  const siteKey = geometry.site;
  page('site_context','Development plan','Building and parking key','Match building letters and garage keys to the schedules and concept exhibits.',[
    ...(siteKey ? [image(.57,2.05,8.33,4.35,{src:siteKey},'contain')] : [body('No coordinate-backed site exhibit is available.',.60,2.4,8.2,1,17)]),
    rect(9.09,2.24,3.66,3.79,wash),
    text(9.28,2.43,3.21,.35,'READ THE PLAN',12,{color:green,bold:true}),
    body('Letter tags · building outlines\nDashed purple · garage footprints\nTan · surface parking\nGray · drives and streets',9.28,2.98,3.21,1.64,14),
    body(`${num(bld.length)} building records · ${num(geometry.facilities.length)} structured facilities\n${input.zoning??'Zoning not stated'}`,9.28,4.93,3.21,.93,13),
  ],'Scale bar in plan feet. Numbered garages are counted separately from buildings.');
  page('program','Development plan','From site program to priced units','Separate the drawn program, representative room fits, engine sizing and final modeled units.',[
    t(['Measurement','Units','Basis'],[
      ['Current site program',num(pack.siteUnits),'Proposed homes in the current site plan'],
      ...(pack.savedUnits!=null && pack.savedUnits!==pack.siteUnits
        ? [['Saved candidate',num(pack.savedUnits),'Historical count · not the current pricing basis']] : []),
      ['Typical-floor outlines',num(pack.takeoff?.outlines),'Concept outlines × repeated residential levels'],
      ['Typical-floor room fits',num(pack.takeoff?.units),pack.takeoff?.canPrice?'Eligible feasibility sensitivity, not an approval':'Not eligible to replace the site unit basis'],
      ['Requested for pricing',num(pack.requested),pack.selectedBasis],
      ['Accepted by pricing engine',num(pack.accepted),pack.cap??'Engine program response'],
      ['Final underwritten',num(ready?monthly.model.program.totalUnits:null),ready ? 'Selected monthly model, including program edits' : 'Withheld pending resolution'],
      ['Site gross area',num(pack.siteGsf),'GSF · site takeoff'],
      ['Financials gross area',num(ready?monthly.model.program.gsf:null),'GSF · monthly cost basis'],
      ['Financials parking assumption',num(ready?monthly.model.program.stalls:null),'Site pricing takeoff · not field verification'],
    ],[3.75,1.52,6.91],{h:.34,bold:[0,pack.savedUnits!=null&&pack.savedUnits!==pack.siteUnits?6:5],left:[0,2]})],
    pack.accepted != null && pack.requested != null && pack.accepted < pack.requested
      ? 'A lower engine count is binding. The full fitted mix cannot replace the capped unit program.'
      : 'Typical room fits exclude unfitted outlines, optional annexes and parking floors. The repeated count is a study, not a level-by-level design.');
  for(const [i,group] of chunks(bld,9).entries()){
    const rows = group.map(b=>[b.tag,b.use,`${num(b.stories)} / ${num(b.residentialStories)} / ${num(b.podium)}`,b.garage??'—',num(b.siteUnits),
      b.outlines==null?'—':`${num(b.outlines)} / ${num(b.fit)}`,b.gsf==null?'—':`${num(b.gsf)} · ${b.areaBasis}`]);
    const allReported=bld.filter(b=>b.apartments).every(b=>b.siteUnits!=null);
    const sum=bld.filter(b=>b.apartments).reduce((a,b)=>a+(b.siteUnits??0),0);
    page('property','Development plan',`Building schedule${bld.length>9?` · ${i+1}`:''}`,
      'The typical-floor counts are per plate. Areas are gross and carry their source basis.',[
      t(['Key','Use','All / res. / podium','Garage','Site units','Outlines / fit','Gross SF / basis'],rows,[.7,2.45,2.10,1.02,1.3,1.8,2.81],{h:.37,left:[0,1,3,6]}),
    ],`${allReported?'Reported building subtotal':'Partial reported building subtotal'} ${num(sum)} units. Site program ${num(pack.siteUnits)}. A gap is not allocated to a building without a source.`);
  }
  const s=geometry.supply;
  page('program','Development plan','Parking supply and access','Measured and reported figures serve different purposes. The schedule does not presume that a depicted stall is operable.',[
    t(['Supply basis','Spaces','What the count represents'],[
      ['Scheme modeled',num(s.modeled),'Generator / site program claim'],
      ['Drawn surface',num(s.drawnSurface),'Surface bays represented by the planner'],
      ['Authoritative structured',num(s.structuredAuthoritative),'Structured source accepted by the planner · not necessarily individual stalls'],
      ['Planner provided',num(s.provided),'Planner supply basis excluding schematic claims'],
      ['Schematic claim',num(s.schematicClaim),'Outline-level concept only · not supply'],
      ['Planner reachable',num(s.reachable),'Modeled access from drawn drives · no field verification'],
      ['Market / underwriting target',num(s.underwritingTarget),'Target when supplied · not the financed assumption'],
      ['Field-verified operational', '—','Not established in the source'],
    ],[3.60,1.16,7.42],{h:.38,left:[0,2]}),
  ],'Facility plate counts are intentionally not added to scheme claims or repeated under buildings.');
  if(geometry.surface.length>1 || geometry.facilities.length>1) for(const [i,group] of chunks(geometry.surface,9).entries()){
    page('program','Parking appendix',`Surface parking features · ${i+1}`,'Feature counts are planner records, not an additional supply total.',[
      t(['Feature','Source key','Reported'],group.map(s=>[s.label,s.id,num(s.reported)]),[4.2,6.5,1.48],{h:.38,left:[0,1]}),
    ],undefined,appendix);
  }
  for(const [i,group] of chunks(geometry.facilities,8).entries()){
    page('program','Development plan',`Garage schedule${geometry.facilities.length>8?` · ${i+1}`:''}`,
      'One row per physical facility, independent of the buildings it may support.',[
      t(['Key','Facility','Reported','Drawn','Model placed','Reachable','Street access'],group.map(g=>[
        g.key,g.name,num(g.reported??g.candidate),g.drawnPartial?`${num(g.drawn)} (partial)`:num(g.drawn),num(g.placed),num(g.modeledReachable),g.access,
      ]),[.68,3.00,1.07,1.23,1.35,1.19,3.66],{h:.42,left:[0,1,6]})],
      '“Drawn” counts stall footprints. “Model placed” can include a source count without individual stall polygons.');
  }
  if(ready){
    const {model:m,annual,values}=monthly;
    const b=m.budget, o=m.stabilized, r=m.returns, w=m.waterfall;
    const capitalPages=()=>{
      const residual=b.total-b.loanCommitment;
      page('sources_uses','Capital','Development budget and capitalization','Uses and modeled capitalization balance before rounding. Residual budget equity differs from actual contributed and peak cash.',[
        t(['Development uses','Selected case'],[
          ['Land',usd(b.land)],['Closing / acquisition fee',usd(b.closing+b.acqFee)],['City fees',usd(b.cityFees)],['Hard construction',usd(b.hard)],
          ['Contingency',usd(b.contingency)],['Soft costs',usd(b.soft)],['Developer fee',usd(b.devFee)],['Loan fee',usd(b.loanFee)],
          ['Carry',usd(b.carry)],['Interest to stabilization',usd(b.interestToStabilization)],['Total uses',usd(b.total)],
        ],[3.8,2.1],{h:.32,bold:[10]}),
        t(['Capital and cash metrics','Selected case'],[
          ['Senior construction commitment',usd(b.loanCommitment)],['Residual budget equity',usd(residual)],['Total budget sources',usd(b.total)],
          ['Project equity contributions',usd(r.equity)],['Project peak equity',usd(r.peakEquity)],
          ['LP contributions',usd(w.lp.invested)],
        ],[3.92,2.08],{x:6.75,h:.34,bold:[2]}),
      ],'Residual budget equity is total uses less the modeled senior commitment. It is not a sponsor equity ask.');
      page('bank_coverage','Capital','Debt sizing and modeled exit','The construction debt and exit figures below are projections, not financing commitments.',[
        t(['Construction facility / coverage','Selected case'],[
          ['Senior loan commitment',usd(b.loanCommitment)],['Loan-to-direct-cost assumption',pct(values.loan_ltc)],
          ['SOFR plus spread',pct(m.rate)],['Stabilized interest-only DSCR',ratio(r.dscr)],['Stabilized debt yield',pct(r.debtYield)],
        ],[3.84,2.06],{h:.44}),
        t(['Sale / payoff','Selected case'],[
          ['Forward exit NOI',usd(m.exit.forwardNoi)],['Exit capitalization rate',pct(values.exit_cap)],['Gross value',usd(m.exit.gross)],
          ['Selling costs',usd(m.exit.selling)],['Loan payoff',usd(m.exit.payoff)],['Net sale proceeds',usd(m.exit.net)],
        ],[3.54,2.46],{x:6.75,h:.44,bold:[5]}),
      ],'Permanent debt sizing and separate mezzanine or preferred financing are not modeled in the selected monthly case.');
    };
    if(audience==='bank') capitalPages();
    page('unit_mix','Operations','Underwritten apartment mix',monthly.programNote,[
      t(['Type','Homes','Avg. net SF','Rent / month'],UNIT_TYPES.map(type=>[
        UNIT_LABEL[type],num(m.program.units[type]),m.program.units[type]?num(m.program.netSf[type]):'—',
        m.program.units[type]?usd(values[`rent_${type}`]):'—',
      ]).concat([['Total / blended',num(m.program.totalUnits),num(m.program.netSfTotal/m.program.totalUnits),usd(m.program.avgRent)]]),
      [4.5,2.22,2.73,2.73],{h:.50,bold:[4]}),
    ],'Net SF is the monthly model’s cost and rent program input record, not a measured apartment exhibit.');
    page('operations','Operations','Stabilized operations','Full-year stabilized snapshot from the selected monthly case. Stabilized NOI and forward exit NOI are separate measures.',[
      t(['Operating measure','Stabilized year'],[
        ['Gross potential rent',usd(o.gpr)],['Effective gross income',usd(o.egi)],['Operating expenses',usd(o.opex)],['Net operating income',usd(o.noi)],
      ],[3.71,2.14],{h:.45,bold:[3]}),
      t(['Operating assumptions','Selected case'],[
        ['Vacancy',pct(values.vacancy)],['Absorption / month',num(values.absorption_units_per_month,1)],['Annual rent growth',pct(values.rent_growth)],
        ['Annual expense growth',pct(values.expense_growth)],['Concession months',num(values.concession_months,1)],
      ],[3.68,2.32],{x:6.75,h:.43}),
    ]);
    if(audience!=='bank') capitalPages();
    for(const [i,group] of chunks(annual,9).entries()){
      page('cashflow','Returns',`Annual cash flow${annual.length>9?` · ${i+1}`:''}`,'Rolled directly from monthly cash flow, with month 0 shown at closing.',[
        t(['Year','Spend + fees + carry','Loan draws','Interest','NOI','Net exit','Equity cash flow'],group.map(y=>[
          y.year===0?'Closing':String(y.year),usd(y.spend),usd(y.draw),usd(y.interest),usd(y.noi),usd(y.net),usd(y.cf),
        ]),[1.10,2.28,1.74,1.49,1.65,1.77,2.15],{h:.38,size:11}),
      ],'Equity cash flow is the modeled levered balance before the LP/GP allocation. Displayed dollars are rounded.');
    }
    page('returns','Returns','Project and LP returns','Levered project returns and LP results are not interchangeable. These are results of the same case and same cash flows.',[
      t(['Metric','Project','LP'],[
        ['Contributions',usd(r.equity),usd(w.lp.invested)],['Distributions',usd(r.distributions),usd(w.lp.distributed)],
        ['Profit',usd(r.profit),usd(w.lp.profit)],['IRR',pct(r.irr),pct(w.lp.irr)],['Equity multiple',ratio(r.multiple),ratio(w.lp.multiple)],
      ],[4.70,3.74,3.74],{h:.48,bold:[3,4]}),
    ],'IRR is not shown when the model cannot establish it. Returns are not guarantees.');
    page('waterfall','Returns','Sponsor and LP waterfall','The model returns accrued preferred return and capital before splitting the remaining investor pool and sponsor promote.',[
      t(['Modeled waterfall term','Selected case'],[
        ['GP co-invest share',pct(values.gp_coinvest_pct)],['Preferred return',pct(values.pref_rate)],
        ['Tier 2 investor-pool hurdle',pct(values.tier2_hurdle_irr)],['Tier 2 / Tier 3 pool shares',`${pct(values.tier2_lp_share)} / ${pct(values.tier3_lp_share)}`],
      ],[3.87,2.07],{h:.44}),
      t(['Sponsor outputs','Selected case'],[
        ['GP contributions',usd(w.gp.invested)],['GP distributions including promote',usd(w.gp.distributed)],
        ['Promote',usd(w.promote)],['Asset management fees',usd(w.amFees)],['Unreturned capital / unpaid pref',`${usd(w.unpaid.capital)} / ${usd(w.unpaid.pref)}`],
      ],[4.02,1.98],{x:6.75,h:.44}),
    ],'Modeled economics, not executed terms. The modeled investor pref is not a separate preferred equity financing commitment.');
  }
  const source = input.sources;
  if (source && (source.market_rent.length || source.comps.length)) {
    const labels = UNIT_TYPES.map(type=>{
      const metro=source.market_rent.find(r=>r.unit_type===type && r.area==='metro');
      const comp=source.comps.flatMap(c=>c.unit_rows??[]).filter(u=>u.unit_type===type && (u.rent_month??0)>0)
        .map(u=>u.rent_month!).sort((a,b)=>a-b);
      const mid=comp.length ? (comp[Math.floor(comp.length/2)]!+comp[Math.floor((comp.length-1)/2)]!)/2 : null;
      return [UNIT_LABEL[type],num(comp.length),usd(mid),usd(metro?.rent_month),metro?.as_of??'—',
        usd(ready && monthly.model.program.units[type] ? monthly.values[`rent_${type}`] : null)];
    });
    page('rental_market','Market evidence','Rent benchmarks and modeled assumptions',
      'Comp median and metro asks are market reference points. The final column only shows the selected Financials case.',[
      t(['Unit type','Comp observations','Median comp ask','Metro ask','Metro as of','Modeled rent'],labels,
        [2.12,2.12,2.16,1.8,1.98,2.0],{h:.46}),
    ], 'Monthly asking rents. Each comp unit-type record is one observation. No concessions are deducted.');
  }
  slides.push(...supporting);
  const diligence = input.openDiligence ?? [];
  const gaps=[
    ...(!ready?[monthly.reason]:[]),
    ...(!geometry.site?['No keyed site geometry is available.']:[]),
    ...(!bld.length?['There is no revision-bound building schedule.']:[]),
    ...(!cover?['No revision-matched massing image is available.']:[]),
    ...bld.filter(b=>b.apartments&&!b.plan).map(b=>`Building ${b.tag}: no supported typical floorplate.`),
    ...geometry.facilities.filter(g=>!g.levels.length || g.levels.some(l=>!l.plan)).map(g=>`Garage ${g.key}: some or all level geometry is missing.`),
    'Special residential levels and field verification are not established by typical test fits.',
    ...(audience==='mezz'||audience==='pref'?['Audience-specific tranche terms are not modeled.']:[]),
  ];
  for(const [i,group] of chunks([...diligence,...gaps],9).entries()){
    page('risks','Diligence',`Open items${diligence.length+gaps.length>9?` · ${i+1}`:''}`,
      'Concept drawings and underwriting assumptions do not establish building approval, constructability or operational parking.',[
      t(['Open for diligence'],group.map(item=>[item]),[12.18],{h:.39}),
    ]);
  }
  const referenceBuilding=bld.filter(b=>b.apartments && b.plan).sort((a,b)=>(b.fit??0)-(a.fit??0))[0];
  for(const b of bld){
    if(!b.apartments) continue;
    const floorMix=b.siteMix?.map(r=>`${UNIT_LABEL[r.type as keyof typeof UNIT_LABEL]??r.type} ${num(r.count)}`).join(' · ') || '—';
    page('floor_plans',b===referenceBuilding?'Development plan':'Building appendix',`Building ${b.tag} · Typical residential plate`,
      b.plan?'Geometry from Building Stack. Repetition is a concept feasibility assumption, not a level-by-level design.':'No supported room-fit plate is available for this building.',[
      ...(b.plan ? [image(.60,2.06,8.46,4.30,{src:b.plan},'contain')] : [body('The plan has a building record, but does not provide sufficient typical-floor geometry.',.62,2.58,7.9,1.3,17)]),
      rect(9.17,2.14,3.58,4.15,wash),
      text(9.33,2.28,3.26,.32,`${num(b.fit)} fitted / ${num(b.outlines)} outlines`,14,{color:green,bold:true}),
      body(`${num(b.residentialStories)} assumed residential levels\nSite mix  ${floorMix}\nTypical fit  ${fromRecord(b.fitted)}`,9.33,2.76,3.24,1.13,11),
      body(`Hall ${num(b.corridor,1)} ft · ${b.usingContext?'Planner Context':'concept defaults'}\nS stair (${num(b.stairs)}) · E lift bank (${num(b.elevatorBanks)})\nM service · O outline only · tan dash optional space\nGreen entries · blue modeled windows`,9.33,4.08,3.25,1.35,11),
      body(Object.entries(b.exceptions).sort((a,c)=>c[1]-a[1]).slice(0,2).map(([reason,count])=>`${count} · ${reason}`).join('\n') || 'Separate non-typical plans not substantiated.',9.33,5.50,3.24,.68,9),
    ],'Reserved cores and drawn access do not certify egress or accessible routes. No furniture is included.',b===referenceBuilding?representative:appendix);
    if (b.floorSchedule.length && b.floorSchedule.length <= 13 && b.roofFt) {
      const base=Math.min(0,...b.floorSchedule.map(l=>l.baseFt));
      const max=Math.max(b.roofFt,...b.floorSchedule.map(l=>l.baseFt));
      const scale=3.5/Math.max(1,max-base), y=(e:number)=>6.04-(e-base)*scale;
      const levels=b.floorSchedule.filter(l=>l.kind==='housing' || !l.separatesDeck);
      const floorBars=levels.flatMap((l,i)=>{
        const top=levels[i+1]?.baseFt??b.roofFt!;
        if(top<=l.baseFt)return [];
        const h=y(l.baseFt)-y(top), at=y(top);
        return [rect(1.28,at,6.66,Math.max(.02,h-.015),l.kind==='housing'?'C9DCCB':'DDD2E4'),
          text(1.47,at+.01,6.27,Math.max(.16,h-.022),l.label,h>.29?11:8,{color:green,valign:'middle',bold:true})];
      });
      const deckBars=b.floorSchedule.filter(l=>l.separatesDeck).map((l,i)=>({l,x:i%2===0?8.35:10.55}));
      page('design','Building appendix',`Building ${b.tag} · Section diagram`,
        b.garage?`Housing and ${b.garage} deck levels use the stack model. Split garage slabs are marked separately.`:'Residential stack from the building model. Garage geometry is shown separately unless the model establishes an overlay.',
        [...floorBars,
          rect(1.00,y(0),11.26,.015,'648276'),
          text(.62,y(0)-.20,.63,.20,'Grade',8,{color:soft}),
          ...deckBars.flatMap(({l,x})=>[
            rect(x,y(l.baseFt),2.15,.022,'8C6D9B'),
            body(l.label,x,y(l.baseFt)-.28,2.12,.27,9),
          ]),
          body(`Green · residential massing
Purple · parking or separate garage slabs`,8.35,2.35,4.18,.66,12),
        ],'Diagrammatic section. Relative model heights only. No transfer slab, ramp, or egress is inferred.',appendix);
    }
    for(const [i,group] of chunks(b.floorSchedule,10).entries()){
      page('design','Building appendix',`Building ${b.tag} · Vertical stack${b.floorSchedule.length>10?` · ${i+1}`:''}`,
        b.garage?`Over ${b.garage}. Garage floor references use that facility’s keys.`:'Parking is only linked where the stack model establishes an overlay.',[
        t(['Level','Model base above local grade (ft)','Plan evidence'],group.slice().reverse().map(l=>[
          l.label,num(l.baseFt,1),l.kind==='parking'?(b.garage?`See ${b.garage} facility levels`:'Parking story reservation · no verified garage link'):'Typical residential study only · no separate level plan',
        ]),[3.0,3.58,5.60],{h:.34,left:[0,2]}),
      ],'Model elevation is relative to local grade. This is a stack schedule, not a surveyed building section.',appendix);
    }
  }
  const exemplars=new Map<string,{tag:string;src:string}>();
  for(const b of bld) for(const [type,src] of Object.entries(b.exemplars)) if(!exemplars.has(type)) exemplars.set(type,{tag:b.tag,src});
  for(const [i,group] of chunks(UNIT_TYPES.flatMap(type=>exemplars.get(type)?[{type,...exemplars.get(type)!}]:[]),2).entries()){
    page('floor_plans','Building appendix',`Room layouts · ${i+1}`,'Representative unit fits taken from the building plates. Labels describe the room uses. No furniture is shown.',
      group.flatMap(({type,tag,src},j)=>[
        text(.62+j*6.15,2.16,5.83,.42,`${UNIT_LABEL[type]} · Building ${tag}`,16,{color:green,bold:true}),
        image(.59+j*6.15,2.63,5.92,3.72,{src},'contain'),
      ]),'Concept plans only. Dashed openings and blue windows are shown where modeled.',appendix);
  }
  const referenceGarage=geometry.facilities.find(g=>g.levels.some(l=>l.plan));
  const referenceDeck=referenceGarage?.levels.find(l=>l.plan);
  for(const g of geometry.facilities){
    if(!g.levels.length){
      page('design','Parking appendix',`${g.key} · ${g.name}`,'The facility has no level data in the current planner model.',[
        body('No level plan, stall breakdown, or vertical route is inferred.',.62,2.65,11,1,16),
      ],g.access,appendix);
    }
    for(const [i,group] of chunks(g.levels,9).entries()){
      page('design','Parking appendix',`${g.key} · Level schedule${g.levels.length>9?` · ${i+1}`:''}`,
        `${g.name} · ${g.provenance.replace(/_/g,' ')} · ${g.access}`,[
        t(['Level','Elevation ft','Drawn stalls','Reported / allocation','Reachable','Plate evidence'],group.map(l=>[
          l.label,l.datum==='grade'?num(l.elevation,1):'—',num(l.drawn),num(l.candidate),num(l.modeledReachable),l.plan?'Model slab outlined':'No slab geometry',
        ]),[2.70,1.20,1.35,1.82,1.43,3.68],{h:.39,left:[0,5]}),
      ],g.rampPairs.length?`${num(g.rampPairs.length)} modeled ramp connection(s) have both landings. Operability is not field verified.`:'No ramp link with both landings is substantiated. No cross-deck route is implied.',appendix);
    }
    for(const l of g.levels.filter(l=>l.plan)){
      page('design',l===referenceDeck?'Development plan':'Parking appendix',`${g.key} · ${l.label}`,`Modeled garage plate · ${l.datum==='grade' && l.elevation!=null ? `${num(l.elevation,1)} ft relative to local grade`:'grade datum unresolved'}`,[
        image(.59,2.09,9.2,4.30,{src:l.plan!},'contain'),
        rect(9.94,2.28,2.81,3.26,wash),
        text(10.09,2.48,2.49,.60,`Drawn stalls  ${num(l.drawn)}`,13,{color:green,bold:true}),
        body(`Green stall shapes · modeled footprints
Dashed interior · slab openings${l.modeledRamps ? '\nOchre dashed · modeled ramp' : ''}${l.modeledPedestrianRoutes ? '\nBlue dashed · modeled resident walk' : ''}`,10.09,3.18,2.49,1.79,12),
      ],'Drawing exhibits do not establish operational clearance or construction approval.',l===referenceDeck?representative:appendix);
    }
  }
  if(ready){
    for(const [i,group] of chunks(monthly.sources,10).entries()){
      page('basis','Underwriting appendix',`Selected assumptions · ${i+1}`,'Values are frozen for the selected case. Source dates are shown only where available.',[
        t(['Input','Case value','Registry / source','As of'],group.map(s=>[
          s.label,s.unit==='pct'?pct(monthly.values[s.key]):num(monthly.values[s.key],['multiple','per100'].includes(s.unit)?2:0),
          s.edited?'Entered override':`${s.ref}${s.proxy?' · proxy':''}`,s.asOf??'—',
        ]),[4.06,1.49,5.15,1.48],{h:.34,size:10,left:[0,2,3]}),
      ],'The proforma workbook retains editable inputs and full model precision.',appendix);
    }
  }
  page('basis','Package record','Plan and pricing provenance','These are the identities captured for the package. Reopen the preview after changing the plan or the case.',[
    t(['Identity','Value'],[
      ['Parcel',identity.parcel],['Scheme',identity.scheme],['Plan revision',identity.revision],['Planner context',identity.context??'Unavailable'],
      ['Apartment OM / financial model','apartment-om-v1 / monthly development model v5'],
      ['Pricing engine release',identity.pricingVersion??'Not available'],['Data release / assumption set',`${identity.sourceRelease??'Not available'} / ${identity.assumptionSet??'Not available'}`],['Media revision',identity.mediaRevision],
      ['Engine request options',`Hold ${num(identity.pricingOptions.hold_years)} yr · market stats ${identity.pricingOptions.use_market_stats==null?'—':identity.pricingOptions.use_market_stats?'on':'off'}`],
    ],[3.40,8.78],{h:.38,size:11,left:[0,1]}),
  ],undefined,appendix);
  const insertion=slides.findIndex(s=>s.kind==='sources_uses' || s.kind==='unit_mix' || s.kind==='risks');
  if(insertion>=0) slides.splice(insertion,0,...representative);
  else slides.push(...representative);
  return {slides:[...slides,...appendix],gaps};
}
