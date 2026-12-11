// The DB battery's numbers as a Markdown job summary (PROC-2, 2026-12-10).
//
// The battery tests the live engine. Its numbers used to live only in the
// Actions log, so a change in them went unseen unless someone opened the log.
// run.mjs collects one record per floor parcel and writes this table to
// $GITHUB_STEP_SUMMARY. Pure functions: no network, no environment.

/** The browser role's statement limit on the app plan, in seconds (see run.mjs, homes layer). */
export const APP_PLAN_LIMIT_S = 20;

const isNum = n => typeof n === 'number' && Number.isFinite(n);
const count = n => (isNum(n) ? n.toLocaleString('en-US') : 'not returned');
const pct = n => (isNum(n) ? `${n}%` : 'not returned');
const secs = n => (isNum(n) ? `${n.toFixed(1)} s` : 'not timed');
const cell = s => String(s ?? '').replace(/\|/g, '\\|').replace(/\s*[\r\n]+\s*/g, ' ').trim();

function captureCells(c) {
  if (!c) return ['not checked', 'no floor set'];
  if (typeof c.refusal === 'string') {
    return [c.ok ? `refused as expected (${c.refusal})` : `expected the refusal ${c.refusal}`, 'refusal expected'];
  }
  const floor = isNum(c.floor) ? pct(c.floor) : 'no floor set';
  if (!isNum(c.pct)) return ['not measured', floor];
  const basis = c.basis ? `, ${c.basis}` : '';
  return [`${pct(c.pct)} (${count(c.gfa)} of ${count(c.target)} sq ft${basis})`, floor];
}

function homesCells(h) {
  if (!h) return ['no homes floor set', '', '', ''];
  const retry = h.retried
    ? `**yes**: first try timed out after ${secs(h.firstAttemptS)}`
    : 'no';
  return [isNum(h.units) ? count(h.units) : 'not returned', count(h.floor), secs(h.elapsedS), retry];
}

const failed = p => p.capture?.ok === false || p.homes?.ok === false;

/**
 * @param {object} report
 * @param {Array<{fid: number|string,
 *   capture?: {ok: boolean, pct?: number, floor?: number, gfa?: number, target?: number, basis?: string, refusal?: string},
 *   homes?: {ok: boolean, units?: number, floor?: number, elapsedS?: number, retried?: boolean, firstAttemptS?: number}}>} report.parcels
 * @param {Array<{check: string, ok: boolean, detail?: string}>} [report.others]
 * @param {string[]} [report.failures]
 * @returns {string} Markdown
 */
export function formatSummary({ parcels = [], others = [], failures = [] }) {
  const out = ['### solver-floors: the live engine against the committed floors', ''];
  out.push(failures.length
    ? `**${failures.length} failure${failures.length === 1 ? '' : 's'}.** A red here is a max-units regression, not noise: fix it or explain it on the pull request before merge.`
    : '**All floors held.**');
  out.push('');
  out.push('| Parcel | Floor area captured | Capture floor | Homes in the app plan | Homes floor | App plan call | Retry | Result |');
  out.push('|---|---|---|---|---|---|---|---|');
  for (const p of parcels) {
    const row = [p.fid, ...captureCells(p.capture), ...homesCells(p.homes), failed(p) ? '**FAIL**' : 'pass'];
    out.push(`| ${row.map(cell).join(' | ')} |`);
  }
  out.push('');
  out.push(`App plan call: the round trip from the CI runner for the plan people open. The browser role's limit is ${APP_PLAN_LIMIT_S} s.`);

  const retried = parcels.filter(p => p.homes?.retried);
  if (retried.length) {
    out.push('');
    for (const p of retried) {
      out.push(`**Retry used on ${p.fid}.** The app plan hit the statement timeout after ${secs(p.homes.firstAttemptS)} and was run again (${secs(p.homes.elapsedS)}). `
        + 'The floor is read from the second try. A plan this close to the limit times out for people on the site: the app plan has to get faster.');
    }
  }

  if (others.length) {
    out.push('', '| Other check | Result | What it read |', '|---|---|---|');
    for (const o of others) out.push(`| ${cell(o.check)} | ${o.ok ? 'pass' : '**FAIL**'} | ${cell(o.detail)} |`);
  }

  if (failures.length) {
    out.push('', 'Failures:', '');
    for (const f of failures) out.push(`- ${cell(f)}`);
  }
  return out.join('\n') + '\n';
}

/** One `::warning::` line for a homes check that needed a second try. The run can still pass; the reviewer sees it. */
export function retryWarning({ fid, firstAttemptS, secondAttemptS }) {
  const second = isNum(secondAttemptS) ? `the second try took ${secs(secondAttemptS)}` : 'the second try did not answer';
  return `::warning title=solver-floors retried the app plan::${fid} homes: the app plan hit the statement timeout after ${secs(firstAttemptS)}; ${second}. `
    + `The browser role's limit is ${APP_PLAN_LIMIT_S} s, so this is a slowdown people on the site can hit. It is engine work: the app plan has to get faster.`;
}
