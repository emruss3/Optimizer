// @vitest-environment node
// run.mjs end to end against a local stand-in for PostgREST: no live call. It
// checks what the live run cannot be asked to show on demand: the retry is
// reported, and a red run still writes its numbers.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import floors from './floors.json';

const RUN = path.join(path.dirname(fileURLToPath(import.meta.url)), 'run.mjs');
const refusal = {
  error: 'planner_generation_not_allowed',
  buildability: { verdict: 'unbuildable_depth', suggested_typology: 'single_family',
    max_inscribed_width_ft: 31.4, min_width_ft: 67.3, envelope_sqft: 8039 },
};
const building = { structure_id: 's', geom_2274: { type: 'Polygon' }, is_single_polygon: true };
// Every plan captures 100% of its target and holds exactly its homes floor, so a floor
// that ratchets up in floors.json does not break this test.
const PLANS = {
  488278: { gfa: 54250, bars: 1, basis: 'most_floor_area' },
  553450: { gfa: 104500, bars: 3, basis: 'most_homes' },
};
const MIN_HOMES = floors.homes['553450'].minHomes;
const SUBDIVISION = floors.subdivision['550510'];

/** @param {{appPlan: Array<'timeout' | number>}} script what each app plan call answers: a timeout, or a home count */
function engine({ appPlan }) {
  const queue = [...appPlan];
  return (fn, { p_ogc_fid: fid }) => {
    const plan = PLANS[fid] ?? { gfa: 50000, bars: 1, basis: 'most_floor_area' };
    switch (fn) {
      case 'fn_compile_planner_context': return [200, { context_id: 'ctx' }];
      case 'fn_generate_mf_site_plan_v2':
      case 'fn_generate_mf_site_plan_v2_search':
        return [200, fid === 480089 ? refusal
          : { buildings: Array(plan.bars).fill(building), metrics: { gfa_sqft: plan.gfa } }];
      case 'fn_max_buildout': return [200, { max_gsf: plan.gfa + 30000 }];
      case 'fn_mf_capture_basis': return [200, { target_gsf: plan.gfa, basis: plan.basis }];
      case 'fn_generate_mf_site_plan_v2_app': {
        const next = queue.shift() ?? floors.homes[fid]?.minHomes;
        return next === 'timeout'
          ? [500, { code: '57014', message: 'canceling statement due to statement timeout' }]
          : [200, { metrics: { units: next, gfa_sqft: plan.gfa } }];
      }
      case 'fn_generate_subdivision_safe':
        return [200, { metrics: { lots: SUBDIVISION.minLots + 1, pct_land_hazard: SUBDIVISION.minPctHazard + 2,
          hazard_layer_coverage: 'ingested', greenway_crossing_ft: 102 } }];
      default: return [404, { message: `no stand-in for ${fn}` }];
    }
  };
}

async function runBattery(script) {
  const answer = engine(script);
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      const [status, json] = answer(req.url.split('/').pop(), JSON.parse(body));
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(json));
    });
  });
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'db-battery-'));
  try {
    const summaryFile = path.join(dir, 'summary.md');
    const env = {
      ...process.env,
      BATTERY_SUPABASE_URL: `http://127.0.0.1:${server.address().port}`,
      BATTERY_SUPABASE_ANON_KEY: 'stand-in',
      COHORT_INDEX: '0',
      GITHUB_STEP_SUMMARY: summaryFile,
    };
    const { code, stdout } = await new Promise(done => {
      execFile(process.execPath, [RUN], { env }, (err, out) => done({ code: err ? err.code : 0, stdout: out }));
    });
    return { code, stdout, summary: fs.existsSync(summaryFile) ? fs.readFileSync(summaryFile, 'utf8') : null };
  } finally {
    await new Promise(done => server.close(done));
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

describe('DB battery run (stand-in engine)', { timeout: 30_000 }, () => {
  it('passes, keeps its console lines and writes the numbers to the job summary', async () => {
    const { code, stdout, summary } = await runBattery({ appPlan: [MIN_HOMES] });
    expect(code).toBe(0);
    expect(stdout).toContain(`OK   553450 — capture 100% ≥ floor ${floors['553450']}% (gfa 104500 / target 104500 [most_homes], 3 bars)`);
    expect(stdout).toContain(`OK   553450 homes — ${MIN_HOMES} ≥ floor ${MIN_HOMES} (app plan, gfa 104500)`);
    expect(stdout).toContain(`OK   488278 — capture 100% ≥ floor ${floors['488278']}% (gfa 54250 / target 54250 [most_floor_area], 1 bars)`);
    expect(stdout).toContain(`OK   550510 subdivision — lots ≥ ${SUBDIVISION.minLots}, hazards held out ≥ ${SUBDIVISION.minPctHazard}%`);
    expect(stdout).toContain('DB BATTERY: all floors held.');
    expect(stdout).not.toContain('::warning');
    expect(summary).toContain('**All floors held.**');
    expect(summary).toMatch(new RegExp(
      `\\| 553450 \\| 100% \\(104,500 of 104,500 sq ft, most_homes\\) \\| ${floors['553450']}% \\| ${MIN_HOMES} \\| ${MIN_HOMES} \\| \\d+\\.\\d s \\| no \\| pass \\|`));
    expect(summary).toContain(`| 488278 | 100% (54,250 of 54,250 sq ft, most_floor_area) | ${floors['488278']}% | no homes floor set |`);
    expect(summary).toContain('| 480089 | refused as expected (unbuildable_depth) | refusal expected |');
    expect(summary).toContain(`| 550510 subdivision | pass | ${SUBDIVISION.minLots + 1} lots against a floor of ${SUBDIVISION.minLots}; `);
  });

  it('still passes after one statement timeout, and reports the retry as a warning and in the summary', async () => {
    const { code, stdout, summary } = await runBattery({ appPlan: ['timeout', MIN_HOMES] });
    expect(code).toBe(0);
    expect(stdout).toContain('RETRY 553450 homes — app plan hit the statement timeout once; trying again');
    expect(stdout).toMatch(/^::warning title=[^\n]*::553450 homes: the app plan hit the statement timeout after \d+\.\d s; the second try took \d+\.\d s\./m);
    expect(stdout).toContain(`OK   553450 homes — ${MIN_HOMES} ≥ floor ${MIN_HOMES}`);
    expect(summary).toMatch(/\| \d+\.\d s \| \*\*yes\*\*: first try timed out after \d+\.\d s \| pass \|/);
    expect(summary).toContain('**Retry used on 553450.**');
  });

  it('fails on a second timeout, and the summary says the retry was used', async () => {
    const { code, stdout, summary } = await runBattery({ appPlan: ['timeout', 'timeout'] });
    expect(code).toBe(1);
    expect(stdout).toContain('the second try did not answer');
    expect(summary).toMatch(/\| 553450 \|.*\| \*\*yes\*\*: first try timed out after \d+\.\d s \| \*\*FAIL\*\* \|/);
  });

  it('fails on fewer homes than the floor, and the summary still carries the numbers', async () => {
    const { code, stdout, summary } = await runBattery({ appPlan: [MIN_HOMES - 23] });
    expect(code).toBe(1);
    expect(stdout).toContain(`FAIL 553450 homes — ${MIN_HOMES - 23} < floor ${MIN_HOMES}`);
    expect(summary).toContain('**1 failure.** A red here is a max-units regression');
    expect(summary).toMatch(new RegExp(`\\| 553450 \\|.*\\| ${MIN_HOMES - 23} \\| ${MIN_HOMES} \\| \\d+\\.\\d s \\| no \\| \\*\\*FAIL\\*\\* \\|`));
    expect(summary).toContain(`- 553450: app plan holds ${MIN_HOMES - 23} homes, below the homes floor ${MIN_HOMES}`);
  });
});
