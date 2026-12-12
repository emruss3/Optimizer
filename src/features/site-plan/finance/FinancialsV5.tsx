import { conditionalPricing, type PlanFeasibility } from '../api/planFeasibility';
/**
 * The Financials tab (finance v5 mockup, 2026-12-01): multifamily rental development underwriting in nine views.
 * Every input shows where it comes from (the database row, the plan, the engine or the rent comps) and can be edited
 * for the selected case and reset to its source. The figures recompute as you type; Export writes the 17-tab
 * workbook with live formulas; Save scenario keeps the edits in the account.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { RotateCcw, Download, Save } from 'lucide-react';
import type { FinancialsResult } from '../api/planFinancials';
import { garagePricing } from '../api/parkingRecord';
import { fetchProformaSources, type SourcesState } from './sources';
import { buildBasis, caseValues, compRecommendations, editedBasis, programEditCount, CASES, type CaseName, type FinanceBasis, type InputSpec, type InputUnit, type ProgramEdits } from './inputs';
import { inputPercent } from './inputLimits';
import { runModel, byYear, rentalCaseIssue, programAreaIssue, residualLand, sensitivity, UNIT_TYPES, UNIT_LABEL, FIXED_OPEX_KEYS, type UnitType, type ModelKey, type ModelResult, type ModelValues, type MonthRow, type WaterfallRow } from './devModel';
import { supabase } from '../../../lib/supabase';
import { MAPBOX_TOKEN } from '../../../lib/mapboxToken';
import { webGL2Available } from '../render3d/quality';
import type { selectedRentalScenario } from './publishScenario';

/** The comps map (mapbox-gl) loads only when it can draw: a map token and a browser with WebGL; otherwise the sketch stays */
const CompsMapLazy = React.lazy(() => import('./CompsMap'));
function compsMapAvailable(): boolean {
  return !!MAPBOX_TOKEN && webGL2Available() === true;
}

export const SUBTABS = ['Summary', 'Market Comps', 'Revenue & Lease-up', 'Development Budget', 'Operating Expenses', 'Financing & Carry', 'Cash Flow', 'GP / LP Waterfall', 'Sensitivity'] as const;
export type SubTab = (typeof SUBTABS)[number];
/** Edits by case, and the building program (the same for every case) when it was edited */
import { LandAcquisition } from './LandAcquisition';
import { returnsLandBasis, type LandTerms } from './supportedLand';
import { BudgetDetail, type EditLine } from './BudgetDetail';
import { activeBudgetLines, budgetAmounts, editBudgetLine, editCaseInput, hasLineEdits, type BudgetEdits } from './budgetEdits';
import { sitePricedSeparately } from './costLedger';
import { exportRentalWorkbook } from './exportWorkbook';
import { workbookFailure, type WorkbookFailure } from './exportFailure';
import { WorkbookFailureNotice } from './WorkbookFailureNotice';
export type Overrides = LandTerms & Partial<Record<CaseName, Partial<ModelValues>>> & BudgetEdits & { program?: ProgramEdits };

const n0 = (x: number, d = 0) => (Number.isFinite(x) ? x.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }) : '—');
// Negatives in accounting parentheses (owner, 12-02: "negative numbers should be () so it's easier to follow"); a value
// that rounds to zero shows no sign, so a few dollars of interest do not read as ($0.00M).
const acct = (neg: boolean, body: string) => (neg && /[1-9]/.test(body) ? `(${body})` : body);
export const usd = (x: number) => (!Number.isFinite(x) ? '—' : acct(x < 0, `$${n0(Math.abs(x))}`));
export const mm = (x: number, d = 2) => (!Number.isFinite(x) ? '—' : acct(x < 0, `$${n0(Math.abs(x) / 1e6, d)}M`));
export const pc = (x: number, d = 1) => (!Number.isFinite(x) ? '—' : acct(x < 0, `${n0(Math.abs(x) * 100, d)}%`));
const mult = (x: number) => (Number.isFinite(x) ? `${n0(x, 2)}×` : '—');

/** an input's value as typed: percentages are entered as percent */
const toDisplay = (u: InputUnit, v: number) => (u === 'pct' ? inputPercent(v, 4) : u === 'usd' || u === 'usd_month' || u === 'usd_unit_yr' ? Math.round(v * 100) / 100 : v);
const fromDisplay = (u: InputUnit, t: number) => (u === 'pct' ? t / 100 : t);
const unitSuffix: Record<InputUnit, string> = { usd: '', usd_month: '/ mo', usd_unit_yr: '/ unit / yr', pct: '%', psf: '/ GSF', months: 'months', years: 'years', units_month: 'units / mo', multiple: '×', per100: 'per $100' };
const isMoney = (u: InputUnit) => u === 'usd' || u === 'usd_month' || u === 'usd_unit_yr' || u === 'psf';

export const FinancialsV5: React.FC<{
  /** null while the engine is still pricing the design: the view and its tabs show from the start (audit db04c14) */
  fin: FinancialsResult | null;
  ogcFid: number;
  address: string;
  zoning?: string | null;
  acres?: number | null;
  drawnUnits?: number | null;
  fittedMix?: Record<string,number> | undefined;
  gsf?: number | null;
  stories?: number | null;
  stalls?: number | null;
  /** The plan's home count and why the plates draw fewer. Appended to the Excel units note; the unit count is not lowered. */
  plateNote?: string | null;
  /** the page's own line on what limits the homes (the header's): the units note and the Excel note say it */
  limitLine?: string | null;
  /** the garage levels the plan draws (stalls and floor area each): the tab says which the pro forma does not price (NUM-9) */
  garageLevels?: ReadonlyArray<{ label: string; drawn: number; sqFt?: number | null }> | null;
  planLine?: string | null;
  feasibility?: PlanFeasibility;
  planKey?: string | null;
  onReprice?: () => void;
  /** opens the current release when this tab's is gone, keeping the plan; a plain reload without it */
  onNewRelease?: (() => void) | undefined;
  /** for tests: sources already fetched */
  initialSources?: SourcesState;
  /** the workspace's sources, case and edits, so Overview shows this tab's answer (audit db04c14) */
  sources?: SourcesState | undefined;
  current?: CaseName;
  onCurrent?: React.Dispatch<React.SetStateAction<CaseName>>;
  overrides?: Overrides;
  selected?: ReturnType<typeof selectedRentalScenario> | undefined;
  onOverrides?: React.Dispatch<React.SetStateAction<Overrides>>;
  /** the selected view, kept by the workspace so it survives pricing */
  tab?: SubTab;
  onTab?: (t: SubTab) => void;
}> = ({ fin, ogcFid, address, zoning, acres, drawnUnits, fittedMix, gsf, stories, stalls, plateNote = null, limitLine = null, garageLevels = null, planLine, feasibility, planKey, onReprice, onNewRelease, initialSources, ...ctl }) => {
  const [srcInner, setSrc] = useState<SourcesState>(initialSources ?? { status: 'idle' });
  const src = ctl.sources ?? srcInner;
  const [tabInner, setTabInner] = useState<SubTab>('Summary');
  const tab = ctl.tab ?? tabInner, setTab = ctl.onTab ?? setTabInner;
  const [currentInner, setCurrentInner] = useState<CaseName>('Base case');
  const [overridesInner, setOverridesInner] = useState<Overrides>({});
  const current = ctl.current ?? currentInner, setCurrent = ctl.onCurrent ?? setCurrentInner;
  const overrides = ctl.overrides ?? overridesInner, setOverrides = ctl.onOverrides ?? setOverridesInner;
  const [excluded, setExcluded] = useState<Set<number>>(new Set());
  const [toast, setToast] = useState<string | null>(null);
  const [exportFailure, setExportFailure] = useState<WorkbookFailure | null>(null);

  useEffect(() => {
    if (initialSources || ctl.sources) return;
    let live = true;
    setSrc({ status: 'loading' });
    fetchProformaSources(ogcFid).then(d => live && setSrc({ status: 'done', data: d })).catch(e => live && setSrc({ status: 'error', error: e instanceof Error ? e.message : String(e) }));
    return () => { live = false; };
  }, [ogcFid, initialSources, ctl.sources ? 1 : 0]); // eslint-disable-line react-hooks/exhaustive-deps

  const garageNote = garagePricing(garageLevels, fin?.budget, fin?.flags)?.note ?? null;
  const planBasis = useMemo<FinanceBasis | null>(() => (src.status === 'done' && fin ? buildBasis({ fin, src: src.data, drawnUnits: drawnUnits ?? null, gsf: gsf ?? null, stories: stories ?? null, stalls: stalls ?? null, siteAcres: acres ?? null, fittedMix, plateNote, limitLine }) : null), [src, fin, drawnUnits, fittedMix, gsf, stories, stalls, acres, plateNote, limitLine]);
  // every figure below reads the program as edited here; the plan's program stays the source a reset returns to
  const basis = useMemo(() => ctl.selected?.basis ?? (planBasis ? editedBasis(planBasis, overrides.program) : null), [planBasis, overrides.program, ctl.selected]);
  const values = useMemo(() => ctl.selected?.cases[current] ?? (basis ? caseValues(basis, current, overrides) : null), [basis, current, overrides, ctl.selected]);
  const limit = useMemo(() => basis && values ? residualLand(basis.program, values) : null, [basis, values]);
  const model = useMemo(() => ctl.selected?.model ?? (basis && values ? runModel(basis.program, values) : null), [basis, values, ctl.selected]);
  const allCases = useMemo(() => (basis ? CASES.map(c => {
    const v = ctl.selected?.cases[c] ?? caseValues(basis, c, overrides);
    return { c, v, r: (c === current ? model : null) ?? runModel(basis.program, v), limit: residualLand(basis.program, v) };
  }) : []), [basis, overrides, current, model, ctl.selected]);

  const flash = (m: string) => { setToast(m); window.setTimeout(() => setToast(null), 3500); };
  const setValue = (k: ModelKey, v: number) => k === 'land' ? setDealPrice(v) : setOverrides(o => editCaseInput(o, current, k, v));
  const resetValue = (k: ModelKey) => k === 'land' ? setDealPrice() : setOverrides(o => editCaseInput(o, current, k));
  const lineEdits = basis ? activeBudgetLines(overrides, current, basis.costLedger) : {};
  const isOverridden = (k: ModelKey) => overrides[current]?.[k] !== undefined || hasLineEdits(lineEdits, k) || (k === 'land' && (overrides.purchasePrice ?? overrides['Base case']?.land) !== undefined);
  function setDealPrice(price?: number) {
    setOverrides(o => {
      const next = { ...o, purchasePrice: price };
      for (const c of CASES) {
        if (next[c]?.land !== undefined) { next[c] = { ...next[c] }; delete next[c]!.land; }
      }
      return next;
    });
  }
  const budgetEdits = model ? budgetAmounts(lineEdits, model) : {};
  const overrideCount = Object.keys(overrides[current] ?? {}).length + Object.keys(lineEdits).length + programEditCount(overrides.program);
  const updateProgram = (edit: (p: ProgramEdits) => void) => setOverrides(o => {
    const program = { ...o.program };
    edit(program);
    const next = { ...o };
    if (programEditCount(program)) next.program = program;
    else delete next.program;
    return next;
  });
  const setProgram = (part: 'units' | 'netSf', t: UnitType, v: number | null) => updateProgram(p => {
    const mix = { ...p[part] };
    if (v == null) delete mix[t];
    else mix[t] = v;
    if (Object.keys(mix).length) p[part] = mix;
    else delete p[part];
  });
  const setGsf = (v: number | null) => updateProgram(p => {
    if (v == null) delete p.gsf;
    else p.gsf = v;
  });

  const save = async () => {
    if (!supabase || !model || !basis) return;
    const { data: s } = await supabase.auth.getSession();
    if (!s.session) { flash('Sign in to save scenarios to your account.'); return; }
    const name = `${address} · ${current} · ${new Date().toLocaleDateString()}`;
    const { error } = await supabase.from('proforma_scenarios').insert({
      ogc_fid: ogcFid, plan_key: planKey ?? null, name, current_case: current, overrides, sources_version: basis.sources.version ?? null,
      results: { total: model.budget.total, noi: model.stabilized.noi, yoc: model.returns.yieldOnCost, irr: model.returns.irr, peak_equity: model.returns.peakEquity, profit: model.returns.profit },
      client_save_id: globalThis.crypto?.randomUUID?.() ?? `${Date.now()}`,
    });
    flash(error ? `Not saved: ${error.message}` : `Saved “${name}”. It reopens with this parcel.`);
  };
  const exportXlsx = async () => {
    if (!planBasis || !fin) return;
    setExportFailure(null);
    flash('Building the workbook…');
    try {
      await exportRentalWorkbook({ fin, planBasis, overrides, selected: ctl.selected, current, address, zoning: zoning ?? null, planLine: planLine ?? null });
      flash('Workbook downloaded: 17-tab format, live formulas, every input sourced on 07 Assumptions.');
    } catch (e) { setToast(null); setExportFailure(await workbookFailure(e)); }
  };

  if (src.status === 'error') return <p className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800" role="alert" data-testid="fin5-error">The database inputs did not load: {src.error}. <button type="button" className="underline" onClick={() => setSrc({ status: 'idle' })}>Retry</button></p>;
  if (!basis || !values || !model) {
    // pricing: the same header and nine views from the start, the chosen view kept, and the step that is running
    const steps: Array<[string, 'done' | 'running' | 'waiting']> = [
      ['The engine prices the design', fin ? 'done' : 'running'],
      ['Database inputs load (assumptions, comps, tax, fees)', src.status === 'done' ? 'done' : fin || src.status === 'loading' ? 'running' : 'waiting'],
      ['The monthly model runs', 'waiting'],
    ];
    return (
      <div className={`space-y-4 ${FIN_PAGE}`} data-testid="fin5" data-state="pricing">
        <div className="px-1"><h1 className="text-[40px] font-semibold tracking-tight text-gray-900">Financials</h1><p className="text-[15px] text-gray-600">Multifamily rental development underwriting · {address}{zoning ? ` · ${zoning}` : ''}</p></div>
        <div role="tablist" aria-label="Financials views" className="flex gap-1 overflow-x-auto overflow-y-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden border-b border-gray-200">
          {SUBTABS.map(t => (
            <button key={t} role="tab" type="button" aria-selected={tab === t} onClick={() => setTab(t)} data-testid={`fin5-tab-${t.toLowerCase().replace(/[^a-z]+/g, '-')}`}
              className={`-mb-px whitespace-nowrap border-b-[3px] px-3.5 py-2.5 text-[15px] ${tab === t ? 'border-blue-600 font-semibold text-blue-700' : 'border-transparent text-gray-700 hover:text-gray-900'}`}>{t}</button>
          ))}
        </div>
        <section className="rounded-xl border border-gray-200 bg-white p-5" data-testid="fin5-pricing">
          <h2 className="text-[18px] font-semibold text-gray-900">{tab}</h2>
          <p className="mb-3 text-[13px] text-gray-600">{tab} appears here, in place, when pricing finishes.</p>
          <ol className="space-y-1.5 text-[14px]">
            {steps.map(([label, st], k) => (
              <li key={label} className="flex items-center gap-2" data-testid={`fin5-step-${k}`} data-state={st}>
                <span className={`inline-flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-semibold ${st === 'done' ? 'bg-emerald-100 text-emerald-800' : st === 'running' ? 'bg-blue-100 text-blue-800' : 'bg-gray-100 text-gray-500'}`}>{st === 'done' ? '✓' : k + 1}</span>
                <span className={st === 'waiting' ? 'text-gray-500' : 'text-gray-900'}>{label}</span>
                {st === 'running' && <span className="text-[12px] text-blue-700">running…</span>}
              </li>
            ))}
          </ol>
        </section>
      </div>
    );
  }
  for (const { c, v } of allCases) {
    const issue = rentalCaseIssue(v);
    if (!issue) continue;
    const { key, message } = issue;
    // Repair the source that supplied this case. Keep other cases' explicit purchase prices.
    const repair = (value?: number) => setOverrides(o => {
      if (key !== 'land' || o[c]?.land != null) return editCaseInput(o, c, key, value);
      if (o.purchasePrice != null) return { ...o, purchasePrice: value };
      if (o['Base case']?.land != null) return editCaseInput(o, 'Base case', 'land', value);
      return { ...o, askingPrice: value };
    });
    return <section className={`space-y-4 ${FIN_PAGE}`} data-testid="fin5">
      <h1 className="text-2xl font-semibold">Financials · {address}</h1>
      <p role="alert" data-testid="fin5-funding-issue">{c} · {message}. Correct this case to view returns, save or export.</p>
      <InputTable specs={[basis.inputs[key]]} values={v} results={{}}
        onSet={(_, value) => repair(value)} onReset={() => repair()}
        isOverridden={() => key === 'land' || overrides[c]?.[key] !== undefined || hasLineEdits(activeBudgetLines(overrides, c, basis.costLedger), key)} />
    </section>;
  }
  const units = model.program.totalUnits;
  const areaIssue = programAreaIssue(basis.program);
  const inputsOnly = !!areaIssue;

  return (
    <div className={`space-y-4 ${FIN_PAGE}`} data-testid="fin5">
      <div className="flex flex-wrap items-end justify-between gap-3 px-1">
        <div>
          <h1 className="text-[40px] font-semibold tracking-tight text-gray-900">Financials</h1>
          <p className="text-[15px] text-gray-600">Multifamily rental development underwriting · {address}{zoning ? ` · ${zoning}` : ''}</p>
        </div>
        <div className="flex items-center gap-2">
          <select value={current} onChange={e => setCurrent(e.target.value as CaseName)} className="rounded-lg border border-gray-300 px-3 py-2 text-[15px] font-medium" data-testid="fin5-case" aria-label="Case">
            {CASES.map(c => <option key={c}>{c}</option>)}
          </select>
          <button type="button" disabled={!!areaIssue} onClick={() => void exportXlsx()} className="flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 py-2 text-[15px] font-semibold hover:bg-gray-50" data-testid="fin5-export"><Download className="h-4 w-4" />Export Excel</button>
          <button type="button" disabled={!!areaIssue} onClick={() => void save()} className="flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-[15px] font-semibold text-white hover:bg-blue-700" data-testid="fin5-save"><Save className="h-4 w-4" />Save scenario</button>
        </div>
      </div>
      {toast && <p className="rounded-lg bg-gray-900 px-3 py-2 text-sm text-white" role="status" data-testid="fin5-toast">{toast}</p>}
      {exportFailure && <WorkbookFailureNotice failure={exportFailure} onRefresh={onNewRelease} testId="fin5-export-failed" />}

      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-gray-200 bg-white px-4 py-2.5 text-[14px]" data-testid="fin5-program">
        <span className="rounded-md border border-blue-200 bg-blue-50 px-2 py-0.5 text-[12px] font-semibold text-blue-700">{feasibility ? conditionalPricing(feasibility) ?? 'Screened plan' : 'Plan-based estimate'}</span>
        <span className="font-semibold text-gray-900">{n0(units)} rental homes</span>
        <span className="text-gray-600">{basis.programNote}</span>
        {planLine && <span className="text-gray-500">· {planLine}</span>}
        <span className="ml-auto text-gray-600">{overrideCount ? `${overrideCount} input${overrideCount === 1 ? '' : 's'} edited in ${current}` : 'All inputs from their sources'}</span>
        {onReprice && <button type="button" onClick={onReprice} className="text-blue-700 hover:underline">Re-read the plan</button>}
      </div>

      {garageNote && <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-[13.5px] text-amber-900" role="note" data-testid="fin5-garage-unpriced">{garageNote}</p>}

      <div role="tablist" aria-label="Financials views" className="flex gap-1 overflow-x-auto overflow-y-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden border-b border-gray-200">
        {SUBTABS.map(t => (
          <button key={t} role="tab" type="button" aria-selected={tab === t} onClick={() => setTab(t)} data-testid={`fin5-tab-${t.toLowerCase().replace(/[^a-z]+/g, '-')}`}
            className={`-mb-px whitespace-nowrap border-b-[3px] px-3.5 py-2.5 text-[15px] ${tab === t ? 'border-blue-600 font-semibold text-blue-700' : 'border-transparent text-gray-700 hover:text-gray-900'}`}>{t}</button>
        ))}
      </div>

      {areaIssue ? <div role="alert" data-testid="fin5-area-issue" className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
        <strong>{areaIssue}</strong> Projections, saving and export are paused until the areas agree.{' '}
        <button type="button" className="underline" onClick={() => setTab('Revenue & Lease-up')}>Review unit mix</button>{' · '}
        <button type="button" className="underline" onClick={() => setTab('Development Budget')}>Review gross area</button>
      </div> : <Kpis r={model} hold={values.hold_years} />}

      {!areaIssue && tab === 'Summary' && <LandAcquisition limit={limit?.supported ? limit.land : null} target={`${mult(values.target_value_to_cost)} value / cost target`}
        price={values.land} ask={overrides.askingPrice} locked={isOverridden('land')} homes={units}
        onAsk={askingPrice => setOverrides(o => ({ ...o, askingPrice }))} onLock={price => setValue('land', price)} onReset={() => resetValue('land')} />}
      {!areaIssue && tab === 'Summary' && overrides.purchasePrice !== undefined && <details className="px-4 text-sm">
        <summary>Purchase price override for {current}</summary>
        <label>Case-specific price <input type="number" min="0" placeholder={String(overrides.purchasePrice)}
          value={overrides[current]?.land ?? ''} onChange={e => {
            const text = e.currentTarget.value, price = Number(text);
            if (text && (!Number.isFinite(price) || price < 0)) return;
            setOverrides(o => {
              const entry = { ...o[current] };
              if (!text) delete entry.land; else entry.land = price;
              return { ...o, [current]: entry };
            });
          }} /></label><p>Clear the field to use the shared purchase price.</p>
      </details>}
      {!areaIssue && tab === 'Summary' && <SummaryView all={allCases} current={current} r={model} fin={fin!} go={setTab} />}
      {tab === 'Market Comps' && <CompsView basis={basis} values={values} excluded={excluded} setExcluded={setExcluded} current={current} apply={(t, v) => setValue(`rent_${t}` as ModelKey, v)} />}
      {tab === 'Revenue & Lease-up' && <RevenueView inputsOnly={inputsOnly} basis={basis} r={model} values={values} rows={rowsOf} prog={prog} />}
      {tab === 'Development Budget' && <BudgetView inputsOnly={inputsOnly} basis={basis} r={model} values={values} rows={rowsOf} prog={prog} budgetEdits={budgetEdits}
        onBudgetEdit={change => setOverrides(o => editBudgetLine(o, current, change))} />}
      {tab === 'Operating Expenses' && <OpexView inputsOnly={inputsOnly} basis={basis} r={model} values={values} rows={rowsOf} />}
      {!areaIssue && tab === 'Financing & Carry' && <FinancingView r={model} rows={rowsOf} />}
      {!areaIssue && tab === 'Cash Flow' && <CashFlowView r={model} go={setTab} />}
      {!areaIssue && tab === 'GP / LP Waterfall' && <WaterfallView r={model} rows={rowsOf} values={values} current={current} />}
      {!areaIssue && tab === 'Sensitivity' && <SensitivityView basis={basis} values={values} />}

      <p className="px-1 text-[12px] text-gray-500" data-testid="fin5-footnote">
        Inputs come from the database ({basis.sources.assumption_set ?? 'default'} assumption set, cost library, Metro fee schedule, tax rates, market statistics and rent comps), the plan and the engine's proforma for the plan. Figures marked “chosen” are planning choices, not measurements.
      </p>
    </div>
  );

  function prog(): ProgramCtl { return { plan: planBasis!.program, edits: overrides.program ?? {}, setProgram, setGsf }; }

  function rowsOf(keys: ModelKey[], results: Partial<Record<ModelKey, string>> = {}) {
    // A residual land bid and rates back-solved from fixed dollars are outputs even in the input column.
    const deferred = (key: ModelKey) => inputsOnly && (
      (key === 'land' && !isOverridden(key) && overrides.askingPrice == null)
      || hasLineEdits(lineEdits, key)
      || (key === 'hard_cost_psf' && basis!.costLedger.garage > 0 && !isOverridden(key) && basis!.cases[current].hard_cost_psf == null)
    );
    return <InputTable specs={keys.map(k => basis!.inputs[k])} values={values!} results={inputsOnly ? null : results}
      deferred={deferred} onSet={setValue} onReset={resetValue} isOverridden={isOverridden} />;
  }
};

export default FinancialsV5;

/* ---------------- shared pieces ---------------- */

const Card: React.FC<{ title: string; subtitle?: string; action?: React.ReactNode; children: React.ReactNode; testid?: string }> = ({ title, subtitle, action, children, testid }) => (
  <section className="rounded-xl border border-gray-200 bg-white p-5" data-testid={testid}>
    <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
      <div><h2 className="text-[18px] font-semibold text-gray-900">{title}</h2>{subtitle && <p className="text-[13px] text-gray-600">{subtitle}</p>}</div>
      {action}
    </div>
    {children}
  </section>
);

/** A table is as wide as its columns need: a label and a figure read side by side, not a screen apart */
export const tableWidth = (n: number) => (n <= 3 ? 'max-w-3xl' : '');
/** the page's reading width: wide enough for the inputs table, narrow enough that cards hug their content */
export const FIN_PAGE = 'mx-auto w-full max-w-[1320px]';
const Table: React.FC<{ cols: React.ReactNode[]; rows: Array<Array<React.ReactNode>>; sumRows?: number[]; testid?: string; align?: Array<'l' | 'r'>; maxW?: string; colW?: string[] }> = ({ cols, rows, sumRows = [], testid, align, maxW, colW }) => (
  <div className={`overflow-x-auto ${maxW ?? tableWidth(cols.length)}`} data-testid={testid}>
    <table className="w-full text-[13.5px]">
      {colW && <colgroup>{colW.map((w, i) => <col key={i} className={w} />)}</colgroup>}
      <thead><tr className="border-b border-gray-200 text-left text-[12px] text-gray-500">{cols.map((c, i) => <th key={i} scope="col" className={`py-2 pr-3 font-medium ${(align?.[i] ?? (i ? 'r' : 'l')) === 'r' ? 'text-right' : ''}`}>{c}</th>)}</tr></thead>
      <tbody>{rows.map((r, ri) => (
        <tr key={ri} className={`border-b border-gray-100 ${sumRows.includes(ri) ? 'bg-blue-50/60 font-semibold' : ''}`}>
          {r.map((c, i) => <td key={i} className={`py-2 pr-3 ${(align?.[i] ?? (i ? 'r' : 'l')) === 'r' ? 'text-right tabular-nums' : ''}`}>{c}</td>)}
        </tr>
      ))}</tbody>
    </table>
  </div>
);

const SourceCell: React.FC<{ spec: InputSpec; onPick: (v: number) => void }> = ({ spec, onPick }) => (
  <div className="text-left text-[12.5px] leading-snug">
    <span className={`mr-1.5 rounded px-1.5 py-0.5 text-[11px] font-semibold ${spec.source.kind === 'Database' ? 'bg-emerald-50 text-emerald-800' : spec.source.kind === 'Market data' ? 'bg-indigo-50 text-indigo-800' : spec.source.kind === 'Rent comps' ? 'bg-sky-50 text-sky-800' : 'bg-gray-100 text-gray-700'}`}>{spec.source.kind}</span>
    {spec.source.proxy && <span className="mr-1.5 rounded bg-amber-50 px-1.5 py-0.5 text-[11px] font-semibold text-amber-800" title="A planning choice, not a measured figure">Chosen</span>}
    <span className="text-gray-800">{spec.source.text}</span>
    {spec.source.asOf && <span className="text-gray-500"> · as of {spec.source.asOf}</span>}
    <div className="text-[11px] text-gray-400" title="Where this value lives">{spec.source.ref}</div>
    {spec.source.caveat && <div className="text-[11.5px] text-amber-800">{spec.source.caveat}</div>}
    {(spec.source.alternatives ?? []).map(a => (
      <button key={a.ref} type="button" onClick={() => onPick(a.value)} className="mr-2 text-[11.5px] text-blue-700 hover:underline" title={a.ref}>
        Use {a.label}: {spec.unit === 'pct' ? pc(a.value, 2) : usd(a.value)}
      </button>
    ))}
  </div>
);

const InputTable: React.FC<{ specs: InputSpec[]; values: ModelValues; results: Partial<Record<ModelKey, string>> | null; deferred?: (key: ModelKey) => boolean; onSet: (k: ModelKey, v: number) => void; onReset: (k: ModelKey) => void; isOverridden: (k: ModelKey) => boolean }> = ({ specs, values, results, deferred, onSet, onReset, isOverridden }) => (
  <Table cols={['Assumption', 'Model input', 'Source / basis', ...(results ? ['Model result'] : [])]} align={['l', 'l', 'l', 'r']} maxW="" colW={['w-[14rem]', 'w-[13rem]', '', ...(results ? ['w-[11rem]'] : [])]}
    rows={specs.filter(Boolean).map(s => [
      <span key="l" className="text-gray-900">{s.label}</span>,
      deferred?.(s.key)
        ? <span key="i" className="text-gray-600">{s.key === 'land' ? 'Bid paused' : `Source rate ${s.unit === 'pct' ? pc(s.value, 2) : `$${n0(s.value, 2)} / GSF`} · allocation paused`}</span>
        : <NumberField key="i" spec={s} value={values[s.key]} overridden={isOverridden(s.key)} onSet={v => onSet(s.key, v)} onReset={() => onReset(s.key)} />,
      <SourceCell key="s" spec={s} onPick={v => onSet(s.key, v)} />,
      ...(results ? [<span key="r" className="text-gray-700">{results[s.key] ?? ''}</span>] : []),
    ])} />
);

const NumberField: React.FC<{ spec: InputSpec; value: number; overridden: boolean; onSet: (v: number) => void; onReset: () => void }> = ({ spec, value, overridden, onSet, onReset }) => {
  // dollars read with thousands separators; typing accepts them or not
  const fmt = (x: number) => (isMoney(spec.unit) && Math.abs(x) >= 1000 ? x.toLocaleString('en-US', { maximumFractionDigits: 2 }) : String(x));
  const shown = toDisplay(spec.unit, value);
  const [text, setText] = useState(fmt(shown));
  useEffect(() => { setText(fmt(toDisplay(spec.unit, value))); }, [value, spec.unit]); // eslint-disable-line react-hooks/exhaustive-deps
  const commit = () => { if (text === fmt(shown)) return; const t = Number(text.replace(/[$,\s]/g, '')); if (Number.isFinite(t)) onSet(fromDisplay(spec.unit, t)); else setText(fmt(shown)); };
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      <span className={`inline-flex items-center rounded-md border px-2 py-1 ${overridden ? 'border-amber-400 bg-amber-50' : 'border-gray-300'}`}>
        {isMoney(spec.unit) && <span className="text-gray-500">$</span>}
        <input value={text} onChange={e => setText(e.target.value)} onBlur={commit} onKeyDown={e => { if (e.key === 'Enter') commit(); }} inputMode="decimal"
          className="w-24 bg-transparent text-right font-semibold tabular-nums text-blue-700 outline-none" aria-label={spec.label} data-testid={`fin5-input-${spec.key}`} />
        <span className="ml-1 text-[12px] text-gray-500">{unitSuffix[spec.unit]}</span>
      </span>
      {overridden && <button type="button" onClick={onReset} className="text-gray-500 hover:text-gray-800" title="Reset to the source value" aria-label={`Reset ${spec.label} to its source`} data-testid={`fin5-reset-${spec.key}`}><RotateCcw className="h-3.5 w-3.5" /></button>}
    </span>
  );
};

/** The building program's controls: the plan's figures, the edits made here, and the setters */
interface ProgramCtl { plan: FinanceBasis['program']; edits: ProgramEdits; setProgram: (part: 'units' | 'netSf', t: UnitType, v: number | null) => void; setGsf: (v: number | null) => void }

/** A figure in a table that can be edited in place; amber when it differs from its source, with a reset */
const CellField: React.FC<{ value: number; source: number; edited: boolean; label: string; testid: string; onSet: (v: number) => void; onReset: () => void; width?: string }> = ({ value, source, edited, label, testid, onSet, onReset, width = 'w-20' }) => {
  const fmt = (x: number) => Math.round(x).toLocaleString('en-US');
  const [text, setText] = useState(fmt(value));
  useEffect(() => { setText(fmt(value)); }, [value]);
  const commit = () => { const t = Number(text.replace(/[,\s]/g, '')); if (Number.isFinite(t) && t >= 0) onSet(t); else setText(fmt(value)); };
  return (
    <span className="inline-flex items-center justify-end gap-1 whitespace-nowrap">
      <input value={text} onChange={e => setText(e.target.value)} onBlur={commit} onKeyDown={e => { if (e.key === 'Enter') commit(); }} inputMode="numeric" aria-label={label} data-testid={testid}
        title={edited ? `Edited here; the plan has ${fmt(source)}` : 'From the plan; edit to change it for every case'}
        className={`${width} rounded-md border px-1.5 py-0.5 text-right font-semibold tabular-nums text-blue-700 outline-none ${edited ? 'border-amber-400 bg-amber-50' : 'border-gray-300'}`} />
      {edited && <button type="button" onClick={onReset} className="text-gray-500 hover:text-gray-800" title={`Reset to the plan's ${fmt(source)}`} aria-label={`Reset ${label} to the plan`} data-testid={`${testid}-reset`}><RotateCcw className="h-3.5 w-3.5" /></button>}
    </span>
  );
};

/** This row shows on every sub-tab and the land block only on Summary, so its returns name their land basis too (site audit 12-10, NUM-2) */
const landNote = (r: ModelResult) => { const basis = returnsLandBasis(r.budget.land); return basis ? ` · ${basis}` : ''; };
const Kpis: React.FC<{ r: ModelResult; hold: number }> = ({ r, hold }) => (
  <div className="grid grid-cols-2 divide-gray-200 rounded-xl border border-gray-200 bg-white sm:grid-cols-5 sm:divide-x" data-testid="fin5-kpis">
    {([
      ['Total development cost', mm(r.budget.total), `${usd(r.budget.total / Math.max(1, r.program.totalUnits))} / unit`],
      ['Stabilized NOI', mm(r.stabilized.noi), 'Annual · untrended'],
      ['Yield on cost', pc(r.returns.yieldOnCost, 2), `Stabilized NOI / total cost${landNote(r)}`],
      ['Levered IRR', Number.isFinite(r.returns.irr) ? pc(r.returns.irr) : 'No modeled IRR', Number.isFinite(r.returns.irr) ? `${hold}-year hold after construction · before promote${landNote(r)}` : 'No rate bracketed by the modeled cash flows'],
      ['Peak equity', mm(r.returns.peakEquity), `${mult(r.returns.multiple)} equity multiple`],
    ] as const).map(([k, v, s]) => (
      <div key={k} className="p-4"><div className="text-[13px] text-gray-600">{k}</div><div className="text-[28px] font-semibold tabular-nums text-gray-900">{v}</div><div className="text-[12px] text-gray-500">{s}</div></div>
    ))}
  </div>
);

/** Sum monthly rows into periods: 'At close' (month 0) and Year n (months 12(n-1)+1 .. 12n), or one row per month */
export function periodsOf<T extends { m: number }>(rows: T[], gran: 'Annual' | 'Monthly'): Array<{ label: string; rows: T[] }> {
  if (gran === 'Monthly') return rows.map(x => ({ label: x.m ? `Month ${x.m}` : 'At close', rows: [x] }));
  const last = Math.max(0, ...rows.map(x => x.m));
  return Array.from({ length: Math.ceil(last / 12) + 1 }, (_, y) => ({ label: y ? `Year ${y}` : 'At close', rows: rows.filter(x => (y ? x.m > 12 * (y - 1) && x.m <= 12 * y : x.m === 0)) }));
}
const total = <T,>(rows: T[], f: (x: T) => number) => rows.reduce((a, x) => a + f(x), 0);

const Seg = <T extends string>({ options, value, onChange, label }: { options: readonly T[]; value: T; onChange: (v: T) => void; label: string }) => (
  <div className="flex gap-1" role="group" aria-label={label}>{options.map(o => <button key={o} type="button" aria-pressed={value === o} onClick={() => onChange(o)} className={`rounded-md border px-2.5 py-1 text-[12.5px] font-semibold ${value === o ? 'border-blue-300 bg-blue-50 text-blue-700' : 'border-gray-200 text-gray-700'}`}>{o}</button>)}</div>
);
const Badge: React.FC<{ children: React.ReactNode }> = ({ children }) => <span className="rounded-md border border-blue-200 bg-blue-50 px-2 py-0.5 text-[12px] font-semibold text-blue-700">{children}</span>;

/* ---------------- views ---------------- */

const SummaryView: React.FC<{ all: Array<{ c: CaseName; v: ModelValues; r: ModelResult; limit: ReturnType<typeof residualLand> }>; current: CaseName; r: ModelResult; fin: FinancialsResult; go: (t: SubTab) => void }> = ({ all, current, r, fin, go }) => {
  const rows: Array<[string, (x: ModelResult, v: ModelValues) => string, boolean?]> = [
    ['Total development cost', x => mm(x.budget.total)], ['Peak equity', x => mm(x.returns.peakEquity)], ['Stabilized NOI', x => mm(x.stabilized.noi)],
    ['Yield on cost', x => pc(x.returns.yieldOnCost, 2)], ['Exit cap rate', (_x, v) => pc(v.exit_cap, 2)], ['Sale value', x => mm(x.exit.gross)], ['Profit', x => mm(x.returns.profit)],
    ['Levered IRR · before promote', x => pc(x.returns.irr), true], ['Project equity multiple', x => mult(x.returns.multiple)],
    ['LP IRR · after promote', x => pc(x.waterfall.lp.irr), true], ['LP equity multiple', x => mult(x.waterfall.lp.multiple)], ['GP promote', x => mm(x.waterfall.promote)],
  ];
  const years = byYear(r);
  // the chart's scale: round $20M-style steps that cover the largest inflow and outflow
  const hi = Math.max(0, ...years.map(y => y.cf)), lo = Math.min(0, ...years.map(y => y.cf));
  const span = Math.max(1, hi - lo), raw = span / 4, mag = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].map(k => k * mag).find(k => k >= raw) ?? raw;
  const top = Math.ceil(hi / step) * step, bottom = Math.floor(lo / step) * step;
  const H = 160, Y0 = 20, W = Math.max(560, years.length * 90 + 90);
  const yOf = (val: number) => Y0 + ((top - val) / Math.max(1, top - bottom)) * H;
  const ticks: number[] = []; for (let t = bottom; t <= top + 1e-6; t += step) ticks.push(t);
  return (
    <>
      <Card title="Scenario comparison" subtitle="Each case runs on the same drawing. Exit assumptions and case edits can change the design-supported land bid unless the purchase price is fixed. This is not the workbook’s fixed-land exit-cap sensitivity." action={<button type="button" className="text-[13px] font-semibold text-blue-700" onClick={() => go('GP / LP Waterfall')}>Open GP / LP Waterfall →</button>} testid="fin5-summary">
        <Table cols={['Metric', ...all.map(a => <span key={a.c} className="font-semibold text-blue-700">{a.c}</span>)]} rows={[['Underwritten purchase price', ...all.map(a => usd(a.v.land))], ['Value / cost at purchase price', ...all.map(a => mult(a.r.returns.valueToCost))],
          ['Maximum supported bid', ...all.map(a => a.limit.supported ? usd(a.limit.land) : 'No supported bid')], ...rows.map(([label, f]) => [label, ...all.map(a => <span key={a.c} className={a.c === current ? 'font-semibold' : ''}>{f(a.r, a.v)}</span>)])]} sumRows={rows.map((x, i) => (x[2] ? i + 3 : -1)).filter(i => i >= 0)} />
      </Card>
      <Card title="Levered cash flow" subtitle="Equity contributions, operating cash flow and net sale proceeds, by year." action={<button type="button" className="text-[13px] font-semibold text-blue-700" onClick={() => go('Cash Flow')}>Open cash flow →</button>} testid="fin5-cf-chart">
        <svg viewBox={`0 0 ${W} ${H + 60}`} className="h-60 w-full" role="img" aria-label="Annual equity cash flow">
          {ticks.map(t => (
            <g key={t}>
              <line x1="70" x2={W - 10} y1={yOf(t)} y2={yOf(t)} stroke={t === 0 ? '#9ca3af' : '#e5e7eb'} />
              <text x="62" y={yOf(t) + 4} textAnchor="end" fontSize="11" fill="#6b7280">{mm(t, 0)}</text>
            </g>
          ))}
          {years.map((y, i) => { const x = 90 + i * ((W - 110) / years.length); const bw = Math.min(56, (W - 110) / years.length - 18); const y1 = yOf(Math.max(0, y.cf)), y2 = yOf(Math.min(0, y.cf)); return (
            <g key={y.year}>
              <rect x={x} y={y1} width={bw} height={Math.max(1, y2 - y1)} fill={y.cf >= 0 ? '#2563eb' : '#9ca3af'} rx="2" />
              <text x={x + bw / 2} y={y.cf >= 0 ? y1 - 5 : y2 + 13} textAnchor="middle" fontSize="11" fill="#374151">{mm(y.cf, 1)}</text>
              <text x={x + bw / 2} y={H + Y0 + 34} textAnchor="middle" fontSize="11" fill="#6b7280">{y.year ? `Year ${y.year}` : 'At close'}</text>
            </g>); })}
        </svg>
        <div className="flex gap-4 text-[12px] text-gray-600"><span className="flex items-center gap-1.5"><i className="inline-block h-2 w-2 rounded-sm bg-gray-400" />Equity outflow</span><span className="flex items-center gap-1.5"><i className="inline-block h-2 w-2 rounded-sm bg-blue-600" />Net inflow</span></div>
        <div className="mt-2 flex justify-between border-t border-gray-100 pt-2 text-[12px] text-gray-500"><span>First delivery · month {r.timeline.delivery}</span><span>Stabilization · month {r.timeline.stabilization}</span><span>Exit · month {r.timeline.exit}</span></div>
      </Card>
      <details className="rounded-lg border border-gray-200 bg-white p-3">
        <summary className="cursor-pointer text-sm font-semibold">Compare with the reference-only annual screen</summary>
        <Card title="Different underwriting bases" subtitle="The engine's annual screen is not the selected monthly case and is not carried into its exports.">
        <Table testid="fin5-reconcile" cols={['', 'This model', 'Engine screen']} rows={[
          ['Total development cost', mm(r.budget.total), mm(fin.uses?.total_uses ?? NaN)],
          ['Stabilized NOI', mm(r.stabilized.noi), mm(fin.revenue?.stabilized_noi ?? NaN)],
          ['Sale value', mm(r.exit.gross), mm(fin.revenue?.sale_value ?? NaN)],
          ['Levered IRR', pc(r.returns.irr), pc(fin.returns?.irr_annual ?? NaN)],
        ]} />
        <p className="mt-2 text-[12.5px] text-gray-600">The detailed case also applies closing costs, contingencies and monthly loan draws, interest and lease-up. Differences may include acquisition price, timing and inputs. Compare the cost lines before interpreting the result.</p>
      </Card></details>
    </>
  );
};

const CompsView: React.FC<{ basis: FinanceBasis; values: ModelValues; excluded: Set<number>; setExcluded: (s: Set<number>) => void; current: CaseName; apply: (t: (typeof UNIT_TYPES)[number], v: number) => void }> = ({ basis, values, excluded, setExcluded, current, apply }) => {
  const [type, setType] = useState<(typeof UNIT_TYPES)[number]>('1br');
  const recs = compRecommendations(basis.comps, basis.compRadius, excluded);
  const rec = recs.find(x => x.unitType === type)!;
  const now = values[`rent_${type}` as ModelKey];
  const parcel = basis.sources.parcel;
  const pts = basis.comps.filter(c => c.lat != null && c.lon != null);
  const lats = [parcel?.lat ?? 0, ...pts.map(c => Number(c.lat))], lons = [parcel?.lon ?? 0, ...pts.map(c => Number(c.lon))];
  const [la0, la1, lo0, lo1] = [Math.min(...lats), Math.max(...lats), Math.min(...lons), Math.max(...lons)];
  const [showMap] = useState(() => compsMapAvailable());
  const px = (lon: number) => 20 + ((lon - lo0) / Math.max(1e-6, lo1 - lo0)) * 560, py = (lat: number) => 220 - ((lat - la0) / Math.max(1e-6, la1 - la0)) * 200;
  return (
    <Card title="Market comps" subtitle={`Rent comps from the database (cost.rent_comp), ${basis.comps.length} loaded; those within ${basis.compRadius} miles set the recommendation (radius from cost.assumption · mix_mf.comp_radius_mi).`} testid="fin5-comps">
      <div className="mb-3 flex gap-1">{UNIT_TYPES.map(t => <button key={t} type="button" aria-pressed={type === t} onClick={() => setType(t)} className={`rounded-md border px-2.5 py-1 text-[12.5px] font-semibold ${type === t ? 'border-blue-300 bg-blue-50 text-blue-700' : 'border-gray-200 text-gray-700'}`}>{UNIT_LABEL[t]}</button>)}</div>
      {parcel?.lat != null && parcel?.lon != null && pts.length > 0 && showMap && (
        <React.Suspense fallback={<div className="mb-3 h-80 w-full animate-pulse rounded-lg border border-gray-200 bg-gray-50" />}>
          <CompsMapLazy subject={{ lat: Number(parcel.lat), lon: Number(parcel.lon), label: 'Subject parcel' }} radiusMi={basis.compRadius}
            comps={basis.comps.map((c, i) => ({ c, n: i + 1 })).filter(({ c }) => c.lat != null && c.lon != null)
              .map(({ c, n }) => ({ id: c.comp_id, n, lat: Number(c.lat), lon: Number(c.lon), label: c.property, inSet: (c.dist_mi ?? 99) <= basis.compRadius && !excluded.has(c.comp_id) }))} />
        </React.Suspense>
      )}
      {parcel?.lat != null && pts.length > 0 && !showMap && (
        <svg viewBox="0 0 600 240" className="mb-3 h-56 w-full rounded-lg border border-gray-200 bg-gray-50" role="img" aria-label="Comps around the parcel, positioned by latitude and longitude">
          {pts.map((c, i) => { const inSet = (c.dist_mi ?? 99) <= basis.compRadius && !excluded.has(c.comp_id); return (
            <g key={c.comp_id}><circle cx={px(Number(c.lon))} cy={py(Number(c.lat))} r="9" fill={inSet ? '#2563eb' : '#9ca3af'} /><text x={px(Number(c.lon))} y={py(Number(c.lat)) + 4} textAnchor="middle" fontSize="10" fill="#fff">{i + 1}</text></g>); })}
          <rect x={px(Number(parcel.lon)) - 8} y={py(Number(parcel.lat)) - 8} width="16" height="16" fill="#111827" rx="2" /><text x={px(Number(parcel.lon))} y={py(Number(parcel.lat)) + 4} textAnchor="middle" fontSize="10" fill="#fff">S</text>
        </svg>
      )}
      <div className="mb-3 flex flex-wrap items-center gap-6 rounded-lg bg-blue-50 p-4" data-testid="fin5-comp-rec">
        <div><div className="text-[12px] text-gray-600">Recommended rent · median of eligible comps</div><div className="text-[24px] font-semibold">{rec.rent != null ? usd(rec.rent) : '—'}</div><div className="text-[12px] text-gray-600">{rec.n} propert{rec.n === 1 ? 'y' : 'ies'}{rec.n ? `: ${rec.properties.join(', ')}` : ''}</div></div>
        <div><div className="text-[12px] text-gray-600">Current {UNIT_LABEL[type]} assumption · {current}</div><div className="text-[24px] font-semibold">{usd(now)}</div><div className="text-[12px] text-gray-600">{rec.rent != null ? `${usd(rec.rent - now)} to reach the recommendation` : ''}</div></div>
        <button type="button" disabled={rec.rent == null || rec.n < 2} onClick={() => rec.rent != null && apply(type, rec.rent)} className="ml-auto rounded-lg bg-blue-600 px-4 py-2 text-[14px] font-semibold text-white disabled:opacity-50" data-testid="fin5-use-rec" title={rec.n < 2 ? 'At least two properties are needed' : undefined}>Use {UNIT_LABEL[type]} recommendation</button>
      </div>
      <Table cols={['Include', 'Property', 'Distance', 'Built / status', 'Units / occupancy', `${UNIT_LABEL[type]} rent`, 'Net SF · $/SF', 'Source']} align={['l', 'l', 'r', 'l', 'r', 'r', 'r', 'l']}
        rows={basis.comps.map((c, i) => { const u = (c.unit_rows ?? []).find(x => x.unit_type === type); const inRadius = (c.dist_mi ?? 99) <= basis.compRadius; return [
          <input key="c" type="checkbox" checked={inRadius && !excluded.has(c.comp_id)} disabled={!inRadius} onChange={e => { const s = new Set(excluded); if (e.target.checked) s.delete(c.comp_id); else s.add(c.comp_id); setExcluded(s); }} aria-label={`Include ${c.property}`} />,
          <span key="p"><span className="font-semibold text-blue-700">{i + 1} {c.property}</span><span className="block text-[11.5px] text-gray-500">{c.submarket ?? ''}</span></span>,
          c.dist_mi != null ? `${n0(c.dist_mi, 1)} mi` : '—',
          <span key="b">{c.year_built ?? '—'}<span className="block text-[11.5px] text-gray-500">{c.status ?? ''}</span></span>,
          `${c.units ?? '—'} / ${c.occupancy != null ? pc(c.occupancy, 0) : 'not reported'}`,
          u?.rent_month ? usd(u.rent_month) : '—',
          u?.net_sf ? `${n0(u.net_sf)} · $${n0((u.rent_month ?? 0) / u.net_sf, 2)}` : '—',
          <span key="s" className="text-[11.5px] text-gray-600">{c.source ?? ''}{c.as_of ? ` · ${c.as_of}` : ''}{!inRadius ? ' · outside radius' : ''}</span>,
        ]; })} />
      <p className="mt-2 text-[12px] text-gray-600">Method: the median asking rent of the included comps within the radius for the unit type. No concession data is loaded, so asking rent stands for effective rent. At least two properties are needed to apply a recommendation; it changes the selected case only.</p>
    </Card>
  );
};

type RowsFn = (keys: ModelKey[], results?: Partial<Record<ModelKey, string>>) => React.ReactNode;

const RevenueView: React.FC<{ inputsOnly: boolean; basis: FinanceBasis; r: ModelResult; values: ModelValues; rows: RowsFn; prog: () => ProgramCtl }> = ({ inputsOnly, basis, r, values, rows, prog }) => {
  const p = r.program;
  const pc_ = prog();
  return (
    <>
      <Card title="Unit mix and rents" subtitle={basis.programNote} testid="fin5-mix">
        <Table cols={['Unit type', 'Units', 'Avg. net SF', 'Monthly rent', ...(inputsOnly ? [] : ['$ / SF', 'Gross annual rent'])]} sumRows={[UNIT_TYPES.length]} testid="fin5-mix-table"
          rows={[...UNIT_TYPES.map(t => { const rent = values[`rent_${t}` as ModelKey]; return [UNIT_LABEL[t],
            <CellField key="u" value={p.units[t]} source={pc_.plan.units[t]} edited={pc_.edits.units?.[t] != null} label={`${UNIT_LABEL[t]} homes`} testid={`fin5-units-${t}`} width="w-16" onSet={v => pc_.setProgram('units', t, Math.round(v))} onReset={() => pc_.setProgram('units', t, null)} />,
            <CellField key="s" value={p.netSf[t]} source={pc_.plan.netSf[t]} edited={pc_.edits.netSf?.[t] != null} label={`${UNIT_LABEL[t]} average net SF`} testid={`fin5-netsf-${t}`} onSet={v => pc_.setProgram('netSf', t, v)} onReset={() => pc_.setProgram('netSf', t, null)} />,
            usd(rent), ...(inputsOnly ? [] : [p.netSf[t] ? `$${n0(rent / p.netSf[t], 2)}` : '—', usd(rent * p.units[t] * 12)])]; }),
            ...(inputsOnly ? [] : [['Total / weighted avg.', n0(p.totalUnits), p.totalUnits ? n0(p.netSfTotal / p.totalUnits) : '—', usd(p.avgRent), p.netSfTotal ? `$${n0(p.gprMonthly / p.netSfTotal, 2)}` : '—', usd(p.gprMonthly * 12)]])]} />
        <div className="mt-3">{rows(UNIT_TYPES.map(t => `rent_${t}` as ModelKey))}</div>
      </Card>
      <Card title="Revenue and lease-up" subtitle={inputsOnly ? '' : `Homes deliver at month ${r.timeline.delivery} and lease up evenly over ${r.timeline.leaseUp} months to stabilization at month ${r.timeline.stabilization}.`}>
        {rows(['vacancy', 'credit_loss_pct', 'bad_debt_pct', 'concession_months', 'absorption_units_per_month', 'other_income_per_occupied_unit', 'rent_growth'], {
          vacancy: `${pc(1 - values.vacancy)} occupied`, absorption_units_per_month: `${r.timeline.leaseUp}-month lease-up${values.absorption_units_per_month < 0.1 ? ' at the 0.1 unit/month minimum' : ''}`,
          concession_months: mm(r.months.reduce((a, m) => a + m.concessions, 0)), other_income_per_occupied_unit: `${mm(p.totalUnits * (1 - values.vacancy) * values.other_income_per_occupied_unit)} / yr stabilized`,
        })}
      </Card>
      {!inputsOnly && <div className="grid items-start gap-4 lg:grid-cols-2">
      <Card title="Delivery schedule" subtitle="The plan delivers as one phase; it leases from first delivery at the absorption rate." testid="fin5-delivery">
        <Table cols={['Phase', 'Homes', 'Construction starts', 'First delivery', 'Stabilizes']} rows={[['Phase 1', n0(p.totalUnits), 'Month 1', `Month ${r.timeline.delivery}`, `Month ${r.timeline.stabilization}`]]} />
      </Card>
      <Card title="Stabilized revenue bridge" subtitle="Annualized at starting rents, no future growth. A stabilized run rate can differ from an operating year." testid="fin5-rev-bridge">
        {(() => { const gpr = r.stabilized.gpr, vac = gpr * values.vacancy, collected = gpr - vac, credit = collected * values.credit_loss_pct, bad = collected * values.bad_debt_pct, other = p.totalUnits * (1 - values.vacancy) * values.other_income_per_occupied_unit;
          return <Table cols={['Revenue', 'Annual']} sumRows={[5]} rows={[['Gross potential rent', usd(gpr)], ['Vacancy loss', usd(-vac)], ['Credit loss', usd(-credit)], ['Bad debt', usd(-bad)], ['Other income', usd(other)], ['Effective gross income', usd(r.stabilized.egi)]]} />; })()}
      </Card>
      </div>}
    </>
  );
};

/**
 * The garage levels as priced, every line positive (owner, 2026-12-11: "Why would we ever have negative costs?"). The
 * engine's "garage inside the building rate, taken out" credit is already folded into the building line
 * (foldBudgetCredits), so the building line here is at the rate with DELUX's garage taken out and the levels add to it.
 */
const GarageCard: React.FC<{ inputsOnly: boolean; ledger: FinanceBasis['costLedger']; hard: number; gsf: number }> = ({ inputsOnly, ledger, hard, gsf }) => {
  const levels = ledger.garageLines, building = ledger.hardLine;
  const qty = (l: { qty?: number; qty_unit?: string }) => l.qty != null ? `${n0(l.qty)} ${l.qty_unit === 'SF garage' ? 'sq ft of garage' : l.qty_unit ?? ''}` : '—';
  const rate = (l: { rate?: number; qty_unit?: string }) => l.rate != null ? `${l.rate < 0 ? '-' : ''}$${n0(Math.abs(l.rate), 2)}${l.qty_unit === 'GSF' ? ' / GSF' : ''}` : '—';
  const rows: React.ReactNode[][] = [...levels.map(l => [l.line, qty(l), rate(l), usd(l.amount)]), ['Structured parking, all levels', '', '', usd(ledger.garage)]];
  const sums = [levels.length];
  const included = !inputsOnly && !!building?.qty && building.qty > 0 && ledger.buildingRate != null && hard >= ledger.garage && gsf > 0;
  if (building && included) {
    const vertical = hard - ledger.garage;
    rows.push([building.line, qty({ ...building, qty: gsf }), rate({ ...building, rate: vertical / gsf }), usd(vertical)], ['Building with structured parking', '', '', usd(hard)]);
    sums.push(rows.length - 1);
  }
  return (
    <Card title="Structured parking" subtitle={inputsOnly ? 'Quoted garage costs. The combined building cost is paused until the areas agree.' : included ? 'Garage levels retain their quoted cost when residential area changes. The basement dig is under Separate site construction.' : 'Quoted garage levels for reference. The current building budget cannot cover these levels.'} testid="fin5-garage">
      <Table cols={['Cost item', 'Quantity', 'Rate', 'Amount']} sumRows={sums} rows={rows} />
      {building?.note && <p className="mt-2 text-[12px] text-gray-600" data-testid="fin5-garage-note">{building.note}</p>}
    </Card>
  );
};

const BudgetView: React.FC<{ inputsOnly: boolean; basis: FinanceBasis; r: ModelResult; values: ModelValues; rows: RowsFn; prog: () => ProgramCtl; budgetEdits: Record<string, number>; onBudgetEdit: EditLine }> = ({ inputsOnly, basis, r, values, rows, prog, budgetEdits, onBudgetEdit }) => {
  const b = r.budget;
  const pc_ = prog();
  return (
    <>
      {inputsOnly ? <Card title="Project uses" testid="fin5-uses">
        <p>{n0(r.program.gsf)} GSF · Correct the area or unit mix to see projected costs.</p>
      </Card> : <Card title="Project uses" subtitle="Every line is a formula over the inputs below; the total reconciles to Financing & Carry and the monthly cash flow." testid="fin5-uses">
        <Table cols={['Project uses', 'Cost', '$ / unit']} sumRows={[12]} rows={[
          ['Land', b.land], ['Closing costs', b.closing], ['Acquisition fee', b.acqFee], ['Permits, capacity and taps', b.cityFees],
          [`${basis.inputs.hard_cost_psf.label} (${n0(r.program.gsf)} GSF × $${n0(values.hard_cost_psf, 2)})`, b.hard], ['Separate site construction', b.sitework], ['Hard cost contingency', b.contingency], ['Soft costs and design', b.soft], ['Developer fee', b.devFee],
          ['Pre-opening land tax carry', b.carry], ['Loan origination fee', b.loanFee], ['Interest to stabilization', b.interestToStabilization], ['Total development cost', b.total],
        ].map(([l, v]) => [l as string, usd(v as number), usd((v as number) / Math.max(1, r.program.totalUnits))])} />
      </Card>}
      {!!basis.costLedger.issues.length && <Card title="Budget basis needs review" testid="fin5-budget-evidence">
        <ul className="list-disc space-y-1 pl-5 text-sm text-amber-950">{basis.costLedger.issues.map((issue, i) => <li key={i}>{issue}</li>)}</ul>
      </Card>}
      <Card title="Budget detail" subtitle={inputsOnly ? 'Line allocations are paused. Your edits are retained.' : 'The building and soft-cost templates are editable allocations. A separate site takeoff is shown below.'} testid="fin5-budget-detail-card">
        <BudgetDetail inputsOnly={inputsOnly} hardTotal={b.hard} softTotal={b.soft} contingency={b.contingency} devFee={b.devFee} gsf={r.program.gsf} units={r.program.totalUnits} edits={budgetEdits} sitework={b.sitework} sitePriced={sitePricedSeparately(basis.costLedger)} onEdit={onBudgetEdit} />
      </Card>
      <Card title="Acquisition, construction and soft costs">
        <div className="mb-2 flex flex-wrap items-center gap-3 rounded-lg bg-gray-50 px-3 py-2 text-[13.5px]" data-testid="fin5-gsf-row">
          <span className="text-gray-900">Gross building area</span>
          <CellField value={r.program.gsf} source={pc_.plan.gsf} edited={pc_.edits.gsf != null} label="Gross building area (GSF)" testid="fin5-gsf" width="w-28" onSet={v => pc_.setGsf(v)} onReset={() => pc_.setGsf(null)} />
          <span className="text-[12px] text-gray-500">{basis.costLedger.garage > 0 ? 'The all-in rate includes fixed garage costs. Editing the rate replaces the full building allowance for this case.' : 'GSF · from the plan unless edited. Hard cost is GSF × the $/GSF below for every case.'}</span>
        </div>
        {rows(['land', 'closing_pct', 'acq_fee_pct', 'hard_cost_psf', 'sitework', 'hard_contingency_pct', 'soft_pct', 'dev_fee_pct', 'construction_months', 'city_fees'], {
          land: usd(b.land), closing_pct: usd(b.closing), acq_fee_pct: usd(b.acqFee), hard_cost_psf: usd(b.hard), sitework: usd(b.sitework), hard_contingency_pct: usd(b.contingency), soft_pct: usd(b.soft), dev_fee_pct: usd(b.devFee), city_fees: usd(b.cityFees),
        })}
      </Card>
      {!!basis.costLedger.garageLines.length && <GarageCard inputsOnly={inputsOnly} ledger={basis.costLedger} hard={b.hard} gsf={r.program.gsf} />}
      <Card title="Separate site construction" subtitle="Detail behind the selected site budget. Costs are drawn during construction, not charged as fees." testid="fin5-sitework">
        <Table cols={['Cost item', 'Quantity', 'Amount']} rows={basis.costLedger.siteLines.map(line => [
          line.line, line.qty != null ? `${n0(line.qty, 1)} ${line.qty_unit ?? ''}` : '—', usd(line.amount),
        ])} />
        {!basis.costLedger.siteLines.length && <p className="text-sm text-gray-600">No separate itemized site figures on this basis.</p>}
      </Card>
      <Card title="Permits, capacity and taps" subtitle="Metro Nashville fee schedule (cost.fee_schedule), priced on the plan by the engine. Edit the total above to change it for this case." testid="fin5-fees">
        <Table cols={['Fee', 'Quantity', 'Rate', 'Amount']} sumRows={[basis.feeLines.length]} rows={[...basis.feeLines.map(f => [f.line, f.qty != null ? `${n0(f.qty, f.qty < 10 ? 0 : 0)} ${f.qty_unit ?? ''}` : '', f.rate != null ? (f.rate > 0 && f.rate < 1 ? pc(f.rate) : usd(f.rate)) : '', usd(f.amount)]),
          ['Total', '', '', usd(basis.feeLines.reduce((a, f) => a + f.amount, 0))]]} />
        {basis.inputs.city_fees.source.caveat && <p className="mt-2 text-[12px] text-amber-800">{basis.inputs.city_fees.source.caveat}</p>}
      </Card>
    </>
  );
};

const OpexView: React.FC<{ inputsOnly: boolean; basis: FinanceBasis; r: ModelResult; values: ModelValues; rows: RowsFn }> = ({ inputsOnly, basis, r, values, rows }) => {
  const u = r.program.totalUnits;
  const staff = basis.sources.staffing;
  const appraised = r.budget.direct * values.tax_appraisal_share_of_cost;
  return (
    <>
      <Card title={inputsOnly ? 'Operating expense assumptions' : 'Operating expenses · stabilized year'} subtitle="Per-unit lines from the assumption registry, payroll from the staffing table, taxes from the Metro rate on the assessor's expected appraisal." testid="fin5-opex">
        {rows([...FIXED_OPEX_KEYS, 'payroll_per_unit', 'mgmt_fee_pct', 'expense_growth'], { ...Object.fromEntries([...FIXED_OPEX_KEYS, 'payroll_per_unit'].map(k => [k, `${usd(values[k as ModelKey] * u)} / yr`])), mgmt_fee_pct: `${usd(r.stabilized.egi * values.mgmt_fee_pct)} / yr`, expense_growth: 'from first delivery' })}
        {!inputsOnly && <Table cols={['', 'Annual', '$ / unit']} sumRows={[2]} rows={[
          ['Effective gross income', usd(r.stabilized.egi), usd(r.stabilized.egi / u)], ['Operating expenses incl. taxes and management', usd(r.stabilized.opex), usd(r.stabilized.opex / u)], ['Net operating income', usd(r.stabilized.noi), usd(r.stabilized.noi / u)],
        ]} />}
      </Card>
      <Card title="Real estate taxes" subtitle="Appraisal as a share of direct cost, times the commercial assessment ratio and the district rate.">
        {rows(['tax_appraisal_share_of_cost', 'assessment_ratio', 'tax_rate_per_100'], { tax_appraisal_share_of_cost: `${usd(appraised)} appraised`, assessment_ratio: `${usd(appraised * values.assessment_ratio)} assessed`, tax_rate_per_100: `${usd(appraised * values.assessment_ratio * values.tax_rate_per_100 / 100)} / yr` })}
      </Card>
      <Card title="Staffing library" subtitle="cost.mf_staffing (library_v1): the engine sizes payroll from these rows; the payroll input above is its result per unit." testid="fin5-staff">
        <Table cols={['Position', 'FTE per 100 units', 'Minimum FTE', 'Hourly', 'Burden', ...(inputsOnly ? [] : ['FTE here']), 'Source']} align={['l', 'r', 'r', 'r', 'r', 'r', 'l']}
          rows={staff.map(s => [s.position, n0(s.fte_per_100_units, 3), n0(s.min_fte, 1), usd(s.hourly), pc(s.burden, 0), ...(inputsOnly ? [] : [n0(Math.max(s.min_fte, s.fte_per_100_units * u / 100), 2)]), <span key="s" className="text-[11.5px] text-gray-600">{s.source ?? ''}</span>])} />
      </Card>
    </>
  );
};

const FinancingView: React.FC<{ r: ModelResult; rows: RowsFn }> = ({ r, rows }) => {
  const peak = Math.max(...r.months.map(m => m.balance));
  const b = r.budget;
  return (
    <>
      <Card title="Sources & uses" subtitle="Gross development basis through stabilization. Equity and lease-up operating cash fund what the loan does not." testid="fin5-sources-uses">
        <div className="grid gap-4 md:grid-cols-2">
          <Table cols={['Sources', 'Amount']} sumRows={[2]} rows={[['Construction loan commitment', usd(b.loanCommitment)], ['Non-debt funding (equity and lease-up cash flow)', usd(b.total - b.loanCommitment)], ['Total sources', usd(b.total)]]} />
          <Table cols={['Uses', 'Amount']} sumRows={[4]} rows={[['Acquisition and direct development', usd(b.direct)], ['Pre-opening land tax carry', usd(b.carry)], ['Loan origination fee', usd(b.loanFee)], ['Interest before stabilization', usd(b.interestToStabilization)], ['Total development cost', usd(b.total)]]} />
        </div>
      </Card>
      <Card title="Construction loan" subtitle="The loan funds its share of every month's direct spend; interest accrues on the average balance and is paid monthly; the balance is repaid from the sale." testid="fin5-loan">
        {rows(['loan_ltc', 'sofr', 'loan_spread', 'loan_fee_pct'], { loan_ltc: `${usd(r.budget.loanCommitment)} commitment`, sofr: `${pc(r.rate, 2)} all-in`, loan_fee_pct: usd(r.budget.loanFee) })}
        <Table cols={['', 'Amount']} rows={[['Peak balance', usd(peak)], ['Interest to stabilization', usd(r.budget.interestToStabilization)], ['Interest over the hold', usd(r.months.filter(m => m.m <= r.timeline.exit).reduce((a, m) => a + m.interest, 0))],
          ['Debt yield at stabilization', pc(r.returns.debtYield, 2)], ['Interest coverage (NOI / interest)', `${n0(r.returns.dscr, 2)}×`], ['Pre-opening land tax carry', usd(r.budget.carry)]]} />
      </Card>
      <Card title="Exit">{rows(['exit_cap', 'sale_cost_pct', 'hold_years', 'target_value_to_cost'], { exit_cap: `${mm(r.exit.gross)} sale value`, sale_cost_pct: usd(r.exit.selling), hold_years: `sale at month ${r.timeline.exit}`, target_value_to_cost: `${n0(r.returns.valueToCost, 2)}× now` })}</Card>
    </>
  );
};

const CF_COLS: Array<[string, (m: MonthRow) => number]> = [
  ['Direct dev.', m => -m.spend], ['Carry', m => -m.carry], ['Fin. fee', m => -m.loanFee], ['Debt draw', m => m.draw], ['EGI', m => m.egi],
  ['OpEx', m => -(m.egi - m.noi)], ['NOI', m => m.noi], ['Interest', m => -m.interest], ['Sponsor AM fee', m => -m.amFee], ['Net sale', m => m.gross - m.selling - m.payoff], ['Equity CF', m => m.cf],
];
const CashFlowView: React.FC<{ r: ModelResult; go: (t: SubTab) => void }> = ({ r, go }) => {
  const [gran, setGran] = useState<'Annual' | 'Monthly'>('Annual');
  const hold = r.months.filter(m => m.m <= r.timeline.exit);
  const periods = periodsOf(hold, gran);
  const fmt = gran === 'Annual' ? (x: number) => mm(x) : usd;
  const e = r.exit;
  return (
    <>
      <Card title="Cash flow schedule" subtitle={`Levered project cash flow from close to sale${gran === 'Annual' ? '. Values are in $M' : ''}. Direct dev. + carry + fin. fee + debt draw + NOI + interest + AM fee + net sale = equity CF.`} action={<Seg label="Cash flow periods" options={['Annual', 'Monthly'] as const} value={gran} onChange={setGran} />} testid="fin5-cashflow">
        <div className={gran === 'Monthly' ? 'max-h-[32rem] overflow-y-auto' : ''}>
          <Table testid="fin5-cf-table" cols={['Period', ...CF_COLS.map(c => c[0])]} sumRows={[periods.length]}
            rows={[...periods.map(pd => [pd.label, ...CF_COLS.map(([, f]) => fmt(total(pd.rows, f)))]), ['Total', ...CF_COLS.map(([, f]) => fmt(total(hold, f)))]]} />
        </div>
        <p className="mt-2 text-[12px] text-gray-600">OpEx is EGI less NOI (operating expenses, management and taxes); it is shown for reading and is not added again. Net sale deducts selling costs and the loan payoff. Asset-management fees come off below NOI, before cash reaches the waterfall.</p>
      </Card>
      <Card title="Exit bridge" subtitle="The next 12 months of NOI are capitalized at the case's exit cap." action={<button type="button" className="text-[13px] font-semibold text-blue-700" onClick={() => go('GP / LP Waterfall')}>Open GP / LP Waterfall →</button>} testid="fin5-exit-bridge">
        <Table cols={[`Sale at month ${r.timeline.exit}`, 'Amount']} sumRows={[4]} rows={[['Forward NOI', usd(e.forwardNoi)], ['Gross sale price', usd(e.gross)], ['Selling costs', usd(-e.selling)], ['Debt payoff', usd(-e.payoff)], ['Net sale proceeds', usd(e.net)]]} />
      </Card>
    </>
  );
};

const WaterfallView: React.FC<{ r: ModelResult; rows: RowsFn; values: ModelValues; current: CaseName }> = ({ r, rows, values, current }) => {
  const w = r.waterfall;
  const [gran, setGran] = useState<'Annual' | 'Monthly'>('Annual');
  const ret = (label: string, x: { invested: number; distributed: number; profit: number; irr: number; multiple: number }) => [label, usd(x.invested), usd(x.distributed), usd(x.profit), pc(x.irr), mult(x.multiple)];
  const t2 = Math.max(0.01, values.tier2_lp_share), t3 = values.tier3_lp_share;
  const pool2 = w.tier2 * t2, pool3 = w.tier3 * t3, distributed = w.tier1 + w.tier2 + w.tier3;
  const capReturned = total(w.rows, x => x.capPaid), prefPaid = total(w.rows, x => x.prefPaid);
  const reached = w.tier3 > 1e-4 ? 'Tier 3 reached' : w.tier2 > 1e-4 ? 'Tier 2 reached' : w.tier1 > 1e-4 ? 'Tier 1 only' : 'No distributions';
  const maxErr = Math.max(0, ...w.rows.map(x => Math.abs(x.cf - x.lpNet - x.gpNet)));
  const periods = periodsOf(w.rows, gran);
  const sch: Array<[string, (x: WaterfallRow) => number]> = [['Equity in', x => x.contribution], ['Cash out', x => x.distributable], ['Tier 1', x => x.tier1], ['Tier 2', x => x.tier2], ['Tier 3', x => x.tier3],
    ['LP net CF', x => x.lpNet], ['GP co-invest net CF', x => x.gpCoOut - x.gpIn], ['GP promote', x => x.promote], ['GP total net CF', x => x.gpNet]];
  const fmt = gran === 'Annual' ? (x: number) => mm(x) : usd;
  return (
    <>
      <Card title="GP / LP waterfall" subtitle="Monthly contributions and distributions split between the LP, GP co-invest and GP promote. Annual views sum the monthly allocations." action={<Badge>{current}</Badge>} testid="fin5-waterfall">
        <Table cols={['Position', 'Equity contributed', 'Distributions', 'Net profit', 'IRR', 'Equity multiple']} sumRows={[1]} rows={[
          ret('Project equity · before promote', { invested: r.returns.equity, distributed: r.returns.distributions, profit: r.returns.profit, irr: r.returns.irr, multiple: r.returns.multiple }),
          ret('LP · net to investor', w.lp), ret('GP co-invest · excluding promote', w.gpCo), ret('GP equity · including promote, excluding fees', w.gp)]} />
        <div className="mt-2 flex justify-between border-t border-gray-100 pt-2 text-[12px] text-gray-600" data-testid="fin5-wf-check"><span>{reached}</span><span>{maxErr < 0.005 ? 'Monthly allocations reconcile to project equity cash flow.' : `Check monthly allocations (off by up to ${usd(maxErr)}).`}</span></div>
      </Card>
      <Card title="Waterfall terms" subtitle="Edit terms for the selected case. The investor pool includes both LP equity and GP co-invest.">{rows(['gp_coinvest_pct', 'pref_rate', 'tier2_hurdle_irr', 'tier2_lp_share', 'tier3_lp_share', 'am_fee_pct'], { gp_coinvest_pct: `${pc(1 - values.gp_coinvest_pct)} LP equity`, pref_rate: `${pc((1 + values.pref_rate) ** (1 / 12) - 1, 3)} monthly accrual`, tier2_hurdle_irr: 'Investor pool before LP/GP split', tier2_lp_share: values.tier2_lp_share < t2 ? '1% minimum investor share applied · 99% GP promote' : `${pc(1 - t2)} GP promote`, tier3_lp_share: `${pc(1 - values.tier3_lp_share)} GP promote`, am_fee_pct: `${usd(w.amFees)} over hold` })}</Card>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Distribution tiers" subtitle="Tier 1 pays the accrued preferred return, then returns capital, before any promote." testid="fin5-tiers">
          <Table cols={['Tier', 'Cash allocated', 'To investors', 'GP promote']} sumRows={[3]} rows={[['1 · Capital and pref', usd(w.tier1), usd(w.tier1), usd(0)], [`2 · To the ${pc(values.tier2_hurdle_irr, 0)} hurdle`, usd(w.tier2), usd(pool2), usd(w.tier2 - pool2)], ['3 · Residual split', usd(w.tier3), usd(pool3), usd(w.tier3 - pool3)], ['Total distributions', usd(distributed), usd(w.tier1 + pool2 + pool3), usd(w.promote)]]} />
          <div className="mt-2 flex justify-between border-t border-gray-100 pt-2 text-[12px] text-gray-600"><span>Capital returned {usd(capReturned)}</span><span>Preferred return paid {usd(prefPaid)}</span></div>
        </Card>
        <Card title="Sponsor economics" subtitle="Sponsor fees are shown separately from the equity waterfall. Fees are gross revenue, not sponsor profit." testid="fin5-sponsor">
          <Table cols={['GP component', 'Amount']} sumRows={[5]} rows={[['Co-invest distributions less contributions', usd(w.gpCo.profit)], ['GP promote', usd(w.promote)], ['Acquisition fee', usd(r.budget.acqFee)], ['Developer fee', usd(r.budget.devFee)], ['Asset-management fee', usd(w.amFees)],
            ['GP equity profit + gross fees', usd(w.gp.profit + r.budget.acqFee + r.budget.devFee + w.amFees)]]} />
        </Card>
      </div>
      <Card title="Distribution schedule" subtitle={`${gran === 'Annual' ? 'Amounts in $M. ' : ''}Sponsor fee income is excluded from GP net cash flow below.`} action={<Seg label="Distribution periods" options={['Annual', 'Monthly'] as const} value={gran} onChange={setGran} />} testid="fin5-wf-schedule">
        <div className={gran === 'Monthly' ? 'max-h-[32rem] overflow-y-auto' : ''}>
          <Table cols={['Period', ...sch.map(c => c[0])]} sumRows={[periods.length]} rows={[...periods.map(pd => [pd.label, ...sch.map(([, f]) => fmt(total(pd.rows, f)))]), ['Total', ...sch.map(([, f]) => fmt(total(w.rows, f)))]]} />
        </div>
      </Card>
      <Card title="Unpaid balances at exit" subtitle="No catch-up or clawback is modeled." testid="fin5-unpaid">
        <Table cols={['Item', 'Remaining after exit']} rows={[['Unreturned capital', usd(w.unpaid.capital)], ['Unpaid preferred return', usd(w.unpaid.pref)], ['Investor cash still needed to reach the tier 2 hurdle', usd(w.unpaid.hurdle)]]} />
      </Card>
    </>
  );
};

const SensitivityView: React.FC<{ basis: FinanceBasis; values: ModelValues }> = ({ basis, values }) => {
  const [metric, setMetric] = useState<'IRR' | 'Equity multiple'>('IRR');
  const caps = [-0.005, -0.0025, 0, 0.0025, 0.005], rents = [-0.1, -0.05, 0, 0.05, 0.1], costs = [-0.1, -0.05, 0, 0.05, 0.1];
  // rows are rent changes and columns exit caps, as in the mockup; each cell re-runs the monthly model
  const runs = useMemo(() => sensitivity(basis.program, values, 'exit_cap', caps, 'rent_all', rents, r => r, { row: 'add', col: 'mul' }), [basis, values]); // eslint-disable-line react-hooks/exhaustive-deps
  const yoc = useMemo(() => sensitivity(basis.program, values, 'hard_cost_psf', costs, 'rent_all', rents, r => r.returns.yieldOnCost, { row: 'mul', col: 'mul' }), [basis, values]); // eslint-disable-line react-hooks/exhaustive-deps
  const land = useMemo(() => residualLand(basis.program, values), [basis, values]);
  const pick = (x: ModelResult) => (metric === 'IRR' ? x.returns.irr : x.returns.multiple);
  const show = (x: number) => (metric === 'IRR' ? pc(x) : mult(x));
  const base = pick(runs[2]![2]!);
  const avgRent = runs[2]![2]!.program.avgRent;
  const stress = useMemo(() => {
    const p = basis.program, units = runs[2]![2]!.program.totalUnits, L = runs[2]![2]!.timeline.leaseUp;
    const run = (o: Partial<ModelValues>, rentMul = 1) => runModel(p, { ...values, ...o, ...(rentMul !== 1 ? Object.fromEntries(UNIT_TYPES.map(t => [`rent_${t}`, values[`rent_${t}` as ModelKey] * rentMul])) : {}) });
    return [
      ['Rent −5%', run({}, 0.95)], ['Hard costs +15%', run({ hard_cost_psf: values.hard_cost_psf * 1.15 })], ['Lease-up +6 months', run({ absorption_units_per_month: units / (L + 6) })],
      ['Interest +150 bps', run({ loan_spread: values.loan_spread + 0.015 })], ['Exit cap +75 bps', run({ exit_cap: values.exit_cap + 0.0075 })],
    ] as Array<[string, ModelResult]>;
  }, [basis, values, runs]);
  return (
    <>
      <Card title="Rent × exit cap" subtitle="Rent changes scale every unit-type rent, including applied comp rents. The outlined cell is the selected case." action={<Seg label="Sensitivity metric" options={['IRR', 'Equity multiple'] as const} value={metric} onChange={setMetric} />} testid="fin5-sens-irr">
        <Table cols={['Rent change', ...caps.map(c => pc(values.exit_cap + c, 2))]} rows={rents.map((rc, j) => [`${rc > 0 ? '+' : rc < 0 ? '−' : ''}${pc(Math.abs(rc), 0)} · ${usd(avgRent * (1 + rc))}`,
          ...caps.map((_, i) => { const x = pick(runs[i]![j]!); const at = i === 2 && j === 2; return <span key={i} className={`inline-block min-w-[4.5rem] rounded px-1.5 py-0.5 text-center ${x < base - 1e-9 ? 'bg-orange-50 text-orange-900' : 'bg-blue-50 text-blue-900'} ${at ? 'font-bold outline outline-2 outline-blue-600' : ''}`}>{show(x)}</span>; })])} />
        <div className="mt-2 flex gap-4 text-[12px] text-gray-600"><span className="flex items-center gap-1.5"><i className="inline-block h-2 w-2 rounded-sm bg-orange-200" />Below the selected case</span><span className="flex items-center gap-1.5"><i className="inline-block h-2 w-2 rounded-sm bg-blue-200" />At or above the selected case</span></div>
      </Card>
      <Card title="Individual downside tests" subtitle="One change at a time, measured against the selected case." testid="fin5-stress">
        <Table cols={['Stress', 'Levered IRR', 'Equity multiple', 'Peak cumulative equity']} rows={stress.map(([l, x]) => [l, pc(x.returns.irr), mult(x.returns.multiple), mm(x.returns.peakEquity)])} />
      </Card>
      <Card title="Yield on cost · hard cost × rent" subtitle="Hard cost per GSF against all rents." testid="fin5-sens-yoc">
        <Table cols={['', ...rents.map(s2 => `Rent ${s2 > 0 ? '+' : ''}${pc(s2, 0)}`)]} rows={yoc.map((row, i) => [`Hard cost $${n0(values.hard_cost_psf * (1 + costs[i]!), 0)} / GSF`, ...row.map((x, j) => <span key={j} className={i === 2 && j === 2 ? 'rounded px-1 font-semibold outline outline-2 outline-blue-600' : ''}>{pc(x, 2)}</span>)])} />
      </Card>
      <Card title="Residual land value" subtitle={`The land price at which value over total cost meets the ${n0(values.target_value_to_cost, 2)}× target (cost.assumption · fin_mf.target_value_to_cost).`} testid="fin5-residual">
        <p className="text-[22px] font-semibold">{land.supported ? usd(land.land) : 'No supported bid'}</p>
        <p className="text-[13px] text-gray-600">{land.supported ? `Against ${usd(values.land)} in this case.` : `Even with free land the plan reaches ${n0(land.vtcAtZero, 2)}×, short of the target.`}</p>
      </Card>
    </>
  );
};
