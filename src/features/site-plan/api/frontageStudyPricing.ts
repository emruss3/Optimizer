import { financialsPlan, fetchPlanFinancials, type Financials, type PricingFetcher } from './planFinancials';

const types=['studio','1br','2br','3br'] as const;
export type FrontagePricingBasis={
  fid:number; sourceRevision:string; studyId:string; grossSf:number; stories:number;
  units:Record<string,number>; stalls:number; parkingTarget:number;
};
export function frontageStudyPlan(b:FrontagePricingBasis):Record<string,unknown>|null {
  const counts=Object.entries(b.units);
  const n=counts.reduce((s,[,v])=>s+v,0);
  if(!Number.isSafeInteger(b.fid)||b.fid<=0||!b.sourceRevision||!b.studyId.startsWith(b.sourceRevision+':')
     ||!Number.isSafeInteger(b.stalls)||!Number.isSafeInteger(b.parkingTarget)||b.parkingTarget<=0||b.stalls<b.parkingTarget
     ||!Number.isFinite(b.grossSf)||b.grossSf<=0||!Number.isSafeInteger(b.stories)||b.stories<=0||n<1||
     counts.some(([k,v])=>!types.some(t=>t===k)||!Number.isSafeInteger(v)||v<0))return null;
  const plan=financialsPlan({kind:'mf',units:n,gsf:b.grossSf,stories:b.stories,stalls:b.stalls,planPattern:'bar'});
  return plan?{...plan,metrics:{...plan.metrics as object,unit_mix:b.units},unit_mix:b.units,plan_revision:b.studyId}:null;
}

/** Separate sensitivity only. Do not feed its response to the active saved
 * option or accept an automatically substituted rent mix. */
export async function priceFrontageStudy(b:FrontagePricingBasis,fetcher?:PricingFetcher):Promise<Financials>{
  const plan=frontageStudyPlan(b);
  if(!plan)return {available:false,reason:'The separate study revision, program and parking screen must reconcile.'};
  const fin=await fetchPlanFinancials(b.fid,plan,{hold_years:5,refinance:true,use_market_stats:true},fetcher);
  if(!fin.available)return fin;
  const modeled=fin.operations?.revenue?.filter(row=>row.line.startsWith('Gross potential rent, '))??[];
  const seen=new Set(modeled.map(row=>row.line.slice('Gross potential rent, '.length)));
  if(fin.units!==Object.values(b.units).reduce((s,v)=>s+v,0)||seen.size!==modeled.length||
     modeled.some(r=>r.units!==(b.units[r.line.slice('Gross potential rent, '.length)]??0))||
     types.some(t=>(b.units[t]??0)>0&&!seen.has(t)))return {available:false,reason:'The pricing engine did not return the drawn unit mix.'};
  return fin;
}
