import { readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import { frontageLinesInPlanFrame } from './accessFinding';
import { parcelRingInCanvasMeters, readMfCandidateArchive, seedFamilyPlanToElements, type MfCandidate, type SeedFamilyResponse } from './generateMfPlan';
import { planRevision } from '../scene/buildScene';
import { validatePlanElements } from '../../../engine/validatePlan';
import recovered from './fixtures/meharry-option20-recovered.json';

const db=vi.hoisted(()=>({from:vi.fn(),rpc:vi.fn(),row:vi.fn(),hasSession:vi.fn(async()=>true)}));
vi.mock('../../../lib/supabase',()=>({supabase:{from:db.from,rpc:db.rpc}}));
vi.mock('../../../lib/authSession',()=>({hasSession:db.hasSession}));
const candidate:MfCandidate={
  id:'2b9a28c9-c163-4082-a2f7-bf67ff569e38',createdAt:'2026-12-08T17:00:49Z',seed:1,pins:[],parentId:null,
  metrics:{units:35,stalls:49,gsf:32375},contextId:recovered.context_id,contextHash:null,
  generatorVersion:'mf_frontage_v2',archivedOptionNumber:20,expectedDrawingRevision:'7328defd',
};
const record={
  id:candidate.id,created_at:candidate.createdAt,parent_candidate_id:null,context_id:candidate.contextId,
  generator_version:candidate.generatorVersion,metrics:{...candidate.metrics},
};
function savedRow(data:unknown,error:unknown=null){
  db.from.mockReset();
  db.rpc.mockClear();
  db.row.mockResolvedValue({data,error});
  const query={ select:vi.fn(),eq:vi.fn(),abortSignal:vi.fn(),maybeSingle:db.row };
  query.select.mockReturnValue(query);
  query.eq.mockReturnValue(query);
  query.abortSignal.mockReturnValue(query);
  db.from.mockReturnValue(query);
  return query;
}

it('reconstructs the original Meharry frontage drawing with the captured plan revision without a fresh solve',async()=>{
  const query=savedRow(record);
  const payload=await readMfCandidateArchive(488278,candidate);
  expect(payload).not.toBeNull();
  expect(query.eq.mock.calls).toEqual([['id',candidate.id],['siteplanner_session.parcel_id','488278']]);
  expect(db.rpc).not.toHaveBeenCalled();
  const store=JSON.parse(readFileSync('scripts/visual-battery/fixtures/mock_store.json','utf8'));
  const parcel=store['rpc:get_parcel_by_id:488278:'][0];
  const frontage=store['rpc:fn_parcel_frontage:488278:'];
  expect(payload?.archiveFrame).toEqual({parcel:parcel.geometry,frontage});
  const {elements,metrics}=seedFamilyPlanToElements(payload as unknown as SeedFamilyResponse,{
    parcelRing:parcelRingInCanvasMeters(payload?.archiveFrame?.parcel),frontageLines:frontageLinesInPlanFrame(payload?.archiveFrame?.frontage),
  });
  expect(metrics).toMatchObject({totalUnits:35,totalBuiltSF:32375,stallsProvided:49});
  expect(elements.filter(el=>el.type==='building')).toHaveLength(1);
  expect(validatePlanElements(elements).ok).toBe(true);
  expect(planRevision(elements,{units:metrics?.totalUnits??null,stalls:metrics?.stallsDrawn??metrics?.stallsProvided??null,
    status:metrics?.parkingStatus??null})).toBe('7328defd');
});

it('keeps the existing selection when the account cannot read the saved row or the row does not match',async()=>{
  savedRow(null,{message:'permission denied'});
  await expect(readMfCandidateArchive(488278,candidate)).resolves.toBeNull();
  savedRow({...record,context_id:'unexpected-context'});
  await expect(readMfCandidateArchive(488278,candidate)).resolves.toBeNull();
  savedRow({...record,metrics:{...record.metrics,stalls:56}});
  await expect(readMfCandidateArchive(488278,candidate)).resolves.toBeNull();
  await expect(readMfCandidateArchive(488278,{...candidate,expectedDrawingRevision:'different'})).resolves.toBeNull();
  expect(db.rpc).not.toHaveBeenCalled();
});


it('does not read the member-only archive without a session',async()=>{
  savedRow(record);
  db.hasSession.mockResolvedValueOnce(false);
  await expect(readMfCandidateArchive(488278,candidate)).resolves.toBeNull();
  expect(db.from).not.toHaveBeenCalled();
  expect(db.rpc).not.toHaveBeenCalled();
});
