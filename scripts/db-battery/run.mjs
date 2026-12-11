// DB acceptance battery — the SOLVER-side merge gate (audit 2026-07-21 CC-1).
//
// TWO layers since order-6 (2026-07-28), matching the server split:
//  1. CAPTURE FLOORS run against fn_generate_mf_site_plan_v2_search — the
//     search core (deep/persist path) that SET those floors. floors.json
//     floors only ratchet UP. Capture = metrics gfa / fn_max_buildout.max_gsf,
//     computed from raw numbers, never parsed from display strings.
//  2. SEED-DEFAULT SMOKE runs against fn_generate_mf_site_plan_v2 — the
//     instant deterministic seed generator users actually hit first. Asserted
//     for SHAPE and SANITY (no unexpected error, ≥1 structure, native single
//     polygons, numeric gsf); its capture is advisory (metrics.capture_pct),
//     not floored — an instant seed is not the deep solve.
//
// Scope note: this gate checks NUMBERS and ERRORS at the solver boundary.
// Geometry validity (overlaps, containment) is the visual fixture-gate's job
// (scripts/visual-battery) — the two compose.
//
// Env:
//   BATTERY_SUPABASE_URL       PostgREST base (e.g. https://<ref>.supabase.co)
//   BATTERY_SUPABASE_ANON_KEY  anon key (read-only RPCs; publishable class)
//   COHORT_INDEX               optional override for the rotating pick
//   GITHUB_STEP_SUMMARY        set by Actions: the numbers are also written there as a table
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { verdictMismatch } from './refusal.mjs';
import { formatSummary, retryWarning } from './summary.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const URL_BASE = process.env.BATTERY_SUPABASE_URL;
const ANON = process.env.BATTERY_SUPABASE_ANON_KEY;
if (!URL_BASE || !ANON) {
  console.error('BATTERY_SUPABASE_URL / BATTERY_SUPABASE_ANON_KEY not set — cannot run the DB battery.');
  process.exit(2);
}

const floors = JSON.parse(fs.readFileSync(path.join(HERE, 'floors.json'), 'utf8'));
const FIXED = Object.keys(floors).filter(k => /^\d+$/.test(k)).map(Number);

// One rotating cohort parcel per day (deterministic — no CI flake), asserted
// for "no unexpected error" only: floors need a history before they exist.
const cohort = JSON.parse(
  fs.readFileSync(path.join(HERE, '..', 'visual-battery', 'cohort.json'), 'utf8')
);
const dayOfYear = Math.floor((Date.now() - Date.UTC(new Date().getUTCFullYear(), 0, 0)) / 864e5);
const cohortPick = cohort[(Number(process.env.COHORT_INDEX ?? dayOfYear)) % cohort.length];

async function rpc(fn, args, timeoutMs = 90_000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${URL_BASE}/rest/v1/rpc/${fn}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        apikey: ANON,
        authorization: `Bearer ${ANON}`,
      },
      body: JSON.stringify(args),
      signal: ctrl.signal,
    });
    const body = await res.json().catch(() => null);
    if (!res.ok) throw new Error(`${fn} HTTP ${res.status}: ${JSON.stringify(body)?.slice(0, 200)}`);
    return body;
  } finally {
    clearTimeout(t);
  }
}

// Verdict-class refusals are legitimate solver outputs, not battery failures.
const ALLOWED_VERDICTS = new Set(['planner_generation_not_allowed']);

// A floor is a capture percentage (number) or a VERDICT floor (object with
// expectVerdict): the honest answer on that parcel is the refusal, and the
// gate asserts the refusal's buildability verdict (+ suggested typology).
const isVerdictFloor = f => f != null && typeof f === 'object' && typeof f.expectVerdict === 'string';

async function solveParcel(fid, generatorFn = 'fn_generate_mf_site_plan_v2_search') {
  const compile = await rpc('fn_compile_planner_context', {
    p_ogc_fid: fid, p_use: 'multi_family', p_user_intent: null,
  });
  if (!compile || compile.error) {
    return { fid, error: `compile failed: ${compile?.error ?? 'empty response'}` };
  }
  const solve = await rpc(generatorFn, {
    p_ogc_fid: fid, p_typology: 'multifamily', p_seed: 1, p_pins: null,
    p_parent: null, p_persist: false, p_context_id: compile.context_id,
  });
  if (!solve) return { fid, error: 'solve returned empty response' };
  if (solve.error && !ALLOWED_VERDICTS.has(solve.error)) {
    return { fid, error: `solver error: ${solve.error}` };
  }
  if (solve.error) return { fid, verdict: solve.error, solve };
  // Legacy search family reports metrics.gfa_sqft; seed family reports gsf.
  const gfa = solve.metrics?.gfa_sqft ?? solve.metrics?.gsf;
  if (typeof gfa !== 'number' || !(solve.buildings?.length > 0)) {
    return { fid, error: `no plan produced (generation: ${solve.generation ?? 'unknown'})` };
  }
  // The frontier read is a sub-call of the verdict — one transient failure
  // must not red the gate (the 2026-07-23 480089 false alarm). Retry once
  // and LABEL the failure so transient vs shape-change is legible in CI.
  let mb;
  let mbErr = 'not attempted';
  for (let attempt = 0; attempt < 2 && mbErr !== null; attempt++) {
    try {
      mb = await rpc('fn_max_buildout', { p_ogc_fid: fid, p_typology: 'multifamily' });
      // Label the VALUE, not just absence: the 2026-07-23 18:12 red was an
      // intermittently non-number max_gsf during live edits of the frontier
      // fn — "unknown" hid it. A wrong type is an upstream contract break;
      // we name it, never coerce it.
      const v = mb?.max_gsf;
      mbErr = typeof v === 'number' && v > 0
        ? null
        : `max_gsf=${JSON.stringify(v)} (${typeof v})`;
    } catch (e) {
      mbErr = String(e).slice(0, 120);
    }
  }
  // MAX-1 (2026-12-10): the denominator is the floor area the engine is trying to build,
  // read from fn_mf_capture_basis. With training.ai_config mf_capture_basis.objective_aware
  // false (as shipped) it returns fn_max_buildout.max_gsf, so the gate reads exactly as
  // before. If the basis call fails, the gate falls back to max_gsf and says so.
  let maxGsf = mb?.max_gsf;
  let basis = 'max_gsf';
  try {
    const cb = await rpc('fn_mf_capture_basis', { p_ogc_fid: fid, p_typology: 'multifamily' });
    if (typeof cb?.target_gsf === 'number' && cb.target_gsf > 0) {
      maxGsf = cb.target_gsf;
      basis = cb.basis ?? 'capture_basis';
    } else {
      basis = `max_gsf (capture basis answered ${JSON.stringify(cb?.error ?? cb?.target_gsf)})`;
    }
  } catch (e) {
    basis = `max_gsf (capture basis unavailable: ${String(e).slice(0, 80)})`;
  }
  const capture = typeof maxGsf === 'number' && maxGsf > 0 ? (gfa / maxGsf) * 100 : null;
  return { fid, gfa, maxGsf, basis, capture, mbErr, bars: solve.buildings.length };
}

const seedRead = new Map();
/** Layer 2: the seed DEFAULT (what users hit first) — shape + sanity, no
 *  capture floor. Every failure path is named 'seed-default' so a red here
 *  never reads as a search-core floor regression. */
async function seedDefaultCheck(fid, floor) {
  const compile = await rpc('fn_compile_planner_context', {
    p_ogc_fid: fid, p_use: 'multi_family', p_user_intent: null,
  });
  if (!compile || compile.error) return `compile failed: ${compile?.error ?? 'empty response'}`;
  const solve = await rpc('fn_generate_mf_site_plan_v2', {
    p_ogc_fid: fid, p_typology: 'multifamily', p_seed: 1, p_pins: null,
    p_parent: null, p_persist: false, p_context_id: compile.context_id,
  });
  if (!solve) return 'empty response';
  if (isVerdictFloor(floor)) {
    const bad = verdictMismatch(floor, solve);
    if (bad) return bad;
    console.log(`OK   ${fid} seed-default — refused as expected: '${floor.expectVerdict}'${floor.expectSuggestedTypology ? `, suggests ${floor.expectSuggestedTypology}` : ''}`);
    seedRead.set(fid, `refused as expected (${floor.expectVerdict})`);
    return null;
  }
  if (solve.error && !ALLOWED_VERDICTS.has(solve.error)) return `error: ${solve.error}`;
  if (solve.error) return `verdict '${solve.error}' on a floor parcel`;
  const structures = solve.buildings ?? [];
  if (structures.length === 0) return 'no structures';
  const broken = structures.find(b => b?.geom_2274?.type !== 'Polygon' || b?.is_single_polygon === false);
  if (broken) {
    return `structure ${broken.structure_id ?? '?'} not a native single polygon (type=${broken?.geom_2274?.type}, is_single_polygon=${broken?.is_single_polygon})`;
  }
  // the floor area under either name: the seed family says gsf, the max-buildout family gfa_sqft.
  // A plan that reports its area under the other name is not a plan without one (553450, 2026-11-23).
  const gsf = solve.metrics?.gsf ?? solve.metrics?.gfa_sqft;
  if (typeof gsf !== 'number' || gsf <= 0) return `metrics.gsf=${JSON.stringify(solve.metrics?.gsf)} and metrics.gfa_sqft=${JSON.stringify(solve.metrics?.gfa_sqft)}`;
  const cap = solve.metrics?.capture_pct;
  console.log(`OK   ${fid} seed-default — ${structures.length} structure(s), gsf ${gsf}${typeof cap === 'number' ? `, capture ${cap}% (advisory)` : ''}`);
  seedRead.set(fid, `${structures.length} ${structures.length === 1 ? 'building' : 'buildings'}, ${gsf.toLocaleString('en-US')} sq ft${typeof cap === 'number' ? `, capture ${cap}% (advisory)` : ''}`);
  return null;
}

const failures = [];
// What the job summary reports (summary.mjs): one record per floor parcel, and one line
// per other check. The console lines below are the record of the run; these mirror them.
const parcelRows = new Map();
const rowFor = fid => parcelRows.get(fid) ?? parcelRows.set(fid, { fid }).get(fid);
const otherChecks = [];
const noteOther = (check, ok, detail) => otherChecks.push({ check, ok, detail });
for (const fid of FIXED) {
  const row = rowFor(fid);
  const floor = floors[String(fid)];
  try {
    const seedFail = await seedDefaultCheck(fid, floor);
    if (seedFail) {
      failures.push(`${fid}: seed-default ${seedFail}`);
      console.log(`FAIL ${fid} seed-default — ${seedFail}`);
    }
    noteOther(`${fid} first plan (seed default)`, !seedFail, seedFail ?? seedRead.get(fid));
  } catch (e) {
    failures.push(`${fid}: seed-default ${String(e).slice(0, 160)}`);
    console.log(`FAIL ${fid} seed-default — ${String(e).slice(0, 160)}`);
    noteOther(`${fid} first plan (seed default)`, false, String(e).slice(0, 160));
  }
  // A failure before the capture is measured still shows as a failed row.
  row.capture = isVerdictFloor(floor) ? { ok: false, refusal: floor.expectVerdict } : { ok: false, floor };
  try {
    const r = await solveParcel(fid);
    if (r.error) {
      failures.push(`${fid}: ${r.error}`);
      console.log(`FAIL ${fid} — ${r.error}`);
      continue;
    }
    if (isVerdictFloor(floor)) {
      // The honest answer on this parcel is the refusal — assert the verdict
      // itself, so a plan appearing (the parcel became buildable) or the
      // verdict changing is as loud as a capture regression.
      const bad = verdictMismatch(floor, r.verdict ? r.solve : { error: null });
      if (bad) {
        failures.push(`${fid}: ${bad}`);
        console.log(`FAIL ${fid} — ${bad}`);
      } else {
        console.log(`OK   ${fid} — refused as expected: '${floor.expectVerdict}'${floor.expectSuggestedTypology ? `, suggests ${floor.expectSuggestedTypology}` : ''}`);
        row.capture.ok = true;
      }
      continue;
    }
    if (r.verdict) {
      // A FLOOR parcel refusing is a floor regression, and it must say so —
      // verdict records previously fell through to the capture check and
      // printed the blind "unknown" (the 480089 mystery, solved).
      failures.push(`${fid}: solver verdict '${r.verdict}' where floor ${floor}% expected`);
      console.log(`FAIL ${fid} — verdict '${r.verdict}' where floor ${floor}% expected`);
      continue;
    }
    const cap = r.capture == null ? null : Math.round(r.capture * 10) / 10;
    row.capture = { ok: r.capture != null && !(r.capture < floor - 0.05), pct: cap, floor, gfa: r.gfa, target: r.maxGsf, basis: r.basis };
    if (r.capture == null) {
      failures.push(`${fid}: capture not computable (fn_max_buildout: ${r.mbErr ?? 'unknown'})`);
      console.log(`FAIL ${fid} — capture not computable (fn_max_buildout: ${r.mbErr ?? 'unknown'})`);
    } else if (r.capture < floor - 0.05) {
      failures.push(`${fid}: capture ${cap}% below the floor ${floor}%`);
      console.log(`FAIL ${fid} — capture ${cap}% < floor ${floor}% (gfa ${r.gfa} / target ${r.maxGsf} [${r.basis}], ${r.bars} bars)`);
    } else {
      console.log(`OK   ${fid} — capture ${cap}% ≥ floor ${floor}% (gfa ${r.gfa} / target ${r.maxGsf} [${r.basis}], ${r.bars} bars)`);
    }
  } catch (e) {
    failures.push(`${fid}: ${String(e).slice(0, 200)}`);
    console.log(`FAIL ${fid} — ${String(e).slice(0, 200)}`);
  }
}

// Layer 2b (2026-12-10, MAX-1): HOMES floors on the plan people see. The owner's rule
// is the most homes the site holds by right, so the app plan
// (fn_generate_mf_site_plan_v2_app, fresh, not persisted) must hold at least minHomes.
// floors.json.homes: { "<fid>": { "minHomes": n } }. Ratchets UP like the capture floors.
const homesFloors = floors.homes ?? {};
for (const fid of Object.keys(homesFloors).filter(k => /^\d+$/.test(k)).map(Number)) {
  const minHomes = homesFloors[String(fid)]?.minHomes;
  const homes = rowFor(fid).homes = { ok: false, floor: minHomes, retried: false };
  const timedAppPlan = async (args, key) => {
    const t0 = Date.now();
    try {
      return await rpc('fn_generate_mf_site_plan_v2_app', args);
    } finally {
      homes[key] = (Date.now() - t0) / 1000;
    }
  };
  try {
    const compile = await rpc('fn_compile_planner_context', { p_ogc_fid: fid, p_use: 'multi_family', p_user_intent: null });
    if (!compile || compile.error) throw new Error(`compile failed: ${compile?.error ?? 'empty response'}`);
    // The app plan on 553450 takes about 16 s against the browser role's 20 s statement limit
    // (measured as the owner 2026-12-10 with the parking switch on: 16.0 s, 110 homes). Right after
    // the capture layer's two runs on the same parcel it can cross the limit, so a statement
    // timeout (57014) is tried once more and said so; a second timeout still fails the floor.
    const planArgs = {
      p_ogc_fid: fid, p_typology: 'multifamily', p_seed: 1, p_pins: null,
      p_parent: null, p_persist: false, p_context_id: compile.context_id,
    };
    // The retry stays, but it is never silent (PROC-2): both times are reported, as a warning
    // on the run and in the job summary, because a retry can hide a slowdown people would hit.
    let plan;
    try {
      plan = await timedAppPlan(planArgs, 'elapsedS');
    } catch (e) {
      if (!String(e).includes('57014')) throw e;
      homes.retried = true;
      homes.firstAttemptS = homes.elapsedS;
      homes.elapsedS = undefined;
      console.log(`RETRY ${fid} homes — app plan hit the statement timeout once; trying again`);
      try {
        plan = await timedAppPlan(planArgs, 'elapsedS');
      } finally {
        console.log(retryWarning({ fid, firstAttemptS: homes.firstAttemptS, secondAttemptS: plan ? homes.elapsedS : undefined }));
      }
    }
    const units = plan?.metrics?.units;
    homes.units = units;
    homes.ok = !plan?.error && typeof units === 'number' && units >= minHomes;
    if (plan?.error) {
      failures.push(`${fid}: homes floor, app plan error '${plan.error}'`);
      console.log(`FAIL ${fid} homes — app plan error '${plan.error}'`);
    } else if (typeof units !== 'number' || !(units >= minHomes)) {
      failures.push(`${fid}: app plan holds ${units} homes, below the homes floor ${minHomes}`);
      console.log(`FAIL ${fid} homes — ${units} < floor ${minHomes}`);
    } else {
      console.log(`OK   ${fid} homes — ${units} ≥ floor ${minHomes} (app plan, gfa ${plan?.metrics?.gfa_sqft ?? plan?.metrics?.gsf})`);
    }
  } catch (e) {
    failures.push(`${fid}: homes floor ${String(e).slice(0, 160)}`);
    console.log(`FAIL ${fid} homes — ${String(e).slice(0, 160)}`);
  }
}

// Layer 3 (2026-09-03): the SUBDIVISION generator — fn_generate_subdivision_safe on
// the floor parcels in floors.json.subdivision (lot floor ratchets UP; the hazard
// carve must have run: coverage 'ingested', % held out ≥ the floor), plus one
// rotating single-family cohort parcel (sf_cohort.json) asserted for "no
// unexpected error" and "hazard layers ingested" only.
const SUBDIV_ALLOWED = new Set(['parcel_too_narrow_for_a_street_and_a_lot', 'parcel_mostly_in_flood_hazard_or_wetland']);
const subdivisionRead = new Map();
const subdivisionDetail = (fid, floor) => {
  const m = subdivisionRead.get(fid);
  if (!m) return 'no answer';
  const parts = [];
  if (typeof m.lots === 'number') parts.push(floor ? `${m.lots} lots against a floor of ${floor.minLots}` : `${m.lots} lots (advisory, no floor yet)`);
  if (typeof m.pct_land_hazard === 'number') parts.push(`${m.pct_land_hazard}% of the land held out for flood and wetland${typeof floor?.minPctHazard === 'number' ? ` against at least ${floor.minPctHazard}%` : ''}`);
  if (typeof floor?.maxCrossingFt === 'number') parts.push(`streets cross ${Number(m.greenway_crossing_ft ?? 0)} ft of held-out land against a ceiling of ${floor.maxCrossingFt} ft`);
  return parts.join('; ') || 'answered, hazard layers ingested';
};
async function subdivisionCheck(fid, floor) {
  const r = await rpc('fn_generate_subdivision_safe', { p_ogc_fid: fid });
  if (!r) return 'empty response';
  subdivisionRead.set(fid, r.metrics ?? {});
  if (r.error && String(r.error).startsWith('exception:')) return `generator exception: ${String(r.error).slice(0, 140)}`;
  if (r.error && !SUBDIV_ALLOWED.has(r.error)) return `error: ${r.error}`;
  const m = r.metrics ?? {};
  if (m.hazard_layer_coverage !== 'ingested') return `hazard layers not ingested for the parcel (coverage=${m.hazard_layer_coverage ?? 'none'})`;
  if (floor) {
    if (r.error) return `refused ('${r.error}') on a floor parcel`;
    if (!(m.lots >= floor.minLots)) return `lots ${m.lots} below the floor ${floor.minLots}`;
    if (typeof floor.minPctHazard === 'number' && !(m.pct_land_hazard >= floor.minPctHazard)) {
      return `held-out hazard ${m.pct_land_hazard}% below the floor ${floor.minPctHazard}% (the floodplain/wetland carve did not hold)`;
    }
    // v1.2: the streets stop at the greenway unless through-access is read — the held-out land
    // they cross stays under the ceiling (a culvert, never a bridge on an assumed access)
    if (typeof floor.maxCrossingFt === 'number' && !(Number(m.greenway_crossing_ft ?? 0) <= floor.maxCrossingFt)) {
      return `streets cross ${m.greenway_crossing_ft} ft of held-out land, over the ${floor.maxCrossingFt}-ft ceiling (the street ran through the greenway)`;
    }
  }
  return null;
}
const subdivFloors = floors.subdivision ?? {};
for (const fid of Object.keys(subdivFloors).filter(k => /^\d+$/.test(k)).map(Number)) {
  try {
    const fail = await subdivisionCheck(fid, subdivFloors[String(fid)]);
    if (fail) { failures.push(`${fid}: subdivision ${fail}`); console.log(`FAIL ${fid} subdivision — ${fail}`); }
    else console.log(`OK   ${fid} subdivision — lots ≥ ${subdivFloors[String(fid)].minLots}, hazards held out ≥ ${subdivFloors[String(fid)].minPctHazard}%`);
    noteOther(`${fid} subdivision`, !fail, fail ?? subdivisionDetail(fid, subdivFloors[String(fid)]));
  } catch (e) {
    failures.push(`${fid}: subdivision ${String(e).slice(0, 160)}`);
    console.log(`FAIL ${fid} subdivision — ${String(e).slice(0, 160)}`);
    noteOther(`${fid} subdivision`, false, String(e).slice(0, 160));
  }
}
try {
  const sfCohort = JSON.parse(fs.readFileSync(path.join(HERE, 'sf_cohort.json'), 'utf8')).fids;
  const sfPick = sfCohort[(Number(process.env.COHORT_INDEX ?? dayOfYear)) % sfCohort.length];
  const fail = await subdivisionCheck(sfPick, null);
  if (fail) { failures.push(`sf cohort ${sfPick}: ${fail}`); console.log(`FAIL sf cohort ${sfPick} — ${fail}`); }
  else console.log(`OK   sf cohort ${sfPick} — subdivision generator answered with hazards ingested (advisory, no floor yet)`);
  noteOther(`${sfPick} subdivision (rotating parcel)`, !fail, fail ?? subdivisionDetail(sfPick, null));
} catch (e) {
  failures.push(`sf cohort: ${String(e).slice(0, 200)}`);
  console.log(`FAIL sf cohort — ${String(e).slice(0, 200)}`);
  noteOther('subdivision (rotating parcel)', false, String(e).slice(0, 200));
}

// Rotating cohort parcel: error-check only.
try {
  const r = await solveParcel(cohortPick);
  if (r.error) {
    failures.push(`cohort ${cohortPick}: ${r.error}`);
    console.log(`FAIL cohort ${cohortPick} — ${r.error}`);
    noteOther(`${cohortPick} apartments (rotating parcel)`, false, r.error);
  } else if (r.verdict) {
    console.log(`OK   cohort ${cohortPick} — verdict ${r.verdict} (legitimate refusal)`);
    noteOther(`${cohortPick} apartments (rotating parcel)`, true, `refused: ${r.verdict}`);
  } else {
    console.log(`OK   cohort ${cohortPick} — capture ${r.capture == null ? 'n/a' : Math.round(r.capture * 10) / 10}% (advisory, no floor yet)`);
    noteOther(`${cohortPick} apartments (rotating parcel)`, true,
      r.capture == null
        ? 'answered with a plan; capture not computable (advisory, no floor yet)'
        : `capture ${Math.round(r.capture * 10) / 10}% (${r.gfa.toLocaleString('en-US')} of ${r.maxGsf.toLocaleString('en-US')} sq ft, ${r.basis}; advisory, no floor yet)`);
  }
} catch (e) {
  failures.push(`cohort ${cohortPick}: ${String(e).slice(0, 200)}`);
  console.log(`FAIL cohort ${cohortPick} — ${String(e).slice(0, 200)}`);
  noteOther(`${cohortPick} apartments (rotating parcel)`, false, String(e).slice(0, 200));
}

// The same numbers as a table on the run's summary page, so a change is seen without
// opening the log. Written before the exit code is decided; a summary that cannot be
// written is a warning, never a changed verdict.
const summary = formatSummary({ parcels: [...parcelRows.values()], others: otherChecks, failures });
if (process.env.GITHUB_STEP_SUMMARY) {
  try {
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
    console.log('\n::group::Job summary (as written to the run page)');
    console.log(summary);
    console.log('::endgroup::');
  } catch (e) {
    console.log(`::warning::solver-floors job summary not written: ${String(e).slice(0, 160)}`);
  }
}

if (failures.length) {
  console.log(`\nDB BATTERY: ${failures.length} failure(s):\n- ${failures.join('\n- ')}`);
  process.exit(1);
}
console.log('\nDB BATTERY: all floors held.');
