import { describe, it, expect } from 'vitest';
import {
  parseTscOutput,
  countKeys,
  compare,
  formatBaseline,
  parseBaseline,
} from './typecheck-gate.mjs';

const counts = (text, root) => countKeys(parseTscOutput(text, root));

const BASE = [
  "src/a.ts(10,5): error TS2322: Type 'string' is not assignable to type 'number'.",
  "src/a.ts(40,1): error TS6133: 'x' is declared but its value is never read.",
  "src/b.tsx(7,3): error TS2345: Argument of type 'A' is not assignable to parameter of type 'B'.",
  "  Property 'id' is missing in type 'A' but required in type 'B'.",
].join('\n');

describe('typecheck gate comparison', () => {
  it('fails on a new error and names it', () => {
    const now = BASE + "\nsrc/c.ts(1,1): error TS2304: Cannot find name 'foo'.";
    const { added, fixed } = compare(counts(BASE), counts(now));
    expect(added).toEqual([{ key: "src/c.ts\tTS2304\tCannot find name 'foo'.", count: 1 }]);
    expect(fixed).toEqual([]);
  });

  it('does not count a moved error as new', () => {
    const moved = BASE.replace('(10,5)', '(250,9)').replace('(7,3)', '(1,1)');
    expect(compare(counts(BASE), counts(moved))).toEqual({ added: [], fixed: [], reworded: [] });
  });

  it('passes and reports an error that was fixed', () => {
    const now = BASE.split('\n').slice(1).join('\n');
    const { added, fixed } = compare(counts(BASE), counts(now));
    expect(added).toEqual([]);
    expect(fixed).toEqual([
      { key: "src/a.ts\tTS2322\tType 'string' is not assignable to type 'number'.", count: 1 },
    ]);
  });

  it('counts a second copy of a known error as new (multiset, not set)', () => {
    const now = BASE + "\nsrc/a.ts(90,1): error TS6133: 'x' is declared but its value is never read.";
    const { added } = compare(counts(BASE), counts(now));
    expect(added).toEqual([
      { key: "src/a.ts\tTS6133\t'x' is declared but its value is never read.", count: 1 },
    ]);
  });

  it('treats the same message in another file as new', () => {
    const now = BASE.replace('src/a.ts(40,1)', 'src/z.ts(40,1)');
    const { added, fixed } = compare(counts(BASE), counts(now));
    expect(added.map((e) => e.key)).toEqual(["src/z.ts\tTS6133\t'x' is declared but its value is never read."]);
    expect(fixed).toHaveLength(1);
  });
});

describe('typecheck gate parsing', () => {
  it('skips the indented explanation lines under an error', () => {
    expect(parseTscOutput(BASE)).toHaveLength(3);
  });

  it('strips the checkout path so the baseline is the same on every machine', () => {
    const line = (root) =>
      `src/p.ts(1,1): error TS2345: Argument of type 'import("${root}/src/t").E[]' is not assignable.`;
    expect(parseTscOutput(line('/home/ci/work'), '/home/ci/work')).toEqual(
      parseTscOutput(line('/tmp/else'), '/tmp/else'),
    );
  });

  it('keeps errors that have no file (a broken tsconfig)', () => {
    expect(parseTscOutput("error TS5083: Cannot read file 'tsconfig.app.json'.")).toEqual([
      "(no file)\tTS5083\tCannot read file 'tsconfig.app.json'.",
    ]);
  });

  it('round-trips the baseline file', () => {
    const c = counts(BASE + '\n' + BASE);
    expect(parseBaseline(formatBaseline(c))).toEqual(c);
    expect(() => parseBaseline('not a baseline line\n')).toThrow();
  });

  it('pairs a reworded message of a known error (same file and code) instead of failing', () => {
    const reworded = BASE.replace("type 'number'.", "type 'number | bigint'.");
    const { added, fixed, reworded: rw } = compare(counts(BASE), counts(reworded));
    expect(added).toEqual([]);
    expect(fixed).toEqual([]);
    expect(rw).toHaveLength(1);
    expect(rw[0].was).toContain("type 'number'.");
  });

  it('still fails when a file gains a second error of that code, even if worded differently', () => {
    const more = BASE + "\nsrc/a.ts(99,1): error TS2322: Type 'boolean' is not assignable to type 'string'.";
    const { added } = compare(counts(BASE), counts(more));
    expect(added).toHaveLength(1);
  });
});
