/**
 * The Financials tab for a for-sale plan (detached lots or townhomes): build and sell on a rolling cadence (owner,
 * 2026-12-01). Sales recycle into the next starts, so debt and equity each peak once. Every input shows where it comes
 * from (the plan, the engine's for-sale proforma or the assumption registry) and can be edited and reset.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { RotateCcw, Download } from 'lucide-react';
import { salePricesByPlan, salePriceSearch, type FinancialsResult } from '../api/planFinancials';
import { fetchProformaSources, type ProformaSources, type SourcesState } from './sources';
import { supabase } from '../../../lib/supabase';
import { HouseSaleEvidence, type ClosedHouseSale } from './HouseSaleEvidence';
import { LandAcquisition } from './LandAcquisition';
import { saleBudget, saleDesignRows, modeledSaleBasis, salePlanBasis, salePlanTotals, salePriceSourceFlag, salePublicationBlock, saleStressCases, tooFewProductSales } from './forSalePresentation';
import type { LandTerms } from './supportedLand';
import { forSaleLand, runForSale, saleFundingIssue, saleProgramIssue, forSaleByYear, SITEWORK_ALLOWANCE, SITEWORK_TAKEOFF, type ForSaleKey, type ForSaleResult, type ForSaleValues } from './forSaleModel';
import { usd, mm, pc, tableWidth, FIN_PAGE } from './FinancialsV5';
import { SaleComps, activeSaleEvidence, type AppliedSaleEvidence, type SaleCompSet } from './SaleComps';
import { exportForSaleWorkbook } from './exportWorkbook';
import { inputPercent, SHARE_LIMITS } from './inputLimits';
import { workbookFailure, type WorkbookFailure } from './exportFailure';
import { SalePhaseEditor, SaleFacilityEditor } from './AdvancedSaleInputs';
import { WorkbookFailureNotice } from './WorkbookFailureNotice';

type Unit = 'usd' | 'pct' | 'months' | 'per_month' | 'psf' | 'sf' | 'homes';
interface Spec { key: ForSaleKey; label: string; group: 'Program and price' | 'Cost' | 'Cadence' | 'Loan' | 'Waterfall'; unit: Unit; value: number; source: string; ref: string; chosen?: boolean; locked?: boolean; warning?: string }

const mult = (x: number) => (Number.isFinite(x) ? `${x.toFixed(2)}×` : '—');
const n0 = (x: number, d = 0) => (Number.isFinite(x) ? x.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }) : '—');

export type ForSaleEdits = Partial<ForSaleValues> & LandTerms & { closedSales?: ClosedHouseSale[]; appliedSaleEvidence?: AppliedSaleEvidence };
export function forSaleCase(specs: Spec[], edits: ForSaleEdits) {
  const input = Object.fromEntries(specs.map(s => [s.key, s.value])) as unknown as ForSaleValues;
  // A saved override cannot replace the count on the selected drawing.
  const values = { ...input, ...edits, homes: input.homes } as ForSaleValues;
  if (values.homes === 1 && edits.gc_fee_rate == null && edits.gc_fee_per_home != null) {
    const basis = values.home_sf * values.vertical_psf + values.sitework * values.gc_sitework_share;
    if (basis > 0) values.gc_fee_rate = edits.gc_fee_per_home / basis;
  }
  const limit = forSaleLand(values);
  values.land = edits.land ?? edits.askingPrice ?? limit ?? 0;
  return { values, limit };
}

/** The inputs and where each comes from */
export function forSaleSpecs(fin: FinancialsResult, src: ProformaSources, homes: number, kind: 'sf' | 'th'): Spec[] {
  const A = (product: string, key: string) => src.assumptions.find(a => a.product === product && a.key === key);
  const val = (product: string, key: string, fb: number) => { const v = A(product, key)?.value; return v == null || !Number.isFinite(v) ? fb : v; };
  const note = (product: string, key: string) => {
    const source = A(product, key);
    return source?.value != null && Number.isFinite(source.value) ? source.note ?? 'Assumption registry' : 'Editable fallback. No usable value in the assumption registry.';
  };
  const chosen = (product: string, key: string) => A(product, key)?.value == null || !Number.isFinite(A(product, key)?.value) || !!A(product, key)?.proxy;
  const flags = fin.flags ?? [];
  const flag = (re: RegExp) => flags.find(f => re.test(f)) ?? null;
  const budget = fin.budget ?? [];
  const units = fin.units ?? homes;
  const vertLine = budget.find(b => /^Vertical construction/i.test(b.line));
  const homeSf = vertLine?.qty && units ? vertLine.qty / units : val(kind === 'th' ? 'th' : 'sfd', 'home_sf', 2000);
  const gross = Number((fin.revenue as Record<string, number> | undefined)?.gross_sales ?? 0);
  const price = units ? gross / units : 0;
  const hp = kind === 'th' ? 'th' : 'sfd';
  const thinProduct = tooFewProductSales(flags);
  const r = (key: ForSaleKey, label: string, group: Spec['group'], unit: Unit, product: string, k: string, fb: number): Spec =>
    ({ key, label, group, unit, value: val(product, k, fb), source: note(product, k), ref: `cost.assumption · ${product}.${k}`, chosen: chosen(product, k) });
  const starts = val('fin_res', 'starts_per_month', 4);
  return [
    { key: 'homes', label: kind === 'th' ? 'Townhomes' : 'Homes (one per lot)', group: 'Program and price', unit: 'homes', value: homes, source: 'The plan on the sheet', ref: 'plan', locked: true },
    { key: 'home_sf', label: 'Home size', group: 'Program and price', unit: 'sf', value: homeSf, source: fin.house_pricing ? (fin.house_pricing.unassignedHomes > 0 ? 'Weighted from the homes drawn on the plan and the engine allowance for lots without one' : 'Weighted from the homes drawn on the plan') : flag(/^home_size/)?.replace(/^home_size_from_local_homes: /, '') ?? 'The engine\'s home size for the plan', ref: 'fn_plan_financials · vertical qty / homes' },
    { key: 'price_per_home', label: 'Sale price per home', group: 'Program and price', unit: 'usd', value: price, source: salePriceSourceFlag(flags)?.replace(/^price_from_new_home_sales: /, 'New-home sales: ') ?? 'The engine\'s sale price for the plan', ref: 'fn_plan_financials · gross sales / homes', chosen: !flag(/^price_from_new_home_sales/), ...(thinProduct ? { warning: thinProduct } : {}) },
    { key: 'price_growth', label: 'Sale price growth', group: 'Program and price', unit: 'pct', value: 0, source: 'Untrended, as the engine prices recorded sales', ref: 'none loaded', chosen: true },
    { key: 'land', label: 'Land', group: 'Cost', unit: 'usd', value: 0, source: 'Seller ask or design-supported estimate unless manually locked', ref: 'Rolling monthly model' },
    { key: 'target_margin_on_cost', label: 'Target profit on cost', group: 'Cost', unit: 'pct', value: val('fin_res', 'target_margin_on_cost', 0.10), source: A('fin_res', 'target_margin_on_cost') ? note('fin_res', 'target_margin_on_cost') : 'Editable starting hurdle of 10%', ref: 'Profit divided by total cost before selling costs' },
    r('closing_pct', 'Closing costs (recordation)', 'Cost', 'pct', 'fin_mf', 'closing_pct', 0.0037),
    { key: 'sitework', label: 'Sitework', group: 'Cost', unit: 'usd', value: fin.uses?.sitework ?? 0, source: flag(/sitework_priced_per_lot/) ? SITEWORK_ALLOWANCE : SITEWORK_TAKEOFF, ref: 'fn_plan_financials · uses.sitework', chosen: !!flag(/sitework_priced_per_lot/) },
    { key: 'city_fees', label: 'Permits, capacity and taps', group: 'Cost', unit: 'usd', value: fin.uses?.city_fees ?? 0, source: 'Metro fee schedule priced on the plan', ref: 'cost.fee_schedule · fn_dev_fees' },
    r('vertical_psf', 'Vertical cost', 'Cost', 'psf', hp, 'vertical_psf', 176),
    ...(homes === 1 ? [
      { key: 'gc_fee_rate', label: 'GC fee on construction', group: 'Cost', unit: 'pct', value: 0.175, source: '17.5% midpoint of the owner’s 15–20% single-house range. Apply to direct house construction plus the GC-managed share of sitework.', ref: 'Single-house assumption', chosen: true },
      { key: 'gc_sitework_share', label: 'Sitework under GC contract', group: 'Cost', unit: 'pct', value: 0, source: 'Share of the separate sitework budget included in the GC contract. Enter 100% when the GC manages all sitework.', ref: 'Scope of construction contract', chosen: true },
    ] as Spec[] : [r('gc_fee_per_home', 'GC fee per home', 'Cost', 'usd', hp, 'gc_fee_per_home', 30000)]),
    r('soft_pct', 'Soft costs and design', 'Cost', 'pct', hp, 'soft_pct', 0.1),
    { key: 'cost_growth', label: 'Construction cost growth', group: 'Cost', unit: 'pct', value: 0, source: 'Not escalated, as the engine prices costs', ref: 'none loaded', chosen: true },
    r('site_months', 'Sitework before the first start', 'Cadence', 'months', 'fin_res', 'site_months', 12),
    r('starts_per_month', 'Starts per month', 'Cadence', 'per_month', 'fin_res', 'starts_per_month', 4),
    r('build_months', 'Build time per home', 'Cadence', 'months', 'fin_res', 'build_months', 7),
    { key: 'sales_per_month', label: 'Sales per month', group: 'Cadence', unit: 'per_month', value: starts, source: 'Equal to the starts pace: no sales-pace row in the registry yet', ref: 'cost.assumption · fin_res.starts_per_month', chosen: true },
    r('sale_lag_months', 'Finish to closing', 'Cadence', 'months', 'fin_res', 'sale_lag_months', 1),
    r('selling_cost_pct', 'Commissions and closing costs', 'Cadence', 'pct', 'fin_res', 'selling_cost_pct', 0.06),
    r('loan_ltc', 'Loan-to-cost', 'Loan', 'pct', 'fin_res', 'loan_ltc', 0.7),
    r('sofr', 'SOFR', 'Loan', 'pct', 'fin_res', 'sofr', 0.04),
    r('loan_spread', 'Spread over SOFR', 'Loan', 'pct', 'fin_res', 'loan_spread', 0.035),
    r('loan_fee_pct', 'Origination fee', 'Loan', 'pct', 'fin_res', 'loan_fee_pct', 0.01),
    r('gp_coinvest_pct', 'GP co-invest share of equity', 'Waterfall', 'pct', 'fin_res', 'gp_coinvest_pct', 0.1),
    r('pref_rate', 'Preferred return', 'Waterfall', 'pct', 'fin_res', 'pref_rate', 0.08),
    r('tier2_hurdle_irr', 'Tier 2 IRR hurdle', 'Waterfall', 'pct', 'fin_res', 'tier2_hurdle_irr', 0.15),
    r('tier2_lp_share', 'Tier 2 share to investors', 'Waterfall', 'pct', 'fin_res', 'tier2_lp_share', 0.8),
    r('tier3_lp_share', 'Tier 3 share to investors', 'Waterfall', 'pct', 'fin_res', 'tier3_lp_share', 0.7),
  ];
}

const SALE_SECTIONS = ['Summary', 'Home Mix & Sales', 'Development Budget', 'Financing & Cadence', 'Cash Flow', 'GP / LP Waterfall', 'Sensitivity'] as const;
type SaleSection = (typeof SALE_SECTIONS)[number];
const inputSections: Partial<Record<SaleSection, Spec['group'][]>> = {
  'Home Mix & Sales': ['Program and price'],
  'Development Budget': ['Cost'],
  'Financing & Cadence': ['Cadence', 'Loan'],
  'GP / LP Waterfall': ['Waterfall'],
};

const suffix: Record<Unit, string> = { usd: '', pct: '%', months: 'months', per_month: 'homes / mo', psf: '/ SF', sf: 'SF', homes: 'homes' };
const shown = (u: Unit, v: number) => (u === 'pct' ? inputPercent(v, 3) : u === 'usd' || u === 'psf' ? Math.round(v * 100) / 100 : +v.toFixed(2));

const Field: React.FC<{ spec: Spec; value: number; edited: boolean; onSet: (v: number) => void; onReset: () => void }> = ({ spec, value, edited, onSet, onReset }) => {
  const fmt = (x: number) => ((spec.unit === 'usd' || spec.unit === 'psf') && Math.abs(x) >= 1000 ? x.toLocaleString('en-US', { maximumFractionDigits: 2 }) : String(x));
  const [text, setText] = useState(fmt(shown(spec.unit, value)));
  useEffect(() => { setText(fmt(shown(spec.unit, value))); }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  const commit = () => { if (text === fmt(shown(spec.unit, value))) return; const t = Number(text.replace(/[$,\s]/g, '')); if (Number.isFinite(t)) onSet(spec.unit === 'pct' ? t / 100 : t); else setText(fmt(shown(spec.unit, value))); };
  if (spec.locked) return <span className="font-semibold tabular-nums text-gray-900">{n0(value)} {suffix[spec.unit]}</span>;
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      <span className={`inline-flex items-center rounded-md border px-2 py-1 ${edited ? 'border-amber-400 bg-amber-50' : 'border-gray-300'}`}>
        {(spec.unit === 'usd' || spec.unit === 'psf') && <span className="text-gray-500">$</span>}
        <input value={text} onChange={e => setText(e.target.value)} onBlur={commit} onKeyDown={e => { if (e.key === 'Enter') commit(); }} inputMode="decimal" aria-label={spec.label}
          className="w-24 bg-transparent text-right font-semibold tabular-nums text-blue-700 outline-none" data-testid={`fs-input-${spec.key}`} />
        <span className="ml-1 text-[12px] text-gray-500">{suffix[spec.unit]}</span>
      </span>
      {edited && <button type="button" onClick={onReset} className="text-gray-500 hover:text-gray-800" aria-label={`Reset ${spec.label} to its source`} data-testid={`fs-reset-${spec.key}`}><RotateCcw className="h-3.5 w-3.5" /></button>}
    </span>
  );
};

const Card: React.FC<{ title: string; subtitle?: string; action?: React.ReactNode; children: React.ReactNode; testid?: string }> = ({ title, subtitle, action, children, testid }) => (
  <section className="rounded-xl border border-gray-200 bg-white p-5" data-testid={testid}>
    <div className="mb-3 flex flex-wrap items-start justify-between gap-2"><div><h2 className="text-[18px] font-semibold text-gray-900">{title}</h2>{subtitle && <p className="text-[13px] text-gray-600">{subtitle}</p>}</div>{action}</div>
    {children}
  </section>
);
const Table: React.FC<{ cols: React.ReactNode[]; rows: React.ReactNode[][]; sum?: number[]; testid?: string; maxW?: string; colW?: string[] }> = ({ cols, rows, sum = [], testid, maxW, colW }) => (
  <div className={`overflow-x-auto ${maxW ?? tableWidth(cols.length)}`} data-testid={testid}>
    <table className="w-full text-[13.5px]">
      {colW && <colgroup>{colW.map((w, i) => <col key={i} className={w} />)}</colgroup>}
      <thead><tr className="border-b border-gray-200 text-[12px] text-gray-500">{cols.map((c, i) => <th key={i} scope="col" className={`py-2 pr-3 font-medium ${i ? 'text-right' : 'text-left'}`}>{c}</th>)}</tr></thead>
      <tbody>{rows.map((r, ri) => <tr key={ri} className={`border-b border-gray-100 ${sum.includes(ri) ? 'bg-blue-50/60 font-semibold' : ''}`}>{r.map((c, i) => <td key={i} className={`py-2 pr-3 ${i ? 'text-right tabular-nums' : ''}`}>{c}</td>)}</tr>)}</tbody>
    </table>
  </div>
);

/** Equity in the deal and the loan balance by month: each rises to one peak and comes back down as homes close */
const CapitalChart: React.FC<{ r: ForSaleResult }> = ({ r }) => {
  const W = 900, H = 220, L = 60, B = 28, T = 14;
  const ms = r.months, last = Math.max(1, ms.length - 1);
  const top = Math.max(1, ...ms.map(m => m.balance), ...ms.map(m => m.equityOut));
  const x = (m: number) => L + (m / last) * (W - L - 10), y = (v: number) => T + (1 - v / top) * (H - T - B);
  const path = (f: (i: number) => number) => ms.map((m, i) => `${i ? 'L' : 'M'}${x(m.m).toFixed(1)},${y(f(i)).toFixed(1)}`).join(' ');
  const ticks = [0, 0.25, 0.5, 0.75, 1].map(k => k * top);
  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-56 w-full" role="img" aria-label="Equity and debt outstanding by month">
        {ticks.map(t => <g key={t}><line x1={L} x2={W - 10} y1={y(t)} y2={y(t)} stroke={t === 0 ? '#9ca3af' : '#e5e7eb'} /><text x={L - 6} y={y(t) + 4} textAnchor="end" fontSize="11" fill="#6b7280">{mm(t, 0)}</text></g>)}
        <path d={`${path(i => ms[i]!.equityOut)} L${x(ms[ms.length - 1]!.m)},${y(0)} L${x(0)},${y(0)} Z`} fill="#bfdbfe" opacity="0.7" />
        <path d={path(i => ms[i]!.balance)} fill="none" stroke="#111827" strokeWidth="2" />
        <circle cx={x(r.capital.peakEquityMonth)} cy={y(r.capital.peakEquity)} r="4" fill="#2563eb" />
        <text x={x(r.capital.peakEquityMonth) + 6} y={y(r.capital.peakEquity) - 6} fontSize="11" fill="#1d4ed8">Peak equity {mm(r.capital.peakEquity, 1)} · month {r.capital.peakEquityMonth}</text>
        <circle cx={x(r.capital.peakDebtMonth)} cy={y(r.capital.peakDebt)} r="4" fill="#111827" />
        <text x={x(r.capital.peakDebtMonth) + 6} y={y(r.capital.peakDebt) - 6} fontSize="11" fill="#111827">Peak debt {mm(r.capital.peakDebt, 1)} · month {r.capital.peakDebtMonth}</text>
        {[0, r.timeline.siteReady, r.timeline.firstClosing, r.timeline.lastClosing].map((m, i) => <text key={i} x={x(m)} y={H - 8} textAnchor="middle" fontSize="11" fill="#6b7280">{m}</text>)}
      </svg>
      <div className="flex flex-wrap gap-4 text-[12px] text-gray-600">
        <span className="flex items-center gap-1.5"><i className="inline-block h-2 w-3 rounded-sm bg-blue-200" />Equity in the deal</span>
        <span className="flex items-center gap-1.5"><i className="inline-block h-0.5 w-4 bg-gray-900" />Loan balance</span>
        <span>Months: close · site ready {r.timeline.siteReady} · first closing {r.timeline.firstClosing} · last closing {r.timeline.lastClosing}</span>
      </div>
    </div>
  );
};

/** Homes under construction and finished but unsold, by month, with closings */
const CadenceChart: React.FC<{ r: ForSaleResult }> = ({ r }) => {
  const W = 900, H = 160, L = 40, B = 22, T = 10;
  const ms = r.months, last = Math.max(1, ms.length - 1);
  const top = Math.max(1, ...ms.map(m => m.underConstruction + m.finishedUnsold));
  const bw = Math.max(1, (W - L - 10) / (last + 1) - 1);
  const x = (m: number) => L + (m / (last + 1)) * (W - L - 10), y = (v: number) => T + (1 - v / top) * (H - T - B);
  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-40 w-full" role="img" aria-label="Homes under construction and in inventory by month">
        <line x1={L} x2={W - 10} y1={y(0)} y2={y(0)} stroke="#9ca3af" />
        <text x={L - 6} y={y(top) + 4} textAnchor="end" fontSize="11" fill="#6b7280">{top}</text>
        {ms.map(m => (
          <g key={m.m}>
            <rect x={x(m.m)} y={y(m.underConstruction)} width={bw} height={y(0) - y(m.underConstruction)} fill="#93c5fd" />
            <rect x={x(m.m)} y={y(m.underConstruction + m.finishedUnsold)} width={bw} height={y(m.underConstruction) - y(m.underConstruction + m.finishedUnsold)} fill="#f59e0b" />
            {m.closings > 0 && <rect x={x(m.m)} y={y(0) + 2} width={bw} height={Math.min(14, 3 * m.closings)} fill="#16a34a" />}
          </g>
        ))}
      </svg>
      <div className="flex flex-wrap gap-4 text-[12px] text-gray-600">
        <span className="flex items-center gap-1.5"><i className="inline-block h-2 w-3 rounded-sm bg-blue-300" />Under construction</span>
        <span className="flex items-center gap-1.5"><i className="inline-block h-2 w-3 rounded-sm bg-amber-500" />Finished, not yet closed</span>
        <span className="flex items-center gap-1.5"><i className="inline-block h-2 w-3 rounded-sm bg-green-600" />Closings</span>
      </div>
    </div>
  );
};

function HouseDecision({ values, result, askingPrice }: {
  values: ForSaleValues; result: ForSaleResult; askingPrice?: number | null | undefined;
}) {
  const keep = 1 - values.selling_cost_pct;
  const scenarios: Array<readonly [string, ForSaleResult]> = [
    ['Underwritten purchase', result] as const,
    ...(askingPrice != null && askingPrice !== values.land
      ? [['Seller ask', runForSale({ ...values, land: askingPrice })] as const] : []),
  ];
  const stresses = [
    ['Resale down 5%', { ...values, price_per_home: values.price_per_home * 0.95 }],
    ['Closing delayed 3 months', { ...values, sale_lag_months: values.sale_lag_months + 3 }],
    ['Direct build cost up 10%', { ...values, vertical_psf: values.vertical_psf * 1.10 }],
  ] as const;
  const priced = values.price_per_home > 0;
  return <Card title="House bid & sale" subtitle="Required resale is the gross price at closing. Each stress keeps the underwritten lot price fixed." testid="fs-house-decision">
    <Table cols={['Purchase basis', 'Lot price', 'Profit', 'Break-even resale', 'Resale for target', 'Target $/heated SF']}
      rows={scenarios.map(([label, scenario]) => {
        const breakEven = keep > 0 ? scenario.totals.totalCost / keep : NaN;
        const target = values.target_margin_on_cost >= 0 ? breakEven * (1 + values.target_margin_on_cost) : NaN;
        return [label, usd(scenario.totals.land), priced ? usd(scenario.totals.profit) : 'Enter resale',
          usd(breakEven), usd(target), usd(values.home_sf > 0 ? target / values.home_sf : NaN)];
      })} />
    {priced && <Table cols={['Downside at the same lot price', 'Profit', 'Change in profit', 'Closing month']}
      rows={stresses.map(([label, inputs]) => {
        const stress = runForSale(inputs);
        return [label, usd(stress.totals.profit), usd(stress.totals.profit - result.totals.profit), String(stress.timeline.lastClosing)];
      })} />}
  </Card>;
}

export const ForSaleFinancials: React.FC<{
  /** null while the engine is still pricing the design (audit db04c14: the view shows from the start) */
  fin: FinancialsResult | null;
  ogcFid: number;
  address: string;
  homes: number;
  kind: 'sf' | 'th';
  zoning?: string | null;
  planKey?: string | null;
  planLine?: string | null;
  /** opens the current release when this tab's is gone, keeping the plan; a plain reload without it */
  onNewRelease?: (() => void) | undefined;
  /** for tests: sources already fetched */
  initialSources?: SourcesState;
  /** the workspace's sources and edits, so Overview shows this tab's answer (audit db04c14) */
  sources?: SourcesState | undefined;
  overrides?: ForSaleEdits;
  selected?: (ReturnType<typeof forSaleCase> & { specs: ReturnType<typeof forSaleSpecs>; result: ForSaleResult }) | undefined;
  onOverrides?: React.Dispatch<React.SetStateAction<ForSaleEdits>>;
  /** for tests: sale comps already fetched */
  initialComps?: SaleCompSet;
}> = ({ fin, ogcFid, address, homes, kind, zoning, planKey, planLine, onNewRelease, initialSources, initialComps, ...ctl }) => {
  const [srcInner, setSrc] = useState<SourcesState>(initialSources ?? { status: 'idle' });
  const src = ctl.sources ?? srcInner;
  const [overInner, setOverInner] = useState<ForSaleEdits>({});
  const over = ctl.overrides ?? overInner, setOver = ctl.onOverrides ?? setOverInner;
  const [marketOpened, setMarketOpened] = useState(false);
  const [section, setSection] = useState<SaleSection>('Summary');
  useEffect(() => { setSection('Summary'); setMarketOpened(false); }, [ogcFid, planKey]);
  const [gran, setGran] = useState<'Annual' | 'Monthly'>('Annual');
  const [toast, setToast] = useState<string | null>(null);
  const [exportFailure, setExportFailure] = useState<WorkbookFailure | null>(null);
  useEffect(() => {
    if (initialSources || ctl.sources) return;
    let live = true;
    setSrc({ status: 'loading' });
    fetchProformaSources(ogcFid).then(d => live && setSrc({ status: 'done', data: d })).catch(e => live && setSrc({ status: 'error', error: e instanceof Error ? e.message : String(e) }));
    return () => { live = false; };
  }, [ogcFid, initialSources, ctl.sources ? 1 : 0]); // eslint-disable-line react-hooks/exhaustive-deps
  async function save() {
    if (!supabase || !(await supabase.auth.getSession()).data.session) { setToast('Sign in to save a scenario.'); return; }
    const { error } = await supabase.from('proforma_scenarios').insert({ ogc_fid: ogcFid, plan_key: planKey ?? null, current_case: 'Base case',
      name: `${address} · For-sale`, overrides: { forSale: over }, results: { land: values?.land, supportedLand: limit },
      client_save_id: crypto.randomUUID() });
    setToast(error ? `Could not save: ${error.message}` : 'Saved for this parcel.');
  }
  const specs = useMemo(() => ctl.selected?.specs ?? (src.status === 'done' && fin ? forSaleSpecs(fin, src.data, homes, kind) : null), [src, fin, homes, kind, ctl.selected]);
  const acquisition = useMemo(() => ctl.selected ?? (specs ? forSaleCase(specs, over) : null), [specs, over, ctl.selected]);
  const values = acquisition?.values;
  const limit = acquisition?.limit ?? null;
  const r = useMemo(() => ctl.selected?.result ?? (values ? runForSale(values) : null), [values, ctl.selected]);
  if (src.status === 'error') return <p className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800" role="alert">The database inputs did not load: {src.error}</p>;
  if (!fin || !specs || !values || !r) {
    const steps: Array<[string, 'done' | 'running' | 'waiting']> = [
      ['The engine prices the design (home size, sale price, site work, fees)', fin ? 'done' : 'running'],
      ['Database inputs load (cadence, loan, waterfall, home costs)', src.status === 'done' ? 'done' : fin || src.status === 'loading' ? 'running' : 'waiting'],
      ['The rolling build-and-sell model runs', 'waiting'],
    ];
    return (
      <div className={`space-y-4 ${FIN_PAGE}`} data-testid="for-sale" data-state="pricing">
        <div className="px-1"><h1 className="text-[40px] font-semibold tracking-tight text-gray-900">Financials</h1><p className="text-[15px] text-gray-600">For-sale development · {address}</p></div>
        <section className="rounded-xl border border-gray-200 bg-white p-5" data-testid="fs-loading">
          <p className="mb-3 text-[13px] text-gray-600">The figures appear here, in place, when pricing finishes.</p>
          <ol className="space-y-1.5 text-[14px]">{steps.map(([label, st], k) => (
            <li key={label} className="flex items-center gap-2" data-state={st}>
              <span className={`inline-flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-semibold ${st === 'done' ? 'bg-emerald-100 text-emerald-800' : st === 'running' ? 'bg-blue-100 text-blue-800' : 'bg-gray-100 text-gray-500'}`}>{st === 'done' ? '✓' : k + 1}</span>
              <span className={st === 'waiting' ? 'text-gray-500' : 'text-gray-900'}>{label}</span>{st === 'running' && <span className="text-[12px] text-blue-700">running…</span>}
            </li>))}</ol>
        </section>
      </div>
    );
  }
  const t = r.totals, c = r.capital;
  const single = values.homes === 1;
  const show = (view: SaleSection) => single || section === view;
  const blocked = salePublicationBlock(values, r);
  const inputIssue = saleProgramIssue(values);
  const field = saleFundingIssue(values)?.key;
  const invalidVertical = !inputIssue && !values.phases?.length && values.home_sf > 0 && !(values.vertical_psf > 0);
  const fixSection = field && field in SHARE_LIMITS ? 'GP / LP Waterfall'
    : field === 'sitework' || invalidVertical ? 'Development Budget'
    : field === 'land' ? 'Summary' : field ? 'Financing & Cadence' : 'Home Mix & Sales';
  const design = saleDesignRows(fin.house_pricing);
  // by product and size (LIVE-3): present only when the engine priced each house plan from sales of its own product
  const byPlan = salePricesByPlan(fin);
  const search = salePriceSearch(fin);
  // the sizes the comps are asked to price: the homes on the drawing, unless the home size has been edited
  const compMix = over.home_sf === undefined && design.length > 0 && design.every(g => g.heatedSf != null)
    ? design.map(g => ({ heatedSf: g.heatedSf!, homes: g.homes })) : undefined;
  const applied = values.phases?.length ? undefined : activeSaleEvidence(over.appliedSaleEvidence, values.price_per_home, values.home_sf);
  const resaleSpec = specs.find(s => s.key === 'price_per_home');
  const edited = Object.keys(over).length;
  const ys = forSaleByYear(r);
  const rowsCf = gran === 'Annual'
    ? ys.map(y => ({ label: y.year ? `Year ${y.year}` : 'At close', starts: y.starts, closings: y.closings, site: y.landAndSite, vertical: y.vertical, sales: y.netSales, draw: y.draw, repay: y.repay, interest: y.interest, reserve: y.reserveChange, inn: y.contribution, out: y.distribution, cf: y.cf }))
    : r.months.map(m => ({ label: m.m ? `Month ${m.m}` : 'At close', starts: m.starts, closings: m.closings, site: m.landAndSite, vertical: m.vertical, sales: m.netSales, draw: m.draw, repay: m.repay, interest: m.interest + m.loanFee + m.facilityExtensionFee, reserve: m.reserveChange, inn: m.contribution, out: m.distribution, cf: m.cf }));
  const amount = values.homes === 1 ? usd : mm;
  const fmt = gran === 'Annual' ? (x: number) => mm(x) : usd;
  const tot = (k: keyof (typeof rowsCf)[number]) => rowsCf.reduce((s, x) => s + (x[k] as number), 0);
  return (
    <div className={`space-y-4 ${FIN_PAGE}`} data-testid="for-sale">
      <div className="flex flex-wrap items-end justify-between gap-3 px-1">
        <div>
          <h1 className="text-[40px] font-semibold tracking-tight text-gray-900">Financials</h1>
          <p className="text-[15px] text-gray-600">For-sale development · {address}{planLine ? ` · ${planLine}` : ''}</p>
        </div>
        <button type="button" disabled={!!inputIssue} className="ml-auto rounded border px-3 py-2 disabled:opacity-50" onClick={() => void save().catch(() => setToast('Could not save scenario.'))}>Save scenario</button>
        <button type="button" data-testid="fs-export" className="flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 py-2 text-[15px] font-semibold hover:bg-gray-50"
          disabled={!!blocked} title={blocked ?? 'Export the selected rolling proforma'}
          onClick={() => {
            setExportFailure(null);
            setToast('Building the workbook…');
            void (async () => {
              try {
                await exportForSaleWorkbook({ specs, edits: over, values, result: r, address, zoning: zoning ?? null, housePricing: fin.house_pricing, planLine: planLine ?? null });
                setToast('Workbook downloaded: the rolling cadence as live formulas, every input sourced on 07 Assumptions, and a tie-out to these figures.');
              } catch (e) { setToast(null); setExportFailure(await workbookFailure(e)); }
              window.setTimeout(() => setToast(null), 5000);
            })();
          }}><Download className="h-4 w-4" />Export Excel</button>
      </div>
      {toast && <p className="rounded-lg bg-gray-900 px-3 py-2 text-sm text-white" role="status" data-testid="fs-toast">{toast}</p>}
      {exportFailure && <WorkbookFailureNotice failure={exportFailure} onRefresh={onNewRelease} testId="fs-export-failed" />}
      {!single && <nav aria-label="For-sale financial views" className="flex gap-1 overflow-x-auto border-b border-gray-200">
        {SALE_SECTIONS.map(view => <button key={view} type="button" aria-pressed={view === section}
          onClick={() => { setSection(view); if (view === 'Home Mix & Sales') setMarketOpened(true); }}
          className={`whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-semibold ${view === section ? 'border-blue-600 text-blue-700' : 'border-transparent text-gray-600 hover:text-gray-900'}`}>
          {view}
        </button>)}
      </nav>}
      {blocked && <p role="status" data-testid="fs-basis-blocked" className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-900">
        {blocked}. Investor projections and Excel are unavailable until {inputIssue ? 'this input is corrected' : 'pricing is complete'}.
        {!single && section !== fixSection && <button type="button" onClick={() => {
          setSection(fixSection);
          if (fixSection === 'Home Mix & Sales') setMarketOpened(true);
        }} className="ml-2 font-semibold underline">{fixSection === 'Summary' ? 'Open land assumptions'
          : fixSection === 'GP / LP Waterfall' ? 'Open waterfall assumptions'
          : fixSection === 'Development Budget' ? invalidVertical ? 'Open construction assumptions' : 'Open sitework assumptions'
          : fixSection === 'Financing & Cadence' ? 'Open financing assumptions' : 'Open sale assumptions'}</button>}
      </p>}
      {!single && show('Summary') && <div className="rounded-xl border border-gray-200 bg-white px-4 py-2.5 text-sm text-gray-700" data-testid="fs-basis">
        <span className="mr-2 rounded-md bg-blue-50 px-2 py-0.5 font-semibold text-blue-700">Rolling build and sell</span>
        {n0(values.homes)} {kind === 'th' ? 'townhomes' : 'homes'} · {n0(modeledSaleBasis(values).sf)} modeled heated SF per home · {edited ? `${edited} edited input${edited === 1 ? '' : 's'}` : 'Sourced inputs'}
      </div>}
      {show('Summary') && <LandAcquisition missing={blocked ?? undefined} shortfall={limit === null && !blocked ?
        `At $0 land cost, this design earns ${pc(runForSale({ ...values, land: 0 }).totals.marginOnCost, 2)} against your ${pc(values.target_margin_on_cost)} target.` : undefined} limit={limit} target={`${pc(values.target_margin_on_cost)} profit on cost`} price={values.land} ask={over.askingPrice}
        homes={values.homes} editablePurchase={!single} locked={over.land !== undefined} onAsk={askingPrice => setOver(o => ({ ...o, askingPrice }))}
        onLock={land => setOver(o => ({ ...o, land }))} onReset={() => setOver(o => { const next = { ...o }; delete next.land; return next; })} />}
      {values.homes === 1 && <>
        {!blocked && <HouseDecision values={values} result={r} askingPrice={over.askingPrice} />}
        <p className="px-1 text-sm text-gray-700">Resale assumption {usd(values.price_per_home)} · {over.price_per_home !== undefined
          ? 'Manual override' : specs.find(spec => spec.key === 'price_per_home')?.source}</p>
        <HouseSaleEvidence key={`${ogcFid}-${planKey ?? ''}`} sales={over.closedSales ?? []}
          requiredPsf={!inputIssue && values.home_sf > 0 && values.selling_cost_pct < 1 && values.target_margin_on_cost >= 0
            ? t.totalCost * (1 + values.target_margin_on_cost) / ((1 - values.selling_cost_pct) * values.home_sf) : null}
          onChange={closedSales => setOver(o => ({ ...o, closedSales }))} />
      </>}
      {show('Home Mix & Sales') && design.length > 0 && (
        <Card title="House mix from the drawing" testid="fs-house-mix"
          subtitle={`The model uses ${n0(values.home_sf)} blended heated SF per home. Assigned design area and allowances appear separately below.`}>
          <Table cols={['Design on the plan', 'Beds', 'Homes', 'Heated SF each', 'Total heated SF', 'Basis']}
            rows={design.map(g => [g.label, g.beds == null ? '—' : n0(g.beds), n0(g.homes),
              g.heatedSf == null ? '—' : n0(g.heatedSf), g.heatedSf == null ? '—' : n0(g.heatedSf * g.homes), g.source])} />
        </Card>
      )}
      {show('Home Mix & Sales') && byPlan && (() => {
        const sold = salePlanTotals(byPlan);
        return (
          <Card title="Sale price by house plan" testid="fs-price-by-plan"
            subtitle={`${search?.n != null && search.search ? `${n0(search.n)} recorded sales: ${search.search}` : `Recorded sales of new ${(search?.product ?? (kind === 'th' ? 'th' : 'sfd')) === 'th' ? 'attached' : 'detached'} homes`}. Each house plan is priced from the sales nearest its own size.${over.price_per_home !== undefined || values.phases?.length ? ' These are the engine\'s prices; this case uses the edited price.' : ''}`}>
            <Table cols={['House plan', 'Homes', 'Heated sq ft', 'Price a home', 'Per sq ft', 'Sales used', 'Basis']} sum={[byPlan.length]} rows={[
              ...byPlan.map(p => [p.design, n0(p.homes), n0(p.heatedSf), usd(p.price), usd(p.pricePsf ?? p.price / p.heatedSf),
                p.salesUsed == null ? '—' : n0(p.salesUsed), salePlanBasis(p, search)]),
              ['All homes on the plan', n0(sold.homes), n0(sold.heatedSf / sold.homes), usd(sold.gross / sold.homes), usd(sold.gross / sold.heatedSf), '—', `Gross sales ${usd(sold.gross)}`],
            ]} />
          </Card>
        );
      })()}
      {show('Summary') && !blocked && <div className="grid grid-cols-2 divide-gray-200 rounded-xl border border-gray-200 bg-white sm:grid-cols-5 sm:divide-x" data-testid="fs-kpis">
        {([
          ['Net sales', amount(t.netSales), `${usd(t.pricePerHome)} a home before selling costs`],
          ['Profit', amount(t.profit), `${pc(t.marginOnCost)} on cost · ${pc(t.marginOnRevenue)} of revenue`],
          ['Peak equity', amount(c.peakEquity), `month ${c.peakEquityMonth}`],
          ['Peak debt', amount(c.peakDebt), `month ${c.peakDebtMonth}`],
          ['Levered IRR', pc(r.returns.irr), `${mult(r.returns.multiple)} equity multiple · ${r.timeline.duration} months`],
        ] as const).map(([k, v, s]) => <div key={k} className="p-4"><div className="text-[13px] text-gray-600">{k}</div><div className="text-[28px] font-semibold tabular-nums text-gray-900">{v}</div><div className="text-[12px] text-gray-500">{s}</div></div>)}
      </div>}
      {!single && show('Summary') && !blocked && <div className="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Card title="Sales and cost bridge" testid="fs-sales-bridge"
        subtitle="Sale proceeds less development cost determine project profit. Selling costs are deducted once.">
        <Table cols={['Selected case', 'Project', 'Per home']} maxW="" sum={[4]} rows={[
          ['Gross sales', t.revenue], ['Selling costs', -t.sellingCosts], ['Net sales', t.netSales],
          ['Development cost before selling costs', -t.totalCost], ['Project profit', t.profit],
        ].map(([label, n]) => [label, usd(n as number), usd((n as number) / values.homes)])} />
        </Card>
        <Card title="Delivery and LP returns" subtitle="LP returns are after the modeled promote.">
          <Table cols={['Milestone / return', 'Selected case']} maxW="" rows={[
            ['First closing', `Month ${r.timeline.firstClosing}`],
            ['Final closing', `Month ${r.timeline.lastClosing}`],
            ['Closing pace', r.phaseSchedule ? 'Varies by phase' : `${n0(values.sales_per_month, 2)} homes / month`],
            ['LP IRR', pc(r.waterfall.lp.irr)],
            ['LP equity multiple', mult(r.waterfall.lp.multiple)],
          ]} />
        </Card>
      </div>}
      {(!single || !!values.phases?.length) && show('Home Mix & Sales') && <SalePhaseEditor values={values} designs={design}
        onChange={phases => setOver(o => {
          const next = { ...o };
          if (phases?.length) next.phases = phases;
          else delete next.phases;
          return next;
        })} />}
      {(!single || values.facility) && show('Financing & Cadence') && <SaleFacilityEditor values={values} facility={values.facility}
        onChange={facility => setOver(o => {
          const next = { ...o };
          if (facility) next.facility = facility;
          else delete next.facility;
          return next;
        })} />}
      {r.facility && r.timeline.lastClosing > r.facility.dueMonth && <p role="status" className="rounded border border-amber-200 bg-amber-50 p-3 text-sm">
        Loan draws stop after month {r.facility.dueMonth}. Sales and cash on hand cover later costs. Equity funds any shortfall.
        {r.facility.debtBeyondTerm && ' The balance at maturity requires new terms. The model charges interest on that balance until payoff.'}
      </p>}
      {(show('Home Mix & Sales') || marketOpened) && <div hidden={!show('Home Mix & Sales')}><Card title="Sale comps" testid="fs-sale-comps"
        subtitle={values.phases?.length ? 'Closed sales are reference evidence only. Phase-specific prices drive this case.'
          : applied ? `${applied.sales.length} selected closed sales set the active base price. Median ${usd(applied.medianPsf)} / SF.`
          : over.price_per_home != null
          ? 'The current resale is an edited assumption. The recorded sales below are evidence, not the active price.'
          : resaleSpec?.source ?? 'No closed-sale pricing evidence attached.'}>
        <SaleComps ogcFid={ogcFid} homeSf={values.home_sf} pricePerHome={values.price_per_home} {...(initialComps ? { initial: initialComps } : {})}
          product={kind === 'th' ? 'th' : 'sfd'} mix={compMix}
          sizeRule={search?.bandPct != null && search.sizeElasticity != null ? { bandPct: search.bandPct, elasticity: search.sizeElasticity } : undefined}
          onUsePrice={(price, appliedSaleEvidence) => setOver(o => ({ ...o, price_per_home: price, appliedSaleEvidence }))} />
      </Card></div>}
      {show('Financing & Cadence') && !blocked && <Card title="Capital over time"
        subtitle="The revolving debt balance can rise and fall as homes start and close. Cumulative payments are not funding peaks." testid="fs-capital">
        <CapitalChart r={r} />
        <Table cols={['Funding measure', 'Amount', 'Timing']} rows={[
          ['Peak revolving debt', usd(c.peakDebt), `Month ${c.peakDebtMonth}`],
          ['Peak equity outstanding', usd(c.peakEquity), `Month ${c.peakEquityMonth}`],
          ['Peak concurrent debt + equity', usd(c.peakExposure), 'Same month'],
          ['Equity contributed', usd(c.equityIn), 'Cumulative'],
          ['Equity distributed', usd(c.equityOut), 'Cumulative'],
        ]} />
      </Card>}
      {show('Financing & Cadence') && !blocked && (single ? <Card title="House timeline" testid="fs-timeline">
        <Table cols={['Lot purchase', 'Site ready', 'Start build', 'Finish build', 'Close sale']} rows={[[
          0, r.timeline.siteReady, r.timeline.firstStart, r.timeline.firstStart + Math.max(1, Math.round(values.build_months)) - 1,
          r.timeline.lastClosing,
        ].map(month => `Month ${month}`)]} />
      </Card> : <Card title="Build and sell cadence" subtitle={`Site work for ${r.timeline.siteReady} months, starts from month ${r.timeline.firstStart} to ${r.timeline.lastStart}, closings from month ${r.timeline.firstClosing} to ${r.timeline.lastClosing}. A sales pace below the starts pace leaves finished homes waiting.`} testid="fs-cadence">
        <CadenceChart r={r} />
      </Card>)}
      {(single || inputSections[section]) && <Card title={single ? 'Inputs' : 'Assumptions for this view'} subtitle="Edit any input; reset returns it to its source." testid="fs-inputs">
        <Table cols={['Input', 'Value', 'Source']} maxW="" colW={['w-[15rem]', 'w-[13rem]', '']} rows={specs.filter(s => single
          ? s.key !== 'starts_per_month' && s.key !== 'sales_per_month'
          : s.key !== 'land' && !!inputSections[section]?.includes(s.group)).map(s => [
          <span key="l" className="text-gray-900">{s.label}<span className="block text-[11px] text-gray-400">{s.group}</span>
            {s.key === 'tier2_lp_share' && <span className="block text-xs text-gray-600">The waterfall applies a 1% minimum to positive shares.</span>}
          </span>,
          <Field key="f" spec={s} value={values[s.key]} edited={over[s.key] !== undefined || (s.key === 'gc_fee_rate' && over.gc_fee_per_home !== undefined)} onSet={v => setOver(o => {
            const next = { ...o, [s.key]: s.key === 'gc_sitework_share' ? Math.min(1, Math.max(0, v)) : s.key === 'gc_fee_rate' ? Math.max(0, v) : v };
            if (s.key === 'gc_fee_rate') delete next.gc_fee_per_home;
            if (s.key === 'price_per_home' || s.key === 'home_sf') delete next.appliedSaleEvidence;
            return next;
          })} onReset={() => setOver(o => { const n = { ...o }; delete n[s.key]; if (s.key === 'price_per_home' || s.key === 'home_sf') delete n.appliedSaleEvidence; if (s.key === 'gc_fee_rate') delete n.gc_fee_per_home; return n; })} />,
          <span key="s" className="block text-left text-[12.5px] text-gray-700">{over[s.key] !== undefined && <span className="mr-1.5 rounded bg-blue-50 px-1 text-xs font-semibold text-blue-700">Edited</span>}{s.chosen && <span className="mr-1.5 rounded bg-amber-50 px-1.5 py-0.5 text-[11px] font-semibold text-amber-800">Chosen</span>}{s.source}{s.warning && <span role="status" data-testid={`fs-warning-${s.key}`} className="mt-1 block rounded bg-amber-50 px-1.5 py-0.5 text-amber-900">{s.warning}</span>}<span className="block text-[11px] text-gray-400">{s.ref}</span></span>,
        ])} />
      </Card>}
      {show('Development Budget') && !blocked && <Card title="Budget"
        subtitle="Before selling costs. Interest and the origination fee come from the monthly financing schedule." testid="fs-budget">
        <Table cols={['Use', 'Amount', '$ / home']} sum={[saleBudget(values, r).length]} rows={[
          ...saleBudget(values, r), ['Total development cost', t.totalCost] as [string, number],
        ].map(([l, v]) => [l, usd(v), usd(v / values.homes)])} />
      </Card>}
      {show('Cash Flow') && !blocked && <Card title="Cash flow" subtitle={`${gran === 'Annual' ? 'Values in $M. ' : ''}Sales repay the loan home by home; what is left pays the next starts, and equity comes back once later months no longer need it.`}
        action={<div className="flex gap-1" role="group" aria-label="Cash flow periods">{(['Annual', 'Monthly'] as const).map(g => <button key={g} type="button" aria-pressed={gran === g} onClick={() => setGran(g)} className={`rounded-md border px-2.5 py-1 text-[12.5px] font-semibold ${gran === g ? 'border-blue-300 bg-blue-50 text-blue-700' : 'border-gray-200 text-gray-700'}`}>{g}</button>)}</div>} testid="fs-cashflow">
        <div className={gran === 'Monthly' ? 'max-h-[32rem] overflow-y-auto' : ''}>
          <Table cols={['Period', 'Starts', 'Closings', 'Land & site', 'Homes', 'Net sales', 'Loan draws', 'Loan repaid', 'Interest & fees', ...(r.facility ? ['Reserve movement'] : []), 'Equity in', 'Equity out', 'Equity CF']} sum={[rowsCf.length]}
            rows={[...rowsCf.map(x => [x.label, n0(x.starts), n0(x.closings), fmt(-x.site), fmt(-x.vertical), fmt(x.sales), fmt(x.draw), fmt(-x.repay), fmt(-x.interest), ...(r.facility ? [fmt(-x.reserve)] : []), fmt(x.inn), fmt(x.out), fmt(x.cf)]),
              ['Total', n0(tot('starts')), n0(tot('closings')), fmt(-tot('site')), fmt(-tot('vertical')), fmt(tot('sales')), fmt(tot('draw')), fmt(-tot('repay')), fmt(-tot('interest')), ...(r.facility ? [fmt(-tot('reserve'))] : []), fmt(tot('inn')), fmt(tot('out')), fmt(tot('cf'))]]} />
        </div>
      </Card>}
      {show('GP / LP Waterfall') && !blocked && <Card title="GP / LP waterfall" subtitle="The same monthly waterfall as the rental model: pref and capital, then the IRR hurdle, then the residual split." testid="fs-waterfall">
        <Table cols={['Position', 'Equity contributed', 'Distributions', 'Net profit', 'IRR', 'Equity multiple']} sum={[1]} rows={[
          ['Project equity · before promote', usd(c.equityIn), usd(c.equityOut), usd(r.returns.profit), pc(r.returns.irr), mult(r.returns.multiple)],
          ...([['LP · net to investor', r.waterfall.lp], ['GP co-invest · excluding promote', r.waterfall.gpCo], ['GP equity · including promote', r.waterfall.gp]] as const).map(([l, p]) => [l, usd(p.invested), usd(p.distributed), usd(p.profit), pc(p.irr), mult(p.multiple)]),
        ]} />
        <p className="mt-2 text-[12px] text-gray-600">GP promote {usd(r.waterfall.promote)}.</p>
      </Card>}
      {!single && show('Sensitivity') && !blocked && <Card title="Downside sensitivity" testid="fs-sensitivity"
        subtitle={`Each case changes one input and holds the underwritten land price at ${usd(values.land)}.`}>
        <Table cols={['Case', 'Profit', 'Profit on cost', 'Peak debt', 'Peak equity', 'Final closing']} sum={[0]}
          rows={saleStressCases(values, r).map(([label, x]) => [label, usd(x.totals.profit), pc(x.totals.marginOnCost),
            usd(x.capital.peakDebt), usd(x.capital.peakEquity), `Month ${x.timeline.lastClosing}`])} />
      </Card>}
    </div>
  );
};

export default ForSaleFinancials;
