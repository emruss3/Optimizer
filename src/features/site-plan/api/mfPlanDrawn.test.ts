import { describe, it, expect } from 'vitest';
import {
  mfPlanDrawn,
  mfGarageProductOf,
  mfDrawnProductLabel,
  mfGarageProductOverride,
} from './mfPlanDrawn';
import { patternLabel } from './planPattern';

describe('mfPlanDrawn — 535 Main typology contradiction (P0 2026-11-30)', () => {
  it('names the drawn podium when the pattern layer recommends Texas wrap', () => {
    // Live audit: left rail said Texas wrap "generator follows this" while the
    // plan was 5-over-1 podium. Drawn must win; suggestion stays a note.
    const drawn = mfPlanDrawn({
      generatorVersion: 'podium_v1',
      parkingStrategy: 'podium_garage',
      patternKey: 'wrap_garage_courtyard',
      units: 182,
      residentialLevels: 5,
      podiumLevels: 1,
    });
    expect(drawn).not.toBeNull();
    expect(drawn!.label).toBe('5-over-1 podium · 182 apartments');
    expect(drawn!.chip).toBe('drawn · differs from pattern');
    expect(drawn!.source).toContain('podium_v1');
    expect(patternLabel('wrap_garage_courtyard')).toMatch(/Texas wrap/i);
  });

  it('names a live wrap when that is what the generator drew', () => {
    const drawn = mfPlanDrawn({
      generatorVersion: 'wrap_v1',
      parkingStrategy: 'wrap_garage',
      patternKey: 'wrap_garage_courtyard',
      units: 131,
    });
    expect(drawn!.label).toMatch(/Texas wrap/i);
    expect(drawn!.label).toContain('131 apartments');
    expect(drawn!.chip).toBe('drawn by generator');
  });

  it('classifies garage products from generator / strategy', () => {
    expect(mfGarageProductOf('podium_v1', 'podium_garage')).toBe('podium');
    expect(mfGarageProductOf('wrap_v1', 'wrap_garage')).toBe('wrap');
    expect(mfGarageProductOf('mf_max_gsf_v1', 'rear_field_perp')).toBe('surface');
    expect(mfGarageProductOf(null, null)).toBe('unknown');
  });

  it('does not invent a drawn chip with no generator and unknown product', () => {
    expect(mfPlanDrawn({ patternKey: 'wrap_garage_courtyard' })).toBeNull();
  });
});

describe('mfPlanDrawn — no-context / blocked override', () => {
  it('blocks garage-product override without a compiled context', () => {
    const o = mfGarageProductOverride({ hasContext: false });
    expect(o.allowed).toBe(false);
    expect(o.reason).toMatch(/No compiled multifamily context/i);
  });

  it('blocks override when the server path does not accept the choice', () => {
    const o = mfGarageProductOverride({ hasContext: true, serverAcceptsOverride: false });
    expect(o.allowed).toBe(false);
    expect(o.reason).toMatch(/does not yet accept a garage-product override/i);
  });

  it('allows override only on a verified server path', () => {
    expect(mfGarageProductOverride({ hasContext: true, serverAcceptsOverride: true })).toEqual({
      allowed: true,
      reason: null,
    });
  });
});

describe('mfDrawnProductLabel', () => {
  it('formats podium over levels without fabricating units', () => {
    expect(mfDrawnProductLabel('podium', { residentialLevels: 5, podiumLevels: 1 })).toBe('5-over-1 podium');
    expect(mfDrawnProductLabel('surface')).toBe('Surface parking');
  });
});
