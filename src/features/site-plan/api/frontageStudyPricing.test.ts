import {expect,it,vi} from 'vitest';
import { priceFrontageStudy, type FrontagePricingBasis } from './frontageStudyPricing';
import type { FinancialsResult } from './planFinancials';

const basis:FrontagePricingBasis={fid:553450,sourceRevision:'base',studyId:'base:frontage-fit:test',
  grossSf:71633.89323,stories:5,units:{studio:10,'1br':36,'2br':23,'3br':1},stalls:122,parkingTarget:105};
const price:FinancialsResult={available:true,units:70,operations:{
  revenue:Object.entries(basis.units).map(([type,units])=>({line:`Gross potential rent, ${type}`,units})),
}};
it('prices the drawn mix separately, using the retained modeled stalls',async()=>{
  const rpc=vi.fn().mockResolvedValue(price);
  expect(await priceFrontageStudy(basis,rpc)).toEqual(price);
  expect(rpc).toHaveBeenCalledWith(553450,{
    metrics:{units:70,gsf:71633.89323,stories:5,stalls:122,unit_mix:basis.units},
    unit_mix:basis.units,plan_pattern:'bar',plan_revision:basis.studyId,
  },{hold_years:5,refinance:true,use_market_stats:true});
});
it('does not call pricing with a mismatched revision or an inadequate parking screen',async()=>{
  const rpc=vi.fn();
  expect(await priceFrontageStudy({...basis,studyId:'previous'},rpc)).toMatchObject({available:false});
  expect(await priceFrontageStudy({...basis,stalls:104},rpc)).toMatchObject({available:false});
  expect(rpc).not.toHaveBeenCalled();
});
it('rejects a returned mix even when the total unit count matches',async()=>{
  const rpc=vi.fn().mockResolvedValue({...price,operations:{revenue:[
    {line:'Gross potential rent, studio',units:14},{line:'Gross potential rent, 1br',units:32},
    {line:'Gross potential rent, 2br',units:23},{line:'Gross potential rent, 3br',units:1},
  ]}});
  expect(await priceFrontageStudy(basis,rpc)).toMatchObject({available:false,reason:expect.stringContaining('drawn unit mix')});
});
