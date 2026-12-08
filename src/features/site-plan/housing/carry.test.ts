import { describe, it, expect } from 'vitest';
import type { Element } from '../../../engine/types';
import { createGroundFrame } from '../scene/frame';
import fixture from '../api/__fixtures__/delk-675423.json';
import { sfV1ToElements, type SfV1Response } from '../api/sfV1Plan';
import { buildableStockPlans } from './catalogue';
import { applyStockDesignToHouse } from './apply';
import { houseEligibility } from './eligibility';
import { assignmentFor, assignmentsFromElements, carryAssignments, commitConcept, commitConceptBatch, commitConceptsWhereTheyFit, restoreHomeAssignments, stampHomeAssignment } from './carry';
import { HOME_DESIGNS } from './originalDesigns';
import { designsFittingHouse } from './homeDesignsGate';

const plan = (k: 'deep' | 'default') => sfV1ToElements((fixture as Record<string, unknown>)[k] as SfV1Response).elements;
const SB = { front: 20, side: 5, rear: 20 };

describe('house choices through a re-solve (masterplan audit 2026-11-26)', () => {
  const choose = () => {
    let els = plan('deep');
    const picks: Array<{ house: string; design: string }> = [];
    for (const house of ['sfv1-pad-1', 'sfv1-pad-2', 'sfv1-pad-3']) {
      const row = houseEligibility(els.find(e => e.id === house)!, buildableStockPlans(), els, SB);
      const design = row.eligible[picks.length]!.design.id; // three different plans
      const res = applyStockDesignToHouse({ designId: design, houseId: house, elements: els, setbacks: SB });
      if (!res.ok) throw new Error(res.reason);
      els = res.elements;
      picks.push({ house, design });
    }
    return { els, picks, assignments: picks.map(p => assignmentFor(p.house, els, p.design)!) };
  };

  it('three different plans on three lots come back on the same lots after the same plan is drawn again', () => {
    const { picks, assignments } = choose();
    expect(new Set(picks.map(p => p.design)).size).toBe(3);
    const res = carryAssignments(assignments, plan('deep'), SB);
    expect(res.lost).toEqual([]);
    expect(res.kept.map(k => k.lotLabel)).toEqual(['Lot 1', 'Lot 2', 'Lot 3']);
    for (const p of picks) expect(res.elements.find(e => e.id === p.house)!.properties.housingDesignId).toBe(p.design);
    // houses that carried no choice are untouched
    const fresh = plan('deep');
    for (const id of ['sfv1-pad-4', 'sfv1-pad-5']) expect(res.elements.find(e => e.id === id)!.geometry).toEqual(fresh.find(e => e.id === id)!.geometry);
    expect(res.next).toHaveLength(3);
  });

  it('on a different plan, a choice whose ground is gone is reported by lot, not moved to another lot', () => {
    const { assignments } = choose();
    const res = carryAssignments(assignments, plan('default'), SB);
    expect(res.kept.length + res.lost.length).toBe(3);
    for (const l of res.lost) expect(l.reason).toMatch(/not on this plan|does not fit/);
    // every choice stays remembered: back on the first plan, all three return
    expect(res.next).toHaveLength(3);
    const back = carryAssignments(res.next, plan('deep'), SB);
    expect(back.kept).toHaveLength(3);
    expect(back.lost).toEqual([]);
  });

  it('a choice that no longer fits its lot is reported with the reason and the lot keeps its own house', () => {
    const { assignments } = choose();
    // the lots' own engine setbacks govern; tighten them as a changed ordinance would
    const tighter = plan('deep').map(e => (/lot-\d+$/.test(e.id) ? { ...e, properties: { ...e.properties, homeSetbacksFt: { front: 60, side: 20, rear: 60 } } } : e));
    const tight = carryAssignments(assignments, tighter, SB);
    expect(tight.kept).toEqual([]);
    expect(tight.lost).toHaveLength(3);
    expect(tight.lost[0]!.reason).toMatch(/does not fit Lot 1/);
  });
});

describe('hard locks (audit 9379472 item 3)', () => {
  it('a locked choice the new plan cannot keep is flagged locked; a soft one is not', () => {
    let els = plan('deep');
    const d = houseEligibility(els.find(e => e.id === 'sfv1-pad-1')!, buildableStockPlans(), els, SB).eligible[0]!.design.id;
    const r = applyStockDesignToHouse({ designId: d, houseId: 'sfv1-pad-1', elements: els, setbacks: SB });
    if (!r.ok) throw new Error(r.reason);
    els = r.elements;
    const a = assignmentFor('sfv1-pad-1', els, d)!;
    const tighter = plan('deep').map(e => (/lot-\d+$/.test(e.id) ? { ...e, properties: { ...e.properties, homeSetbacksFt: { front: 60, side: 20, rear: 60 } } } : e));
    const locked = carryAssignments([{ ...a, lock: true }], tighter, SB);
    expect(locked.lost[0]?.locked).toBe(true);
    expect(locked.next[0]?.lock).toBe(true); // still remembered, still locked
    const soft = carryAssignments([a], tighter, SB);
    expect(soft.lost[0]?.locked).toBe(false);
  });

  it('a kept locked choice stays locked on the new plan', () => {
    let els = plan('deep');
    const d = houseEligibility(els.find(e => e.id === 'sfv1-pad-2')!, buildableStockPlans(), els, SB).eligible[0]!.design.id;
    const r = applyStockDesignToHouse({ designId: d, houseId: 'sfv1-pad-2', elements: els, setbacks: SB });
    if (!r.ok) throw new Error(r.reason);
    els = r.elements;
    const kept = carryAssignments([{ ...assignmentFor('sfv1-pad-2', els, d)!, lock: true }], plan('deep'), SB);
    expect(kept.kept).toHaveLength(1);
    expect(kept.next[0]?.lock).toBe(true);
  });
});

describe('locked model and transform identity on re-solve', () => {
  const designId = 'tn-west-heiman-b2-study-v1';
  const houseId = 'test-pad-1';
  const frame = createGroundFrame(-9679825, 4334090);
  const element = (id: string, name: string, type: Element['type'], [x, y, X, Y]: [number, number, number, number], properties: Element['properties'] = {}): Element => ({
    id, name, type, properties,
    metadata: { createdAt: '', updatedAt: '', source: 'imported' },
    geometry: { type: 'Polygon', coordinates: [[[x, y], [X, y], [X, Y], [x, Y], [x, y]].map(p => frame.fromFeet(p))] },
  });
  const fresh = () => [
    element('test-lot-1', 'Lot 1', 'other', [0, 0, 38, 86], { homeSetbacksFt: { front: 12, rear: 12, side: 3 } }),
    element(houseId, 'House 1', 'building', [8, 22, 30, 65], { house: true, lotId: 'test-lot-1', heightFt: 30 }),
    element('street', 'Front street', 'road', [-10, -18, 52, 0]),
    element('alley', 'Rear alley', 'road', [-10, 86, 52, 101], { kind: 'alley' }),
    element('link', 'Paved link', 'circulation', [-16, -3, -5, 89]),
  ];
  const saved = (edit?: (p: Element['properties']) => Element['properties']) => {
    const base = fresh();
    const applied = commitConcept(designId, houseId, base);
    if (!applied.ok) throw new Error(applied.reason);
    const locked = stampHomeAssignment(applied.elements, houseId, base, true, 'study');
    return JSON.parse(JSON.stringify(locked.map(e => e.id === houseId && edit ? { ...e, properties: edit(e.properties) } : e))) as Element[];
  };

  it('retains a locked house when revision, physical variant, and transform all reproduce', () => {
    const [a] = assignmentsFromElements(saved());
    expect(a?.identity).toMatchObject({
      assetVersion: '5', elevation: 'Original', mirror: 'none', placement: 'frame', modelFingerprint: expect.any(String),
    });
    const result = carryAssignments([a!], fresh(), SB);
    expect(result.lost).toEqual([]);
    expect(result.kept).toEqual([{ lotLabel: 'Lot 1', designId }]);
    expect(result.next[0]?.identity).toEqual(a?.identity);
    expect(result.next[0]?.lock).toBe(true);
  });

  it('blocks B2 v1 to v5 even when the design ID is unchanged and the current model fits', () => {
    const [a] = assignmentsFromElements(saved(p => ({
      ...p, housingAssetVersion: '1', housingAssignmentModelFingerprint: undefined,
    })));
    expect(a?.identity?.assetVersion).toBe('1');
    const base = fresh();
    const result = carryAssignments([a!], base, SB);
    expect(result.elements).toBe(base);
    expect(result.kept).toEqual([]);
    expect(result.lost).toEqual([expect.objectContaining({ designId, locked: true, reason: expect.stringMatching(/revision 1.*revision 5/) })]);
    expect(result.next).toEqual([a]);
  });

  it.each([
    ['elevation', { housingElevation: 'Alternate A' }],
    ['handing', { housingMirror: 'left-right' }],
  ])('blocks a changed %s rather than applying the default variant', (_, variant) => {
    const [a] = assignmentsFromElements(saved(p => ({ ...p, ...variant })));
    const base = fresh();
    const result = carryAssignments([a!], base, SB);
    expect(result.elements).toBe(base);
    expect(result.lost[0]).toMatchObject({ locked: true, reason: expect.stringMatching(/elevation or handing/) });
  });

  it.each(['position', 'bearing'] as const)('reports a conflict if re-solve changes the saved %s', change => {
    const [a] = assignmentsFromElements(saved(p => {
      const [x, y] = p.homeOrigin as [number, number];
      const [ax, ay] = p.homeAxis as [number, number];
      return change === 'position' ? { ...p, homeOrigin: [x + 0.15, y], homeAxis: [ax + 0.15, ay] }
        : { ...p, homeAxis: [x - (ay - y), y + (ax - x)] };
    }));
    const base = fresh();
    const result = carryAssignments([a!], base, SB);
    expect(result.elements).toBe(base);
    expect(result.lost[0]).toMatchObject({ locked: true, reason: expect.stringMatching(/move or rotate/) });
  });

  it('refuses a changed fingerprint at the same revision, or a legacy lock with no identity', () => {
    const [a] = assignmentsFromElements(saved(p => ({ ...p, housingAssignmentModelFingerprint: 'different-fingerprint' })));
    expect(carryAssignments([a!], fresh(), SB).lost[0]?.reason).toMatch(/saved model fingerprint/);
    const { identity: _identity, ...legacy } = a!;
    expect(carryAssignments([legacy], fresh(), SB).lost[0]?.reason).toMatch(/no saved revision, variant and placement identity/);
    expect(carryAssignments([{ ...legacy, lock: false }], fresh(), SB).kept).toHaveLength(1);
  });

  it('restores a legacy ledger lock from its one stamped placement while preserving ledger-only conflicts', () => {
    const original = saved();
    const [a] = assignmentsFromElements(original);
    const { identity: _identity, ...legacy } = a!;
    const unresolved = { ...legacy, lotLabel: 'Original lot missing', lotCentre: [legacy.lotCentre[0] + 20, legacy.lotCentre[1]] as typeof legacy.lotCentre };
    const restored = restoreHomeAssignments(original, [legacy, unresolved]);
    expect(restored).toEqual([a, unresolved]);
    expect(restored[1]).toBe(unresolved);
    expect(carryAssignments([restored[0]!], fresh(), SB).kept).toHaveLength(1);
    expect(restoreHomeAssignments(original, [])).toEqual([]);
  });

  it('recovers the saved older model revision, not the currently available revision', () => {
    const original = saved(p => ({ ...p, housingAssetVersion: '1', housingAssignmentModelFingerprint: undefined }));
    const [a] = assignmentsFromElements(original);
    const { identity: _identity, ...legacy } = a!;
    const [restored] = restoreHomeAssignments(original, [legacy]);
    expect(restored?.identity?.assetVersion).toBe('1');
    expect(carryAssignments([restored!], fresh(), SB).lost[0]?.reason).toMatch(/revision 1.*revision 5/);
  });

  it('does not recover a missing lock from expired, unlocked or ambiguous stamped elements or duplicate ledger claims', () => {
    const original = saved();
    const [a] = assignmentsFromElements(original);
    const { identity: _identity, ...legacy } = a!;
    const house = original.find(e => e.id === houseId)!;
    const cases = [
      original.map(e => e.id === houseId ? { ...e, properties: { ...e.properties, housingPlacementStatus: 'unplaced' } } : e),
      original.map(e => e.id === houseId ? { ...e, properties: { ...e.properties, housingAssignmentLocked: false } } : e),
      [...original, { ...house, id: 'duplicated-house' }],
    ];
    for (const elements of cases) expect(restoreHomeAssignments(elements, [legacy])[0]).toBe(legacy);
    expect(restoreHomeAssignments(original, [legacy, a!])).toEqual([legacy, a]);
    expect(restoreHomeAssignments(original, [legacy, legacy])).toEqual([legacy, legacy]);
  });
});

describe('transactional neighborhood assignments', () => {
  it('does not carry two locked homes onto one destination or overwrite one with the other', () => {
    const fresh = plan('deep');
    const houseId = 'sfv1-pad-1';
    const eligible = houseEligibility(fresh.find(e => e.id === houseId)!, buildableStockPlans(), fresh, SB).eligible;
    const a = assignmentFor(houseId, fresh, eligible[0]!.design.id)!;
    const b = { ...a, designId: eligible[1]!.design.id, lotLabel: 'Old lot 2', lotCentre: [a.lotCentre[0] + 0.5, a.lotCentre[1]] as typeof a.lotCentre };
    const res = carryAssignments([{ ...a, lock: true }, { ...b, lock: true }], fresh, SB);
    expect(res.kept).toEqual([]);
    expect(res.lost).toHaveLength(2);
    expect(res.lost.every(x => x.locked && x.reason.includes('unique match'))).toBe(true);
    expect(res.elements).toBe(fresh);
  });

  it('persists an actual lock on the saved house and rehydrates it from a legacy save without a ledger', () => {
    const fresh = plan('deep');
    const houseId = 'sfv1-pad-1';
    const designId = houseEligibility(fresh.find(e => e.id === houseId)!, buildableStockPlans(), fresh, SB).eligible[0]!.design.id;
    const applied = applyStockDesignToHouse({ designId, houseId, elements: fresh, setbacks: SB });
    if (!applied.ok) throw new Error(applied.reason);
    const saved = JSON.parse(JSON.stringify(stampHomeAssignment(applied.elements, houseId, fresh, true)));
    expect(assignmentsFromElements(saved).find(a => a.designId === designId)?.lock).toBe(true);
  });

  it('rejects the complete authored batch when a later lot refuses, leaving the accepted drawing untouched', () => {
    const fresh = plan('deep');
    const houseId = 'sfv1-pad-1';
    const design = designsFittingHouse(HOME_DESIGNS, fresh.find(e => e.id === houseId)!, fresh)[0]!;
    const before = JSON.stringify(fresh);
    const result = commitConceptBatch([{ designId: design.id, houseId }, { designId: design.id, houseId: 'missing' }], fresh);
    expect(result).toEqual({ ok: false, reason: 'that house is no longer on the plan — the scheme was redrawn' });
    expect(JSON.stringify(fresh)).toBe(before);
  });

  it('stages two authored homes together without rewriting the other lots', () => {
    const fresh = plan('deep');
    const ids = ['sfv1-pad-1', 'sfv1-pad-2'];
    const [a, b] = ids.map(id => designsFittingHouse(HOME_DESIGNS, fresh.find(e => e.id === id)!, fresh));
    const same = a!.find(d => b!.some(x => x.id === d.id))!;
    const res = commitConceptBatch(ids.map(houseId => ({ designId: same.id, houseId })), fresh);
    if (!res.ok) throw new Error(res.reason);
    expect(ids.map(id => res.elements.find(e => e.id === id)?.properties.housingDesignId)).toEqual([same.id, same.id]);
    expect(res.elements.find(e => e.id === 'sfv1-pad-3')).toBe(fresh.find(e => e.id === 'sfv1-pad-3'));
  });

  it('applies the previewed homes that fit and keeps the pads of the lots that refuse (the Apply button)', () => {
    const fresh = plan('deep');
    const houseId = 'sfv1-pad-1';
    const design = designsFittingHouse(HOME_DESIGNS, fresh.find(e => e.id === houseId)!, fresh)[0]!;
    const res = commitConceptsWhereTheyFit([{ designId: design.id, houseId }, { designId: design.id, houseId: 'missing' }], fresh);
    expect(res.applied).toEqual([{ designId: design.id, houseId }]);
    expect(res.skipped.map(s => s.houseId)).toEqual(['missing']);
    expect(res.elements.find(e => e.id === houseId)?.properties.housingDesignId).toBe(design.id);
    const vetoed = commitConceptsWhereTheyFit([{ designId: design.id, houseId }], fresh, null, null, () => 'too tall');
    expect(vetoed.applied).toEqual([]);
    expect(vetoed.skipped).toEqual([{ houseId, reason: 'too tall' }]);
    expect(vetoed.elements).toBe(fresh);
  });
});
