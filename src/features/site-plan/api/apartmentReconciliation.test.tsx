import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { VANTAGE_FIN, VANTAGE_SOURCES } from '../finance/__fixtures__/vantage';
import { selectedRentalScenario } from '../finance/publishScenario';
import { buildWorkbook } from '../finance/excelExport';
import { buildBasis, editedBasis } from '../finance/inputs';
import { FinancialsPanel } from '../ui/FinancialsPanel';
import { FinancialsPage } from '../ui/ProjectPages';
import { programColumns, programRows } from '../ui/unitMixReconcile';
import { PlanStatus } from '../ui/PlanStatus';
import { apartmentUnitsEdited, reconcileApartments } from './apartmentReconciliation';
import { planChecks } from './planChecks';
import { assessPlanFeasibility, conditionalPricing } from './planFeasibility';
import type { FinancialsResult } from './planFinancials';

type Evidence = Parameters<typeof reconcileApartments>[0];
const mix = { studio: 4, '1br': 6 };
const total = (m: Record<string, number>) => Object.values(m).reduce((s, n) => s + n, 0);
const drawing = (building: string, story: number, m: Record<string, number>) => ({
  buildingIds: [`bar-${building}`], building, story, drawn: total(m), drawnMix: m,
});
const room = (building: string, story: number, m: Record<string, number>) => ({
  id: `bar-${building}:story:${story}`, building, story, basis: 'typical-floor-repeat' as const, outlines: total(m), fitted: total(m), mix: m,
});
const floors = (m: Record<string, number>) => ({
  scheduled: 10, buildings: [{ scheduled: 10 }], drawn: total(m),
  floors: [drawing('A', 2, m)],
  types: Object.entries(m).map(([type, drawn]) => ({ type, drawn, scheduled: drawn, short: 0 })),
});
const fit = (m: Record<string, number>) => ({ units: total(m), mix: m, unavailableBuildings: [], ledger: [room('A', 2, m)] });
const price = (m: Record<string, number>): FinancialsResult => ({
  available: true, unit_program: { units: total(m), units_engine: 15,
    by_type: Object.entries(m).map(([unit_type, units]) => ({ unit_type, units })) },
});
const base = { homes: 10, planMix: mix, floors: floors(mix), fit: fit(mix), price: price(mix) };
const check = (change: Partial<Evidence>) => reconcileApartments({ ...base, ...change });
const feasibility = (apartments: ReturnType<typeof check>, multifamily = true, unitsEdited = false) => assessPlanFeasibility({
  apartmentUnitsEdited: unitsEdited,
  revision: 'current', drawing: false, multifamily, access: 'clear', contextReview: false, heightConflict: false,
  planRejected: false, openChecks: false, parkingRequired: 10, parkingEligible: 10, parkingDisagrees: false,
  fit: { demonstrated: 10, scheduled: 10 }, apartments,
});

describe('NUM-12 building and story evidence at unchanged site totals', () => {
  const a = { studio: 3, '1br': 2 }, b = { studio: 1, '1br': 4 };
  const left = room('A', 2, a), right = room('B', 2, b);
  const schedule = { ...base.floors, floors: [drawing('A', 2, a), drawing('B', 2, b)],
    buildings: [{ building: 'A', scheduled: 5, drawn: 5 }, { building: 'B', scheduled: 5, drawn: 5 }] };
  const rooms = { ...base.fit, ledger: [left, right] };

  it('matches by building ID and absolute story, regardless of row order', () => {
    expect(check({ floors: schedule, fit: { ...rooms, ledger: [right, left] } }).status).toBe('matched');
    const result = check({ floors: schedule, fit: { ...rooms, ledger: [left, { ...right, story: 1 }] } });
    expect(result.status).toBe('unsupported');
    expect(result.note).toContain('building B, floor 2 are marked floor 1');
  });

  it('detects duplicate or missing records on either side, including an extra building', () => {
    const repeated = check({ floors: { ...schedule, floors: [schedule.floors[0]!, schedule.floors[0]!] }, fit: rooms });
    expect(repeated.details).toContain('floor schedule repeats building A, floor 2');
    expect(repeated.details).toContain('no entry for building B, floor 2');
    const omitted = check({ floors: schedule, fit: { ...rooms, ledger: [left] } });
    expect(omitted.status).toBe('unsupported');
    expect(omitted.details).toContain('omit building B, floor 2');
    expect(check({ floors: schedule, fit: { ...rooms, ledger: [left, right, room('C', 2, a)] } }).status).toBe('unsupported');
  });

  it('flags offsetting building, outline and fit counts without adding up rounded floor targets', () => {
    const swapped = check({ floors: { ...schedule, buildings: [
      { building: 'A', scheduled: 4, drawn: 5 }, { building: 'B', scheduled: 6, drawn: 5 },
    ] }, fit: rooms });
    expect(swapped.note).toContain('Building A draws 5 homes against 4 scheduled');
    expect(swapped.note).toContain('Building B draws 5 homes against 6 scheduled');
    for (const key of ['outlines', 'fitted']) {
      const result = check({ floors: schedule, fit: { ...rooms, ledger: [{ ...left, [key]: 4 }, { ...right, [key]: 6 }] } });
      expect(result.status).toBe('unsupported');
      expect(result.details).toContain('building A, floor 2');
      expect(result.details).toContain('building B, floor 2');
    }
  });

  it('uses the building story count when both records omit the same floor', () => {
    const result = check({
      floors: { ...base.floors, buildings: [{ building: 'A', buildingIds: ['bar-A'], scheduled: 10, drawn: 10, stories: 2 }],
        floors: [drawing('A', 2, a)] },
      fit: { ...base.fit, ledger: [left] },
    });
    expect(result.status).toBe('unsupported');
    expect(result.details).toContain('Building A has 1 floor record');
  });

  it('checks the observed totals if a whole building disappears from both lists and the building summary', () => {
    const result = check({
      floors: { ...schedule, buildings: schedule.buildings.slice(0, 1), floors: schedule.floors.slice(0, 1) },
      fit: { ...rooms, ledger: [left] },
    });
    expect(result.status).toBe('unsupported');
    expect(result.details).toContain('Floor records show 5 outlines against 10');
    expect(result.details).toContain('Room records show 5 fits against 10');
    expect(conditionalPricing(feasibility(result))).toBe('Study only');
  });

  it('limits uncertainty to the grouped or unavailable buildings and still reports an unrelated omission', () => {
    const group = { ...drawing('B + C', 2, b), buildingIds: ['bar-B', 'bar-C'] };
    const grouped = check({ floors: { ...schedule, floors: [group] }, fit: rooms });
    expect(grouped.status).toBe('unsupported');
    expect(grouped.details).toContain('no entry for building A, floor 2');
    expect(grouped.details).not.toContain('no entry for building B');
    expect(grouped.details).toContain('separate floor records');
    const partial = check({ floors: schedule, fit: { ...rooms, ledger: [right], unavailableBuildings: ['B'] } });
    expect(partial.status).toBe('unsupported');
    expect(partial.details).toContain('omit building A, floor 2');
    expect(partial.details).not.toContain('Room records show');
  });

  it('identifies swapped bedroom types on both floors and retains the plan in the workbook', async () => {
    const result = check({ floors: schedule, fit: { ...rooms, ledger: [{ ...left, mix: b }, { ...right, mix: a }] } });
    expect(result.details).toContain('bedroom mixes differ in building A, floor 2');
    expect(result.details).toContain('bedroom mixes differ in building B, floor 2');
    const status = conditionalPricing(feasibility(result));
    expect(status).toBe('Study only');
    const basis = buildBasis({ fin: base.price, src: VANTAGE_SOURCES, gsf: 12000, plateNote: result.note });
    const selected = selectedRentalScenario(basis, 'Base case', {});
    const book = await buildWorkbook({ basis, cases: selected.cases, current: 'Base case',
      address: 'Two buildings', zoning: null, fin: base.price, planLine: status });
    expect(book.getWorksheet('01 Deal Summary')!.getCell('B2').formula).toContain('Study only');
    expect(book.getWorksheet('07 Assumptions')!.getColumn('G').values.some(cell =>
      typeof cell === 'string' && cell.includes('bedroom mixes differ in building A, floor 2'))).toBe(true);
    expect(basis.program.units).toMatchObject(mix);
  });

  it('keeps absent, grouped and incomplete records conditional without guessing a bedroom mix', () => {
    for (const result of [
      check({ floors: schedule, fit: { ...rooms, ledger: undefined } }),
      check({ floors: { ...schedule, floors: undefined }, fit: rooms }),
      check({ floors: schedule, fit: { ...rooms, ledger: [] } }),
      check({ floors: { ...schedule, floors: [] }, fit: rooms }),
      check({ floors: { ...schedule, floors: [{ ...drawing('A + B', 2, mix), buildingIds: ['bar-A', 'bar-B'] }] }, fit: rooms }),
      check({ floors: schedule, fit: { ...rooms, unavailableBuildings: ['B'], ledger: [left] } }),
      check({ floors: schedule, fit: { ...rooms, ledger: [left, { ...right, mix: { studio: 1 } }] } }),
    ]) {
      expect(result.status).toBe('conditional');
      expect(result.note).not.toMatch(/differ|omit|repeat/);
    }
  });
});

describe('NUM-12 apartment totals and mix on one pricing revision', () => {
  it('compares the priced count, ignoring the higher capacity and absent zero rows', () => {
    const result = check({ price: price({ ...mix, '2br': 0 }) });
    expect(result.status).toBe('matched');
    expect(result.note).toBeNull();
    expect(feasibility(result).state).toBe('screened');
    expect(conditionalPricing(feasibility(result))).toBeNull();
  });

  it('shows a different drawn mix at the same total in Plan status and Financials', () => {
    const swapped = { studio: 3, '1br': 6, '2br': 1 };
    const result = check({ floors: floors(swapped), fit: fit(swapped) });
    expect(result.status).toBe('unsupported');
    const incomplete = programRows([{ unit_type: 'studio', units: 4 }, { unit_type: 'studio', units: 6 }],
      programColumns(mix, result.platesMix, 10), 10);
    expect(incomplete.find(row => row.unit_type === '2br')?.units).toBeUndefined();
    const f = feasibility(result);
    const checks = planChecks({ engine: { tests: [{ id: 'block.length', pass: true }], fails: [] } });
    render(<><PlanStatus checks={checks} blocked={false} findings={[]} warnings={[]} onChecks={() => {}} feasibility={f} />
      <FinancialsPanel state={{ status: 'done', data: base.price }} drawnUnits={10} drawnMix={mix} platesMix={result.platesMix}
        plateNote={result.note} options={{}} onOptions={() => {}} onRun={() => {}} /></>);
    fireEvent.click(screen.getByRole('button', { name: 'Review' }));
    expect(screen.getByTestId('plan-feasibility').textContent).toContain('Study only');
    const extra = screen.getByText('2br').closest('tr')!;
    expect(Array.from(extra.cells).slice(0,4).map(c => c.textContent)).toEqual(['2br', '0', '0', '1']);
    expect(screen.getByTestId('financials-home-count').textContent).toContain('different bedroom mixes');
    expect(screen.getByTestId('financials-program-columns').textContent).toContain('same count in another mix');
  });

  it('keeps a partial plan mix out of both comparison tables without lowering the ten-home plan', () => {
    const planMix = { studio: 4 };
    const data = { ...base.price, unit_program: { ...base.price.unit_program, unit_mix: mix } };
    const result = check({ planMix, price: data });
    expect(result.status).toBe('conditional');
    const props = {
      state: { status: 'done' as const, data }, drawnUnits: 10, drawnMix: planMix, platesMix: result.platesMix,
      options: {}, onOptions: () => {}, onRun: () => {},
    };
    render(<><FinancialsPanel {...props} plateNote={result.note} />
      <FinancialsPage {...props} planLine={null} openCheck={null} panel={null} frontier={null} onViewCheck={() => {}} /></>);
    fireEvent.click(screen.getByTestId('financials-tab-assumptions'));
    expect(screen.getByTestId('financials-units').textContent).toContain('Units financed: 10 (the same count as the plan)');
    expect(screen.queryByTestId('financials-mix-differ')).toBeNull();
    expect(screen.getByTestId('financials-home-count').textContent).toContain('plan bedroom mix');
    for (const id of ['financials-program', 'financials-page-comps']) {
      const card = screen.getByTestId(id);
      expect(card.textContent).not.toMatch(/In the plan|Plates draw|6 more than the plan/);
      const bedroom = [...card.querySelectorAll('tbody tr')].find(row => row.children[0]?.textContent === '1br');
      expect(bedroom?.children[1]?.textContent).toBe('6');
    }
  });

  it('still compares complete floor and price mixes and known counts when the plan mix is incomplete', () => {
    const planMix = { studio: 4 };
    const swapped = check({ planMix, price: price({ studio: 4, '2br': 6 }) });
    expect(swapped.status).toBe('unsupported');
    expect(swapped.note).toContain('Pricing and the floor drawings have different bedroom mixes.');
    expect(conditionalPricing(feasibility(swapped))).toBe('Study only');
    expect(check({ planMix, price: price({ studio: 4, '1br': 5 }) }).note).toContain('Pricing uses 9 homes against 10');
    expect(check({ planMix, floors: floors({ studio: 4, '1br': 5 }) }).note).toContain('1 fewer');
  });

  it('reports both a shortfall of one and excesses even when the room drawings agree', () => {
    for (const studio of [3, 5]) {
      const drawn = { ...mix, studio };
      const result = check({ floors: floors(drawn), fit: fit(drawn) });
      expect(result.status).toBe('unsupported');
      expect(result.note).toContain(studio === 3 ? '1 fewer' : '1 more');
    }
    expect(check({ fit: fit({ ...mix, studio: 3 }) }).note).toContain('Room drawings show 9');
    expect(check({ floors: null, fit: fit({ ...mix, studio: 3 }) }).note).toContain('9 homes against 10 in the plan');
  });

  it('compares known building counts independently of missing type rows', () => {
    const result = check({ planMix: null, floors: { ...base.floors, scheduled: 9, buildings: [{ scheduled: 9 }] } });
    expect(result.status).toBe('unsupported');
    expect(result.note).toContain('Buildings schedule 9 homes against 10');
    expect(result.note).toContain('plan bedroom mix');
  });

  it('keeps incomplete or missing evidence conditional without inventing a difference', () => {
    const gaps: Partial<Evidence>[] = [
      { floors: null }, { floors: { ...base.floors, scheduled: 0, buildings: [{ scheduled: 0 }] } }, { fit: null },
      { floors: floors({ studio: 4 }), fit: { ...fit({ studio: 4 }), unavailableBuildings: ['B'] } },
      { planMix: null }, { planMix: { studio: 4 } }, { price: null },
      { price: { available: true, unit_program: { units_engine: 20 } } },
      { price: { available: true, units: 10, unit_program: { unit_mix: mix } } },
      { price: { available: true, units: 10, unit_program: { by_type: [{ unit_type: 'studio', units: 4 }] } } },
    ];
    for (const gap of gaps) {
      const result = check(gap);
      expect(result.status, JSON.stringify(gap)).toBe('conditional');
      expect(conditionalPricing(feasibility(result))).toBe('Conditional pricing');
      expect(result.note).not.toMatch(/differ|against|0 of/);
    }
  });

  it('checks actual price rows, conflicting responses and types absent from the monthly model', () => {
    const alternate = { '1br': 6, '2br': 4 };
    expect(check({ price: price(alternate) }).note).toContain('Pricing uses a different bedroom mix');
    expect(check({ price: { ...base.price, unit_program: { ...base.price.unit_program, unit_mix: alternate } } }).note)
      .toContain('pricing summary and detailed pricing');
    expect(check({ price: { ...base.price, units: 11 } }).note).toContain('price lists 11');
    const four = { studio: 4, '1br': 5, '4br': 1 };
    expect(check({ planMix: four, floors: floors(four), fit: fit(four), price: price(four) }).note)
      .toContain('model omits a priced apartment type');
    expect(feasibility(check({ price: price(alternate) }), false).state).toBe('screened');
  });

  it('uses an agreeing price summary for an omitted detail row and identifies the scenario in Excel', async () => {
    const partial = { ...base.price, unit_program: { ...base.price.unit_program, unit_mix: mix,
      by_type: [{ unit_type: 'studio', units: 4 }] } };
    const comparison = check({ price: partial });
    expect(comparison.status).toBe('conditional');
    const basis = buildBasis({ fin: partial, src: VANTAGE_SOURCES, gsf: 12000, plateNote: comparison.note });
    expect(basis.program.units).toMatchObject(mix);
    expect(basis.programNote).toContain('Pricing detail is incomplete');
    const selected = selectedRentalScenario(basis, 'Base case', {});
    const book = await buildWorkbook({ basis, cases: selected.cases, current: 'Base case',
      address: 'Partial detail', zoning: null, fin: partial, planLine: conditionalPricing(feasibility(comparison)) });
    const sheet = book.getWorksheet('08 Rent Roll Audit')!;
    expect(sheet.getCell('B2').text).toContain('SELECTED SCENARIO');
    expect(sheet.getCell('C8').value).toBe(4);
    expect(sheet.getCell('C9').value).toBe(6);
    const conflict = { ...partial, unit_program: { ...partial.unit_program, unit_mix: { studio: 3, '1br': 7 } } };
    const conflicting = buildBasis({ fin: conflict, src: VANTAGE_SOURCES });
    expect(conflicting.programNote).toContain('monthly model covers 4');
    expect(editedBasis(conflicting, { gsf: 12001 }).programNote).toContain('price reports 10 homes but the monthly model covers 4');
    expect(check({ price: conflict }).status).toBe('unsupported');
    expect(check({ price: { ...partial, unit_program: { ...partial.unit_program,
      by_type: [{ unit_type: 'studio', units: 3 }, { unit_type: 'studio', units: 7 }] } } }).status).toBe('unsupported');
    expect(buildBasis({ fin: { ...partial, units: 11 }, src: VANTAGE_SOURCES }).programNote).not.toContain('from the price summary');
  });

  it('labels edited scenarios as studies even if the original aggregates agree', () => {
    const basis = buildBasis({ fin: VANTAGE_FIN, src: VANTAGE_SOURCES });
    const edited = editedBasis(basis, { units: { studio: 4, '1br': 177 } });
    const changed = apartmentUnitsEdited(basis.program, edited.program);
    expect(changed).toBe(true);
    expect(conditionalPricing(feasibility(check({}), true, changed))).toBe('Study only');
    expect(apartmentUnitsEdited(basis.program, editedBasis(basis, { gsf: 325000 }).program)).toBe(false);
    const unknown = buildBasis({ fin: { available: true }, src: VANTAGE_SOURCES, drawnUnits: 10 });
    expect(unknown.programNote).toContain('priced apartment count is unavailable');
  });

  it('keeps the original warning in edited workbook inputs without changing the underwritten mix', async () => {
    const scheduled = { studio: 4, '1br': 177, '2br': 100, '3br': 12 };
    const result = check({ homes: 293, planMix: scheduled, price: VANTAGE_FIN, fit: fit(scheduled),
      floors: { ...floors(scheduled), scheduled: 293, buildings: [{ scheduled: 293 }] } });
    const basis = buildBasis({ fin: VANTAGE_FIN, src: VANTAGE_SOURCES, plateNote: result.note });
    const edited = selectedRentalScenario(basis, 'Base case', { program: { gsf: 325000 } });
    expect(edited.basis.program.units).toEqual(basis.program.units);
    expect(editedBasis(basis, undefined)).toBe(basis);
    const workbook = await buildWorkbook({ basis: edited.basis, cases: edited.cases, current: 'Base case',
      address: 'Synthetic program', zoning: null, fin: VANTAGE_FIN, planLine: conditionalPricing(feasibility(result)) });
    expect(workbook.getWorksheet('01 Deal Summary')!.getCell('B2').formula).toContain('Study only');
    const assumptions = workbook.getWorksheet('07 Assumptions')!;
    const rows = assumptions.getRows(1, assumptions.rowCount)!;
    const note = rows.find(row => row.getCell('B').text.includes('APARTMENT UNITS'))?.getCell('G').text;
    expect(note).toContain('Original plan');
    expect(note).toContain('Pricing uses a different bedroom mix');
  });
});
