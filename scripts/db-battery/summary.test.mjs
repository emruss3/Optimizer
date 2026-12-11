import { describe, expect, it } from 'vitest';
import { formatSummary, retryWarning } from './summary.mjs';

const held = {
  fid: 488278,
  capture: { ok: true, pct: 97.2, floor: 83, gfa: 52746, target: 54250, basis: 'most_floor_area' },
};
const retried = {
  fid: 553450,
  capture: { ok: true, pct: 98.5, floor: 96, gfa: 102911, target: 104500, basis: 'most_homes' },
  homes: { ok: true, units: 110, floor: 110, elapsedS: 16.04, retried: true, firstAttemptS: 20.31 },
};
const rowOf = (md, fid) => md.split('\n').find(line => line.startsWith(`| ${fid} |`));

describe('solver-floors job summary', () => {
  it('prints a row for each parcel and marks the one that needed a retry', () => {
    const md = formatSummary({ parcels: [held, retried] });
    expect(md).toContain('**All floors held.**');
    expect(rowOf(md, 488278)).toBe(
      '| 488278 | 97.2% (52,746 of 54,250 sq ft, most_floor_area) | 83% | no homes floor set |  |  |  | pass |');
    expect(rowOf(md, 553450)).toBe(
      '| 553450 | 98.5% (102,911 of 104,500 sq ft, most_homes) | 96% | 110 | 110 | 16.0 s | **yes**: first try timed out after 20.3 s | pass |');
    expect(md).toContain('**Retry used on 553450.**');
    expect(md).not.toContain('Retry used on 488278');
  });

  it('says no retry, and no retry note, when the app plan answered the first time', () => {
    const md = formatSummary({ parcels: [{ ...retried, homes: { ok: true, units: 110, floor: 110, elapsedS: 16.9, retried: false } }] });
    expect(rowOf(md, 553450)).toContain('| 110 | 110 | 16.9 s | no | pass |');
    expect(md).not.toContain('Retry used');
  });

  it('fails the row and lists the reason when a floor is missed', () => {
    const md = formatSummary({
      parcels: [
        { ...held, capture: { ...held.capture, ok: false, pct: 76.3, gfa: 102911, target: 134850 } },
        { ...retried, homes: { ok: false, units: 87, floor: 110, elapsedS: 15.2, retried: false } },
        { fid: 480089, capture: { ok: true, refusal: 'unbuildable_depth' } },
      ],
      failures: ['488278: capture 76.3% below the floor 83%', '553450: app plan holds 87 homes, below the homes floor 110'],
    });
    expect(md).toContain('**2 failures.** A red here is a max-units regression');
    expect(md).not.toContain('All floors held');
    expect(rowOf(md, 488278)).toMatch(/\| \*\*FAIL\*\* \|$/);
    expect(rowOf(md, 553450)).toContain('| 87 | 110 | 15.2 s | no | **FAIL** |');
    expect(rowOf(md, 480089)).toContain('refused as expected (unbuildable_depth) | refusal expected |');
    expect(rowOf(md, 480089)).toMatch(/\| pass \|$/);
    expect(md).toContain('- 553450: app plan holds 87 homes, below the homes floor 110');
  });

  it('shows a parcel whose capture was never measured as failed, not as a blank pass', () => {
    const md = formatSummary({ parcels: [{ fid: 488278, capture: { ok: false, floor: 83 } }], failures: ['488278: solver error: boom'] });
    expect(rowOf(md, 488278)).toContain('| not measured | 83% |');
    expect(rowOf(md, 488278)).toMatch(/\| \*\*FAIL\*\* \|$/);
  });

  it('lists the other checks and keeps a pipe or a line break from splitting the table', () => {
    const md = formatSummary({
      parcels: [held],
      others: [
        { check: '550510 subdivision', ok: true, detail: '34 lots against a floor of 33' },
        { check: '558613 apartments (rotating parcel)', ok: false, detail: 'HTTP 500: {"a|b":\n"c"}' },
      ],
    });
    expect(md).toContain('| 550510 subdivision | pass | 34 lots against a floor of 33 |');
    expect(md).toContain('| 558613 apartments (rotating parcel) | **FAIL** | HTTP 500: {"a\\|b": "c"} |');
  });
});

describe('solver-floors retry warning', () => {
  it('is one warning line with both times', () => {
    const line = retryWarning({ fid: 553450, firstAttemptS: 20.31, secondAttemptS: 16.04 });
    expect(line.startsWith('::warning ')).toBe(true);
    expect(line).not.toContain('\n');
    expect(line).toContain('553450 homes');
    expect(line).toContain('after 20.3 s');
    expect(line).toContain('the second try took 16.0 s');
  });
  it('says so when the second try did not answer either', () => {
    expect(retryWarning({ fid: 553450, firstAttemptS: 20.3 })).toContain('the second try did not answer');
  });
});
