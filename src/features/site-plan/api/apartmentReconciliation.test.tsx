import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { VANTAGE_FIN, VANTAGE_SOURCES } from '../finance/__fixtures__/vantage';
import { selectedRentalScenario } from '../finance/publishScenario';
import { buildWorkbook } from '../finance/excelExport';
import { buildBasis, editedBasis } from '../finance/inputs';
import { FinancialsPanel } from '../ui/FinancialsPanel';
import { programColumns, programRows } from '../ui/unitMixReconcile';
import { PlanStatus } from '../ui/PlanStatus';
import { apartmentUnitsEdited, reconcileApartments } from './apartmentReconciliation';
import { planChecks } from './planChecks';
import { assessPlanFeasibility, conditionalPricing } from './planFeasibility';
import type { FinancialsResult } from './planFinancials';

type Evidence = Parameters<typeof reconcileApartments>[0];
const mix = { studio: 4, '1br': 6 };
const total = (m: Record<string, number>) => Object.values(m).reduce((s, n) => s + n, 0);
const floors = (m: Record<string, number>) => ({
  scheduled: 10, buildings: [{ scheduled: 10 }], drawn: total(m),
  types: Object.entries(m).map(([type, drawn]) => ({ type, drawn, scheduled: drawn, short: 0 })),
});
const fit = (m: Record<string, number>) => ({ units: total(m), mix: m, unavailableBuildings: [] });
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
