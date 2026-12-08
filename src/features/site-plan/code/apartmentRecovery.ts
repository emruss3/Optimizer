import { screenAuthoredFloorEgress, type AuthoredFloorEgress } from './apartmentEgressGeometry';
import { screenCommonCorridor, type CommonCorridorEvidence } from './apartmentCorridor';
import { screenApartmentCore, type ApartmentCoreInput } from './apartmentCore';

export type UnitMix = Readonly<Record<string, number>>;
export interface ApartmentRecoveryCandidate {
  id: string;
  mix: UnitMix;
  /** Measured chargeable floor area, not gross building SF. */
  farAreaSf: number | null;
  grossSf: number;
  /** Includes all modeled eligible/access-linked stalls used for the parking test. */
  reachableStalls: number | null;
  requiredStalls: number | null;
  withinBuildableEnvelope: boolean | null;
  withinHeightAndCoverage: boolean | null;
  /** Physical fit on this exact option, not a target unit schedule or area ratio. */
  roomFit: boolean | null;
  /** Geometry checks beyond this narrow screen, including route remoteness,
   * width, travel/discharge, accessible routes, and required unit layouts. */
  circulationVerified: boolean | null;
  core: ApartmentCoreInput;
  /** Every shared egress corridor segment on this candidate, not its nominal design width. */
  commonCorridors?: readonly CommonCorridorEvidence[];
  authoredEgress?: readonly AuthoredFloorEgress[];
}

const total = (mix: UnitMix) => Object.values(mix).reduce((n, v) => n + v, 0);
const delta = (a: UnitMix,b: UnitMix) => [...new Set([...Object.keys(a),...Object.keys(b)])]
  .reduce((n,k)=>n+Math.abs((a[k]??0)-(b[k]??0)),0);

/** Order materialized design alternatives. Candidate generators are free to
 * re-mix, enlarge, or combine the two, but only verified evidence may win. */
export function rankApartmentRecovery(
  preferred: UnitMix, currentGrossSf: number, allowedFarAreaSf: number | null,
  candidates: readonly ApartmentRecoveryCandidate[],
  lockedMinimums: UnitMix = {},
) {
  const target = total(preferred);
  return candidates.map(c => {
    const problems: string[] = [], pending: string[] = [];
    const check=(ok:boolean|null, description:string)=>{
      if (ok===false) problems.push(description);
      if (ok===null) pending.push(description);
    };
    check(total(c.mix)===target,'Total unit count');
    check(Object.values(c.mix).every(n=>Number.isSafeInteger(n)&&n>=0) &&
      Object.entries(lockedMinimums).every(([type,n])=>(c.mix[type]??0)>=n),'Required unit mix');
    check(c.core.stories.reduce((n,s)=>n+s.dwellings,0)===target,'Story schedule matches program');
    check(c.farAreaSf==null||allowedFarAreaSf==null?null:c.farAreaSf<=allowedFarAreaSf,'Chargeable area within permitted FAR');
    check(c.withinBuildableEnvelope,'Setbacks and buildable envelope');
    check(c.withinHeightAndCoverage,'Height and lot coverage');
    check(c.requiredStalls==null||c.reachableStalls==null?null:c.reachableStalls>=c.requiredStalls,'Reachable parking');
    check(c.roomFit,'Dimensioned room and façade fit');
    check(c.circulationVerified,'Verified egress and accessible circulation');
    if (!c.commonCorridors?.length) check(null,'Measured common corridor widths');
    for (const corridor of c.commonCorridors ?? []) {
      const result=screenCommonCorridor(corridor);
      result.failures.forEach(reason=>check(false,`${result.id} · ${reason}`));
      result.pending.forEach(reason=>check(null,`${result.id} · ${reason}`));
    }
    const core = screenApartmentCore(c.core);
    core.stories.forEach(s=>check(s.status==='reject'?false:s.status==='review'?null:true,`Exit count on story ${s.gradeStory}`));
    core.stories.forEach((s,i)=>{
      const matches=c.authoredEgress?.filter(f=>f.gradeStory===s.gradeStory)??[];
      if (matches.length!==1) {check(null,`Authored exit routes on story ${s.gradeStory}`);return;}
      const report=screenAuthoredFloorEgress(matches[0]!,c.core.stories[i]!.dwellings,s.minimumExits);
      report.failures.forEach(issue=>check(false,`Story ${s.gradeStory} · ${issue}`));
      report.pending.forEach(issue=>check(null,`Story ${s.gradeStory} · ${issue}`));
    });
    check(core.elevatorStatus==='reject'?false:core.elevatorStatus==='review'?null:true,'Elevator and vertical accessibility');
    return {candidate:c, core, problems, pending, viable: !problems.length&&!pending.length,
      mixChange: delta(c.mix,preferred), extraGrossSf:Math.max(0,c.grossSf-currentGrossSf)};
  }).sort((a,b)=>Number(b.viable)-Number(a.viable) ||
    a.problems.length-b.problems.length ||
    a.pending.length-b.pending.length ||
    Number(a.extraGrossSf>0)-Number(b.extraGrossSf>0) ||
    a.mixChange-b.mixChange || a.extraGrossSf-b.extraGrossSf || a.candidate.id.localeCompare(b.candidate.id));
}

/** Small, deterministic same-count mix neighborhood for floorplate solvers.
 * Pin an exact count by supplying the same minimum and maximum for a type. */
export function apartmentMixTrials(
  preferred: UnitMix, ranges: Readonly<Record<string,{min:number;max:number}>>,
  maxMoves = 2, budget = 60,
): UnitMix[] {
  const types = [...new Set([...Object.keys(preferred),...Object.keys(ranges)])].sort();
  const fingerprint = (mix:UnitMix) => types.map(t=>mix[t]??0).join('/');
  const satisfies = (mix:UnitMix) => types.every(t=>{
    const n=mix[t]??0, r=ranges[t];
    return Number.isSafeInteger(n)&&n>=0&&(!r||(r.min<=n&&n<=r.max));
  });
  if (!satisfies(preferred) || !Number.isSafeInteger(maxMoves) || maxMoves<0 ||
      !Number.isSafeInteger(budget) || budget<1) return [];
  const queue: {mix:UnitMix;moves:number}[]=[{mix:preferred,moves:0}];
  const seen=new Set([fingerprint(preferred)]);
  for (let i=0;i<queue.length&&queue.length<budget;i++) {
    const {mix,moves}=queue[i]!;
    if (moves>=maxMoves) continue;
    for (const from of types) for (const to of types) {
      if (from===to || queue.length>=budget || (mix[from]??0)<=0) continue;
      const candidate={...mix,[from]:(mix[from]??0)-1,[to]:(mix[to]??0)+1};
      const key=fingerprint(candidate);
      if (seen.has(key)||!satisfies(candidate)) continue;
      seen.add(key);
      queue.push({mix:candidate,moves:moves+1});
    }
  }
  return queue.map(r=>r.mix);
}

export interface ApartmentTrialEnvelope {
  id: string;
  current: boolean;
}
export interface ApartmentTrial {
  envelopeId: string;
  mix: UnitMix;
}

/** Walk the approved envelope inputs, not an assumed FAR-based rectangle.
 * A caller may pass the current skin, expanded wings, or a revised height.
 * Every materialized trial must return its own parcel and geometry evidence. */
export function planApartmentRecoveryTrials(
  preferred: UnitMix, ranges: Readonly<Record<string,{min:number;max:number}>>,
  envelopes: readonly ApartmentTrialEnvelope[], maxMoves = 2, budget = 60,
): ApartmentTrial[] {
  const choices = apartmentMixTrials(preferred,ranges,maxMoves,budget);
  const envelopesById = [...new Map(envelopes.map(e=>[e.id,e])).values()];
  const current = envelopesById.filter(e=>e.current);
  const expanded = envelopesById.filter(e=>!e.current);
  const trials: ApartmentTrial[] = [];
  if (!choices.length) return trials;
  // Preserve one exact target trial per alternate envelope before remixing all.
  for (const e of [...current,...expanded]) if (trials.length<budget)
    trials.push({envelopeId:e.id,mix:choices[0]!});
  for (const mix of choices.slice(1)) for (const e of [...current,...expanded]) if (trials.length<budget)
    trials.push({envelopeId:e.id,mix});
  return trials;
}
