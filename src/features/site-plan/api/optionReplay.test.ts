import { expect, it } from 'vitest';
import { optionReplayMismatch } from './optionReplay';
import type { MfCandidate } from './generateMfPlan';

const saved: MfCandidate = {
  id: 'option-20', createdAt: '', seed: 20, pins: [], parentId: null, contextId: 'original', contextHash: null,
  metrics: { units_est: 35, gfa_sqft: 32375, stalls: 49, bars: 1 },
};
const matched = { units: 35, gsf: 32375, stalls: 49, buildings: 1 };

it('rejects the Meharry fallback under the archived option label', () => {
  expect(optionReplayMismatch(saved, { units: 76, gsf: 72886, stalls: 29, buildings: 2 })).toContain('units: 35 saved, 76 returned');
  expect(optionReplayMismatch(saved, matched, { contextId: 'original' })).toBeNull();
  expect(optionReplayMismatch(saved, matched, { contextId: 'later' })).toContain('different design context');
});

it('does not invent old values, borrow old counts, or reject sub-SF representation differences', () => {
  expect(optionReplayMismatch({ ...saved, metrics: { gfa_sqft: 0 } }, matched)).toBeNull();
  expect(optionReplayMismatch(saved, { ...matched, gsf: 32375.02 })).toBeNull();
  expect(optionReplayMismatch(saved, { ...matched, stalls: null })).toContain('missing from replay');
});
