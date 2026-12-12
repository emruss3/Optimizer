/**
 * Development budget, line by line (owner, 12-02: "The Development budget doesn't have enough detail. You should be
 * able to dig further into soft costs, hard costs, etc."). The hard cost is split into the trades of a built Nashville
 * podium project's schedule of values and the soft cost into its owner-budget categories (public.fn_mf_budget_template),
 * each scaled to this plan's totals. Editing a line changes the case's hard cost per GSF or soft-cost share, so every
 * other tab, the cash flow and the export follow; lines not edited share what is left in their template proportions.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { ChevronRight, RotateCcw } from 'lucide-react';
import { supabase } from '../../../lib/supabase';
import { shareCall } from '../../../lib/shareCall';
import type { BudgetLineChange } from './budgetEdits';
import { verticalLines } from './costLedger';

export interface TemplateLine { group?: string; line: string; amount: number; share: number; chosen?: boolean; source?: string }
export interface BudgetTemplate {
  source: { project: string; units: number; gsf: number; contractor?: string | null; document: string };
  hard_total: number; soft_total: number; hard: TemplateLine[]; soft: TemplateLine[];
}

export function fetchBudgetTemplate(): Promise<BudgetTemplate> {
  if (!supabase) return Promise.reject(new Error('No database connection'));
  return shareCall('fn_mf_budget_template', async () => {
    const { data, error } = await supabase!.rpc('fn_mf_budget_template');
    if (error) throw new Error(error.message);
    if (!data?.hard?.length) throw new Error('No budget template returned');
    return data as BudgetTemplate;
  });
}

export const lineId = (kind: 'hard' | 'soft', l: TemplateLine) => `${kind}:${l.group ? `${l.group}:` : ''}${l.line}`;

/**
 * Split a total over template lines: an edited line keeps its amount, the others share what is left in proportion to
 * their template shares (never below zero).
 */
export function allocate(total: number, lines: TemplateLine[], ids: string[], edits: Record<string, number>): number[] {
  const fixed = ids.reduce((s, id) => s + (edits[id] ?? 0), 0);
  const freeShare = lines.reduce((s, l, i) => s + (edits[ids[i]!] == null ? l.share : 0), 0);
  if (fixed === 0 && freeShare === 0 && total > 0) {
    const sum = lines.reduce((s, line) => s + line.share, 0);
    return lines.map(line => sum > 0 ? total * line.share / sum : 0);
  }
  // Older saved splits may exceed the current budget or have no free lines after a rate change.
  if (fixed > 0 && (fixed > total || freeShare === 0) && Math.abs(fixed - total) > 1e-6) {
    return ids.map(id => (edits[id] ?? 0) * Math.max(0, total) / fixed);
  }
  const rest = Math.max(0, total - fixed);
  return lines.map((l, i) => edits[ids[i]!] ?? (freeShare > 0 ? (rest * l.share) / freeShare : 0));
}

export type EditLine = (change: BudgetLineChange) => void;

const usd0 = (x: number) => (Number.isFinite(x) ? `${x < 0 ? '(' : ''}$${Math.round(Math.abs(x)).toLocaleString('en-US')}${x < 0 ? ')' : ''}` : '—');
const pct = (x: number) => `${(x * 100).toFixed(1)}%`;

const Amount: React.FC<{ value: number; disabled: boolean; edited: boolean; label: string; testid: string; onSet: (v: number) => void; onReset: () => void }> = ({ value, disabled, edited, label, testid, onSet, onReset }) => {
  const fmt = (x: number) => Math.round(x).toLocaleString('en-US');
  const [text, setText] = useState(fmt(value));
  useEffect(() => { setText(fmt(value)); }, [value]);
  const commit = () => {
    const t = Number(text.replace(/[$,\s]/g, ''));
    if (disabled || !Number.isFinite(t) || t < 0 || Math.round(t) === Math.round(value)) return setText(fmt(value));
    // The input shows whole dollars. Preserve the undisplayed cents so adding $1,000 adds exactly $1,000.
    onSet(t > 0 && Number.isInteger(t) ? value + (t - Math.round(value)) : t);
  };
  return (
    <span className="inline-flex items-center justify-end gap-1 whitespace-nowrap">
      <span className="text-gray-400">$</span>
      <input value={text} disabled={disabled} onChange={e => setText(e.target.value)} onBlur={commit} onKeyDown={e => { if (e.key === 'Enter') commit(); }} inputMode="numeric" aria-label={label} data-testid={testid}
        className={`w-28 rounded-md border px-1.5 py-0.5 text-right font-semibold tabular-nums text-blue-700 outline-none ${edited ? 'border-amber-400 bg-amber-50' : 'border-gray-300'}`} />
      {edited ? <button type="button" onClick={onReset} className="text-gray-500 hover:text-gray-800" aria-label={`Reset ${label}`} data-testid={`${testid}-reset`}><RotateCcw className="h-3.5 w-3.5" /></button> : <span className="w-3.5" />}
    </span>
  );
};

interface Group { key: string; title: string; kind: 'hard' | 'soft'; rows: Array<{ id: string; line: TemplateLine; amount: number; share: number }> }

export const BudgetDetail: React.FC<{
  hardTotal: number; softTotal: number; contingency: number; devFee: number; gsf: number; units: number;
  edits: Record<string, number>;
  /** the hard total is the buildings only: this plan's site work is on its own line (Separate site construction) */
  sitePriced?: boolean;
  sitework?: number;
  /** Show source lines and fixed inputs without allocating an invalid residential program. */
  inputsOnly?: boolean;
  onEdit: EditLine;
  /** for tests */
  initial?: BudgetTemplate;
}> = ({ hardTotal, softTotal, contingency, devFee, gsf, units, edits, sitework = 0, sitePriced = false, inputsOnly = false, onEdit, initial }) => {
  const [tpl, setTpl] = useState<BudgetTemplate | null>(initial ?? null);
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  useEffect(() => {
    if (initial) return;
    let live = true;
    fetchBudgetTemplate().then(t => live && setTpl(t)).catch(e => live && setErr(e instanceof Error ? e.message : String(e)));
    return () => { live = false; };
  }, [initial]);

  const groups = useMemo<Group[]>(() => {
    if (!tpl) return [];
    // with site work priced from the plan, the template's site work lines take no share of the building cost
    const hard = verticalLines(tpl.hard, sitePriced);
    const hIds = hard.map(l => lineId('hard', l)), sIds = tpl.soft.map(l => lineId('soft', l));
    const hAmt = allocate(hardTotal, hard, hIds, edits), sAmt = allocate(softTotal, tpl.soft, sIds, edits);
    // Normalize over every included trade, even if the user opens just one hard-cost group.
    const hShares = allocate(1, hard, hIds, {}), sShares = allocate(1, tpl.soft, sIds, {});
    const hardRows = hard.map((line, i) => ({ id: hIds[i]!, line, amount: hAmt[i]!, share: hShares[i]! }));
    const by = (g: string) => hardRows.filter(r => r.line.group === g);
    const site = by('Site work');
    return [
      ...(site.length ? [{ key: 'site', title: 'Site work', kind: 'hard' as const, rows: site }] : []),
      { key: 'building', title: 'Building trades', kind: 'hard', rows: by('Building') },
      { key: 'gc', title: 'GC fee and markups', kind: 'hard', rows: by('GC fee and markups') },
      { key: 'soft', title: 'Soft costs', kind: 'soft', rows: tpl.soft.map((line, i) => ({ id: sIds[i]!, line, amount: sAmt[i]!, share: sShares[i]! })) },
    ];
  }, [tpl, hardTotal, softTotal, edits, sitePriced]);

  if (err) return <p className="text-[13px] text-gray-600" role="status" data-testid="fin5-budget-detail-error">Line-item detail unavailable: {err}. The totals above are unchanged.</p>;
  if (!tpl) return <p className="text-[13px] text-gray-500" data-testid="fin5-budget-detail-loading">Loading the line-item budget…</p>;
  const perSf = (x: number) => (gsf > 0 ? `$${(x / gsf).toFixed(2)}` : '—');
  const perUnit = (x: number) => usd0(x / Math.max(1, units));
  const construction = hardTotal + sitework;
  const ofConstruction = (x: number) => construction > 0 ? `${pct(x / construction)} of construction` : '—';
  const total = hardTotal + contingency + softTotal + devFee;
  const head = 'px-2 py-1.5 text-right font-medium';
  return (
    <div data-testid="fin5-budget-detail">
      {gsf <= 0 && <p className="text-sm text-gray-600">Hard-cost line edits apply when gross building area is above zero.</p>}
      {construction <= 0 && <p className="text-sm text-gray-600">Soft-cost line edits apply when construction cost is above zero.</p>}
      <table className="w-full text-[13.5px] tabular-nums">
        <thead className="text-[12px] text-gray-500"><tr className="border-b border-gray-200">
          <th className="px-2 py-1.5 text-left font-medium">Line</th><th className={head}>Amount</th>{!inputsOnly && <><th className={head}>$ / GSF</th><th className={head}>$ / unit</th><th className={head}>Share</th></>}<th className="px-2 py-1.5 text-left font-medium">Source</th>
        </tr></thead>
        {groups.map(g => {
          const sub = g.rows.reduce((s, r) => s + r.amount, 0);
          const base = g.kind === 'hard' ? hardTotal : softTotal;
          const editedAmounts = Object.fromEntries(groups.filter(group => group.kind === g.kind)
            .flatMap(group => group.rows.filter(r => edits[r.id] != null).map(r => [r.id, r.amount])));
          const isOpen = !!open[g.key];
          const nEdited = g.rows.filter(r => edits[r.id] != null).length;
          return (
            <tbody key={g.key} data-testid={`fin5-bd-${g.key}`}>
              <tr className="cursor-pointer border-b border-gray-200 bg-gray-50 font-semibold text-gray-900 hover:bg-gray-100" onClick={() => setOpen(o => ({ ...o, [g.key]: !o[g.key] }))}>
                <td className="px-2 py-1.5 text-left">
                  <button type="button" aria-expanded={isOpen} data-testid={`fin5-bd-${g.key}-toggle`} className="inline-flex items-center gap-1">
                    <ChevronRight className={`h-4 w-4 transition-transform ${isOpen ? 'rotate-90' : ''}`} />{g.title}
                    <span className="ml-1 text-[12px] font-normal text-gray-500">{g.rows.length} lines{nEdited ? ` · ${nEdited} edited` : ''}</span>
                  </button>
                </td>
                {inputsOnly ? <td /> : <><td className="px-2 py-1.5 text-right">{usd0(sub)}</td><td className="px-2 py-1.5 text-right">{perSf(sub)}</td><td className="px-2 py-1.5 text-right">{perUnit(sub)}</td>
                <td className="px-2 py-1.5 text-right">{g.kind === 'soft' ? ofConstruction(sub) : `${pct(sub / Math.max(1, hardTotal))} of hard`}</td></>}
                <td className="px-2 py-1.5 text-left text-[12px] font-normal text-gray-500">{g.kind === 'hard' ? tpl.source.project : 'Owner budget categories'}</td>
              </tr>
              {isOpen && g.rows.map(r => (
                <tr key={r.id} className="border-b border-gray-100 text-gray-800">
                  <td className="py-1 pl-8 pr-2 text-left">{r.line.line}</td>
                  <td className="px-2 py-1 text-right">
                    {inputsOnly && edits[r.id] == null && base !== 0 ? '—' :
                    <Amount value={inputsOnly ? edits[r.id] ?? 0 : r.amount} disabled={inputsOnly || (g.kind === 'hard' ? gsf <= 0 : construction <= 0)} edited={edits[r.id] != null} label={r.line.line} testid={`fin5-bd-line-${r.id.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}`}
                      onSet={v => onEdit({ id: r.id, amount: v, share: r.share, previous: r.amount, total: base, editedAmounts })}
                      onReset={() => onEdit({ id: r.id, amount: null, share: r.share, previous: r.amount, total: base, editedAmounts })} />}
                  </td>
                  {!inputsOnly && <><td className="px-2 py-1 text-right">{perSf(r.amount)}</td><td className="px-2 py-1 text-right">{perUnit(r.amount)}</td>
                  <td className="px-2 py-1 text-right">{pct(r.amount / Math.max(1, base))}</td></>}
                  <td className="px-2 py-1 text-left text-[12px] text-gray-600">
                    {edits[r.id] != null ? 'Edited here' : r.line.chosen ? <><span className="mr-1 rounded bg-amber-50 px-1.5 py-0.5 text-[11px] font-semibold text-amber-800">Chosen</span>{r.line.source}</>
                      : r.line.source ?? `${tpl.source.project} schedule of values: ${usd0(r.line.amount)} (${pct(r.line.share)})`}
                  </td>
                </tr>
              ))}
            </tbody>
          );
        })}
        {!inputsOnly && <tbody>
          <tr className="border-b border-gray-100 text-gray-800"><td className="px-2 py-1.5 text-left">Hard cost contingency</td><td className="px-2 py-1.5 text-right">{usd0(contingency)}</td><td className="px-2 py-1.5 text-right">{perSf(contingency)}</td><td className="px-2 py-1.5 text-right">{perUnit(contingency)}</td><td className="px-2 py-1.5 text-right">{ofConstruction(contingency)}</td><td className="px-2 py-1.5 text-left text-[12px] text-gray-600">The contingency input below</td></tr>
          <tr className="border-b border-gray-100 text-gray-800"><td className="px-2 py-1.5 text-left">Developer fee</td><td className="px-2 py-1.5 text-right">{usd0(devFee)}</td><td className="px-2 py-1.5 text-right">{perSf(devFee)}</td><td className="px-2 py-1.5 text-right">{perUnit(devFee)}</td><td className="px-2 py-1.5 text-right">{ofConstruction(devFee)}</td><td className="px-2 py-1.5 text-left text-[12px] text-gray-600">The developer fee input below</td></tr>
          <tr className="font-semibold text-gray-900" data-testid="fin5-bd-total"><td className="px-2 py-1.5 text-left">Construction, soft costs and fee{sitework > 0 ? ' excluding separate sitework' : ''}</td><td className="px-2 py-1.5 text-right">{usd0(total)}</td><td className="px-2 py-1.5 text-right">{perSf(total)}</td><td className="px-2 py-1.5 text-right">{perUnit(total)}</td><td /><td className="px-2 py-1.5 text-left text-[12px] font-normal text-gray-500">Land, closing, fees, carry and financing are in Project uses</td></tr>
        </tbody>}
      </table>
      <p className="mt-2 text-[11.5px] text-gray-500">
        Template: {tpl.source.project} ({tpl.source.units} units, {Math.round(tpl.source.gsf).toLocaleString('en-US')} GSF{tpl.source.contractor ? `, ${tpl.source.contractor}` : ''}), {tpl.source.document}. Hard-cost shares exclude its change orders (this model carries contingency separately).{sitePriced ? ' Its site work lines are left out: the building cost here is vertical only, and site work for this plan is on its own line, Separate site construction.' : ''} Editing a line keeps the other lines at their original shares. Changing or resetting an overall rate clears its line edits for this case.
      </p>
    </div>
  );
};

export default BudgetDetail;
