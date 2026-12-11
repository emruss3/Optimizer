#!/usr/bin/env node
// Type-check gate: fail on NEW type errors, tolerate the recorded ones.
//
// Why this exists: the root tsconfig.json has "files": [], so `tsc --noEmit`
// (the old `npm run typecheck`) checks no files at all. The real check is
// `tsc -p tsconfig.app.json`, which reports over 2,000 errors on main, so it
// cannot be switched on as a plain pass/fail. This compares its errors with a
// committed baseline instead.
//
// An error is reduced to file + code + message. Line and column are dropped on
// purpose: moving code up or down a file must not read as a new error. The
// comparison is a multiset, so a second copy of an error already in the
// baseline still counts as new.
//
// tsc prints long types shortened ("... 26 more ..."), so when an unrelated type
// gains a field, an existing error's message changes word for word. After the
// exact match, an unmatched new error and an unmatched baseline error with the
// same file and code are paired as one error reworded, not as new plus fixed.
// The count of errors per file and code can therefore never rise unnoticed.
//
// Usage:
//   node scripts/typecheck-gate.mjs            compare with the baseline
//   node scripts/typecheck-gate.mjs --update   rewrite the baseline
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const BASELINE = resolve(ROOT, 'scripts/typecheck-baseline.txt');
const PROJECT = 'tsconfig.app.json';
const SEP = '\t';

// `file(line,col): error TS1234: message`, or `error TS1234: message` for an
// error with no file (a bad tsconfig, a missing lib).
const WITH_FILE = /^(.+?)\((\d+),(\d+)\): error (TS\d+): (.*)$/;
const NO_FILE = /^error (TS\d+): (.*)$/;

/**
 * Reduce tsc output (--pretty false) to one key per error. Indented lines are
 * the explanation chain under an error and are not errors themselves.
 * `root` is stripped from messages: tsc prints absolute paths inside some
 * (`import("/abs/path/src/x").T`), and those differ between machines.
 */
export function parseTscOutput(text, root = '') {
  const rootFwd = root.replace(/\\/g, '/').replace(/\/+$/, '');
  const clean = (s) => {
    let out = s.replace(/\\/g, '/');
    if (rootFwd) out = out.split(rootFwd + '/').join('');
    return out.replace(/\s+/g, ' ').trim();
  };
  const keys = [];
  for (const raw of text.split(/\r?\n/)) {
    if (!raw || /^\s/.test(raw)) continue;
    let m = WITH_FILE.exec(raw);
    if (m) {
      keys.push([clean(m[1]), m[4], clean(m[5])].join(SEP));
      continue;
    }
    m = NO_FILE.exec(raw);
    if (m) keys.push(['(no file)', m[1], clean(m[2])].join(SEP));
  }
  return keys;
}

/** Multiset of keys: Map<key, count>. */
export function countKeys(keys) {
  const counts = new Map();
  for (const k of keys) counts.set(k, (counts.get(k) ?? 0) + 1);
  return counts;
}

/**
 * Compare two multisets. `added` are errors the baseline does not cover (the
 * gate fails on these); `fixed` are baseline errors that are gone.
 * Each entry is { key, count }.
 */
export function compare(baseline, current) {
  const added = [];
  const fixed = [];
  for (const [key, n] of current) {
    const extra = n - (baseline.get(key) ?? 0);
    if (extra > 0) added.push({ key, count: extra });
  }
  for (const [key, n] of baseline) {
    const gone = n - (current.get(key) ?? 0);
    if (gone > 0) fixed.push({ key, count: gone });
  }
  // pair what is left by file + code: the same error, reworded by tsc
  const fileCode = (key) => key.split(SEP).slice(0, 2).join(SEP);
  const reworded = [];
  for (const a of added) {
    for (const f of fixed) {
      if (a.count === 0) break;
      if (f.count === 0 || fileCode(f.key) !== fileCode(a.key)) continue;
      const n = Math.min(a.count, f.count);
      reworded.push({ key: a.key, was: f.key, count: n });
      a.count -= n;
      f.count -= n;
    }
  }
  const left = (list) => list.filter((e) => e.count > 0);
  const byKey = (a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
  return { added: left(added).sort(byKey), fixed: left(fixed).sort(byKey), reworded: reworded.sort(byKey) };
}

// Baseline file: one line per distinct error, `count<TAB>file<TAB>code<TAB>message`,
// sorted, so two branches that each fix errors merge without conflict.
export function formatBaseline(counts) {
  const lines = [...counts.keys()].sort().map((k) => `${counts.get(k)}${SEP}${k}`);
  return lines.join('\n') + '\n';
}

export function parseBaseline(text) {
  const counts = new Map();
  for (const line of text.split(/\r?\n/)) {
    if (!line || line.startsWith('#')) continue;
    const i = line.indexOf(SEP);
    const n = Number(line.slice(0, i));
    if (i < 0 || !Number.isInteger(n) || n < 1) {
      throw new Error(`typecheck baseline: bad line: ${line}`);
    }
    counts.set(line.slice(i + 1), n);
  }
  return counts;
}

const total = (counts) => [...counts.values()].reduce((a, b) => a + b, 0);
const sum = (list) => list.reduce((a, e) => a + e.count, 0);

function describe({ key, count }) {
  const [file, code, message] = key.split(SEP);
  return `  ${file}: ${code}: ${message}${count > 1 ? `  (x${count})` : ''}`;
}

function runTsc() {
  const tsc = resolve(ROOT, 'node_modules/typescript/bin/tsc');
  const res = spawnSync(process.execPath, [tsc, '--noEmit', '-p', PROJECT, '--pretty', 'false'], {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
  });
  if (res.error) throw res.error;
  const text = `${res.stdout ?? ''}\n${res.stderr ?? ''}`;
  const keys = parseTscOutput(text, ROOT);
  // tsc exits non-zero when it reports errors. Non-zero with nothing parsed
  // means tsc itself broke (or its output format changed); treating that as
  // "zero errors" would pass everything, so stop instead.
  if (res.status !== 0 && keys.length === 0) {
    process.stderr.write(text);
    throw new Error(`tsc exited ${res.status} but no errors could be read from its output`);
  }
  return countKeys(keys);
}

function main(argv) {
  const update = argv.includes('--update');
  const started = Date.now();
  const current = runTsc();
  const secs = ((Date.now() - started) / 1000).toFixed(1);
  console.log(`typecheck-gate: tsc -p ${PROJECT} reported ${total(current)} errors in ${secs}s`);

  if (update) {
    writeFileSync(BASELINE, formatBaseline(current));
    console.log(`typecheck-gate: baseline rewritten (${total(current)} errors, ${current.size} distinct)`);
    return 0;
  }
  if (!existsSync(BASELINE)) {
    console.error('typecheck-gate: no baseline file. Run: npm run typecheck:gate -- --update');
    return 1;
  }
  const baseline = parseBaseline(readFileSync(BASELINE, 'utf8'));
  const { added, fixed, reworded } = compare(baseline, current);
  if (reworded.length) {
    console.log(`\nSame errors, reworded by tsc (${sum(reworded)}); run --update when convenient:`);
    for (const e of reworded) console.log(describe(e));
  }

  if (fixed.length) {
    console.log(`\nFixed since the baseline (${sum(fixed)}):`);
    for (const e of fixed) console.log(describe(e));
    console.log('\nRecord them so they cannot come back: npm run typecheck:gate -- --update');
  }
  if (added.length) {
    console.error(`\nNEW type errors, not in the baseline (${sum(added)}):`);
    for (const e of added) console.error(describe(e));
    console.error(
      `\nFor line numbers: npx tsc --noEmit -p ${PROJECT}` +
        '\nFix them. Rewrite the baseline (--update) only for errors that are accepted on purpose.',
    );
    return 1;
  }
  console.log(`\ntypecheck-gate: no new type errors (baseline ${total(baseline)}, now ${total(current)}).`);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.exit(main(process.argv.slice(2)));
}
