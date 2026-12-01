/**
 * The project shell around the Site Planner (proforma workspace reorganization, 2026-12-01; laid out to the handoff's
 * six mockups, 2026-12-01): the header, the tab strip, the option row, the footer, and the Overview, Code Compliance,
 * Renders, Financials and Documents pages. Each page displays what the planner already holds and hands every action
 * back to the planner's own handler. No page fetches, prices or solves anything by itself. Mockup values are not used:
 * every figure is the plan's or the proforma's own, and a figure no model reports says so.
 */
import React, { useRef, useState } from 'react';
import { AlertTriangle, ArrowRight, Camera, ChevronDown, X } from 'lucide-react';
import { PROJECT_TABS, nextProjectTab, type ProjectTab } from '../projectTabs';
import { COMPLIANCE_LABEL, type ComplianceFinding, type ComplianceStatus } from '../api/complianceSummary';
import type { HardConstraints } from '../api/plannerContext';
import type { ScheduleRow } from '../api/exhibitSchedule';
import { EXPORT_COPY, type ExportChoice } from './ExportMenu';
import { impactRows } from '../api/financialImpact';
import type { ImpactState } from './FinancialImpact';
import { financialsReasonText, FINANCIALS_NO_SESSION, pct, usd, type Financials, type FinancialsOptions, type FinancialsResult } from '../api/planFinancials';
import { ProgressRing } from './ProgressRing';

/* ── header ────────────────────────────────────────────────────────────── */

/** The project header: product, where you are (Projects returns to the map), the revision's state and Generate OM. */
export const ProjectHeader: React.FC<{
  address: string;
  /** true: the plan on the sheet is a saved version; false: a draft; null: nothing drawn */
  saved: boolean | null;
  onBack?: () => void;
  onClose?: () => void;
  /** Generate OM opens Documents with the current revision; the app builds no OM yet, and Documents says so */
  onGenerateOm: () => void;
  buildStamp?: string;
}> = ({ address, saved, onBack, onClose, onGenerateOm, buildStamp }) => (
  <header className="flex flex-shrink-0 items-center gap-3 border-b border-gray-200 bg-white px-4 py-2" data-testid="project-header">
    <span className="whitespace-nowrap text-[17px] font-bold tracking-tight text-gray-900">Parcel Proforma</span>
    <span className="h-6 w-px flex-shrink-0 bg-gray-200" aria-hidden />
    <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-2 text-[15px]">
      {onBack
        ? <button type="button" onClick={onBack} className="whitespace-nowrap text-gray-500 hover:text-gray-900" data-testid="project-back" aria-label="Back to map">Projects</button>
        : <span className="text-gray-500">Projects</span>}
      <span className="text-gray-300" aria-hidden>/</span>
      <span className="truncate font-medium text-gray-900" data-testid="project-address">{address}</span>
    </nav>
    <div className="ml-auto flex flex-shrink-0 items-center gap-2">
      {buildStamp && <span className="hidden font-mono text-[10px] text-gray-300 xl:inline" title="Build (commit · UTC time)">{buildStamp}</span>}
      {saved != null && (
        <span className="rounded-md bg-gray-100 px-3 py-1 text-sm text-gray-700" data-testid="project-saved-state">{saved ? 'Saved' : 'Draft'}</span>
      )}
      <button type="button" onClick={onGenerateOm} data-testid="project-generate-om" title="The offering memorandum is built in Documents from this revision"
        className="whitespace-nowrap rounded-md bg-blue-600 px-3.5 py-1.5 text-sm font-semibold text-white hover:bg-blue-700">
        Generate OM
      </button>
      {onClose && (
        <button type="button" onClick={onClose} className="rounded-lg p-1.5 text-gray-500 hover:bg-gray-100" aria-label="Close site planner" title="Close (Esc)" data-testid="project-close">
          <X className="h-5 w-5" />
        </button>
      )}
    </div>
  </header>
);

/* ── tab strip ─────────────────────────────────────────────────────────── */

export const ProjectTabsBar: React.FC<{
  tab: ProjectTab;
  onTab: (t: ProjectTab) => void;
  /** checks that ask something of the user, counted on the Code Compliance tab */
  openChecks: number;
}> = ({ tab, onTab, openChecks }) => {
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});
  return (
    <div className="flex flex-shrink-0 items-center border-b border-gray-200 bg-white px-4" data-testid="project-tabs">
      <div role="tablist" aria-label="Project" className="flex min-w-0 max-w-full gap-2 overflow-x-auto">
        {PROJECT_TABS.map(t => {
          const active = t.key === tab;
          return (
            <button
              key={t.key}
              ref={el => { refs.current[t.key] = el; }}
              role="tab"
              id={`project-tab-${t.key}`}
              aria-selected={active}
              aria-controls={`project-page-${t.key}`}
              tabIndex={active ? 0 : -1}
              data-testid={`project-tab-${t.key}`}
              onClick={() => onTab(t.key)}
              onKeyDown={e => {
                const next = nextProjectTab(tab, e.key);
                if (!next) return;
                e.preventDefault();
                onTab(next);
                refs.current[next]?.focus();
              }}
              className={`-mb-px whitespace-nowrap border-b-[3px] px-4 py-3 text-[15px] ${active ? 'border-blue-600 font-semibold text-blue-700' : 'border-transparent text-gray-700 hover:text-gray-900'}`}
            >
              {t.label}
              {t.key === 'compliance' && openChecks > 0 && (
                <span className="ml-1.5 rounded-full bg-amber-100 px-1.5 py-px text-[10px] tabular-nums text-amber-800">{openChecks}</span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
};

/* ── option row ────────────────────────────────────────────────────────── */

export interface ProjectOption { id: string; label: string }

/** The parcel, its zoning and size, the option on the sheet (a selector when there is more than one) and its revision. */
export const ProjectContextRow: React.FC<{
  address: string;
  zoning: string | null;
  acres: number | null;
  optionLabel: string;
  options: ProjectOption[];
  activeOptionId: string | null;
  onOption?: (id: string) => void;
  /** e.g. "Draft revision" or "Saved revision", with the revision id in the title */
  revision: { label: string; id: string; saved: boolean } | null;
}> = ({ address, zoning, acres, optionLabel, options, activeOptionId, onOption, revision }) => {
  const choosable = !!onOption && options.length > 1;
  return (
    <div className="flex flex-shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b border-gray-200 bg-white px-6 py-3" data-testid="project-context">
      <span className="text-xl font-semibold text-gray-900">{address}</span>
      <span className="h-6 w-px bg-gray-200" aria-hidden />
      <span className="text-[15px] text-gray-700">{[zoning, acres != null ? `${acres.toFixed(2)} acres` : null].filter(Boolean).join(' · ')}</span>
      <div className="ml-auto flex items-center gap-3" data-testid="project-revision">
        {choosable ? (
          <label className="relative">
            <span className="sr-only">Option on the sheet</span>
            <select value={activeOptionId ?? ''} onChange={e => onOption?.(e.target.value)} data-testid="project-option"
              className="min-w-[16rem] appearance-none rounded-md border border-gray-300 bg-white py-1.5 pl-3 pr-9 text-[15px] text-gray-900 hover:border-gray-400">
              {activeOptionId == null && <option value="">{optionLabel}</option>}
              {options.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
            </select>
            <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-600" />
          </label>
        ) : (
          <span className="min-w-[12rem] rounded-md border border-gray-300 bg-white px-3 py-1.5 text-[15px] text-gray-900" data-testid="project-option-label" title="The option on the sheet">{optionLabel}</span>
        )}
        {revision && (
          <span className={`rounded-md px-2.5 py-1 text-sm ${revision.saved ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-100 text-amber-900'}`} title={`revision ${revision.id}`} data-testid="project-revision-chip">
            {revision.label}
          </span>
        )}
      </div>
    </div>
  );
};

/* ── footer ────────────────────────────────────────────────────────────── */

export const ProjectFooter: React.FC<{ optionLabel: string; saved: boolean | null; revisionId: string | null; note?: string | null }> = ({ optionLabel, saved, revisionId, note }) => (
  <footer className="flex flex-shrink-0 items-center gap-4 border-t border-gray-200 bg-gray-50 px-6 py-2 text-sm text-gray-700" data-testid="project-footer">
    <span className="whitespace-nowrap">{optionLabel}{saved != null ? ` · ${saved ? 'Saved' : 'Draft'}` : ''}</span>
    <span className="h-5 w-px bg-gray-300" aria-hidden />
    <span className="truncate text-gray-600">{note ?? (revisionId ? `Design, checks, renders and model use the same revision (${revisionId}).` : 'No plan drawn yet.')}</span>
  </footer>
);

/* ── shared bits ───────────────────────────────────────────────────────── */

const STATUS_CLASS: Record<ComplianceStatus, string> = {
  met: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  review: 'bg-amber-100 text-amber-900 border-amber-200',
  unresolved: 'bg-amber-100 text-amber-900 border-amber-300',
  'not-verified': 'bg-amber-50 text-amber-900 border-amber-200',
};
export const StatusChip: React.FC<{ status: ComplianceStatus }> = ({ status }) => (
  <span className={`whitespace-nowrap rounded-md border px-2.5 py-0.5 text-[13px] ${STATUS_CLASS[status]}`} data-status={status}>{COMPLIANCE_LABEL[status]}</span>
);
const SEVERITY: Record<ComplianceStatus, number> = { unresolved: 0, review: 1, 'not-verified': 2, met: 3 };
const bySeverity = (a: ComplianceFinding, b: ComplianceFinding) => SEVERITY[a.status] - SEVERITY[b.status];

const Card: React.FC<{ title: string; action?: { label: string; onClick: () => void; testid?: string }; children: React.ReactNode; testid?: string; className?: string; big?: boolean; id?: string }> = ({ title, action, children, testid, className = '', big, id }) => (
  <section id={id} className={`scroll-mt-4 rounded-xl border border-gray-200 bg-white p-5 ${className}`} data-testid={testid}>
    <div className="mb-3 flex items-center justify-between gap-3">
      <h2 className={`${big ? 'text-[26px]' : 'text-[22px]'} font-semibold tracking-tight text-gray-900`}>{title}</h2>
      {action && (
        <button type="button" onClick={action.onClick} data-testid={action.testid} className="inline-flex items-center gap-1 whitespace-nowrap text-[15px] text-blue-700 hover:underline">
          {action.label}<ArrowRight className="h-4 w-4" />
        </button>
      )}
    </div>
    {children}
  </section>
);

const Page: React.FC<{ tab: ProjectTab; title?: string; subtitle?: string; children: React.ReactNode }> = ({ tab, title, subtitle, children }) => (
  <div role="tabpanel" id={`project-page-${tab}`} aria-labelledby={`project-tab-${tab}`} data-testid={`project-page-${tab}`} className="space-y-4 p-4 md:px-5">
    {title && (
      <div className="px-1 pt-1">
        <h1 className="text-[30px] font-semibold tracking-tight text-gray-900">{title}</h1>
        {subtitle && <p className="text-[15px] text-gray-600">{subtitle}</p>}
      </div>
    )}
    {children}
  </div>
);

const Img: React.FC<{ svg?: string | null; src?: string | null; alt: string; testid?: string; className?: string }> = ({ svg, src, alt, testid, className = '' }) => {
  const url = svg ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}` : src ?? null;
  return url ? <img src={url} alt={alt} className={`w-full rounded-lg object-contain ${/\bbg-/.test(className) ? '' : 'bg-white '}${className}`} data-testid={testid} /> : null;
};

/** A still of the 3D massing: drawn once per revision, on request of the page that shows it. */
export type StillState = { status: 'idle' | 'loading' | 'error' | 'none' } | { status: 'done'; src: string };

/** What the plan says right now when nothing usable is drawn (the KPI strip's own empty states). */
export interface PlanState { state: 'none' | 'generating' | 'blocked' | 'failed' | 'reference'; reason?: string }

const PlanEmpty: React.FC<{ planState: PlanState; testid: string; className?: string }> = ({ planState, testid, className = 'h-72' }) => (
  <div className={`flex items-center justify-center rounded-lg border border-dashed border-gray-300 text-sm text-gray-500 ${className}`} data-testid={testid}>
    {planState.state === 'generating' ? <ProgressRing label="The planner is drawing the plan" typicalMs={15000} size={64} /> : planState.reason ?? 'No plan drawn yet.'}
  </div>
);

/** The financial figures the Overview shows: the proforma's own, or why there are none. */
const FinancialsSummary: React.FC<{ impact: ImpactState; assumptions: string; onPrice: () => void }> = ({ impact, assumptions, onPrice }) => {
  if (impact.status !== 'done') {
    return impact.status === 'loading' ? <ProgressRing label="Pricing the plan" typicalMs={4000} size={56} className="py-3" />
      : impact.status === 'unavailable' ? <p className="text-sm text-gray-600">{impact.reason === FINANCIALS_NO_SESSION || impact.reason === 'sign_in_required' ? FINANCIALS_NO_SESSION : `No proforma for this plan: ${financialsReasonText(impact.reason)}`}</p>
      : impact.status === 'error' ? <p className="text-sm text-red-700">The proforma could not be fetched.</p>
      : impact.status === 'none' ? <p className="text-sm text-gray-500">No plan to price yet.</p>
      : <button type="button" onClick={onPrice} className="rounded-md border border-gray-300 bg-white px-3 py-1.5 text-sm hover:bg-gray-50" data-testid="overview-price">Price this plan</button>;
  }
  const rows = impactRows(impact.result, null);
  return (
    <>
      <span className="mb-3 inline-block rounded-md border border-gray-300 px-3 py-1 text-[14px] text-gray-800" data-testid="overview-assumptions">{assumptions}</span>
      <ul className="divide-y divide-gray-100">
        {rows.map(r => (
          <li key={r.key} className="flex justify-between gap-3 py-2 text-[15px]" data-testid={`overview-fin-${r.key}`}>
            <span className="text-gray-800">{r.label}</span>
            <span className={`tabular-nums ${r.key === 'land' ? 'text-gray-500' : 'text-gray-900'}`} title={r.note ?? undefined}>{r.current}</span>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-[13px] text-gray-500">{impact.result.model ?? 'Proforma'} · figures from the plan on the sheet</p>
    </>
  );
};

/* ── Overview ──────────────────────────────────────────────────────────── */

/** One figure of the plan against its limit; max null when the zoning sets none (the detail says so). */
export interface OverviewFact { label: string; value: string; max: string | null; maxLabel?: string; pct: number | null; detail: string | null }

/** The four figures across the top of the Site Planner card (owner, 12-01), each against its limit: one slim strip,
 *  the reason for each limit on hover. */
const FactsBanner: React.FC<{ facts: OverviewFact[] }> = ({ facts }) => (
  <dl className="mb-3 grid grid-cols-2 divide-gray-200 rounded-lg border border-gray-200 bg-gray-50 lg:grid-cols-4 lg:divide-x" data-testid="overview-facts">
    {facts.map(f => {
      const over = f.pct != null && f.pct > 100 && f.maxLabel !== 'required';
      const short = f.pct != null && f.pct < 100 && f.maxLabel === 'required';
      return (
        <div key={f.label} className="min-w-0 px-3 py-1.5" data-testid={`overview-fact-${f.label.toLowerCase().replace(/[^a-z]+/g, '-')}`}
          title={[f.pct != null ? `${Math.round(f.pct)}%` : null, f.detail].filter(Boolean).join(' · ') || undefined}>
          <dt className="text-[10px] uppercase tracking-wide text-gray-500">{f.label}</dt>
          <dd className="flex items-baseline gap-1 whitespace-nowrap">
            <span className="text-[15px] font-semibold tabular-nums text-gray-900">{f.value}</span>
            <span className="truncate text-[12px] text-gray-500">{f.max != null ? `/ ${f.max} ${f.maxLabel ?? 'max'}` : '· no max'}</span>
          </dd>
          <div className="mt-0.5 h-1 w-full overflow-hidden rounded-full bg-gray-200" aria-hidden>
            {f.pct != null && <div className={`h-full rounded-full ${over || short ? 'bg-amber-500' : 'bg-blue-600'}`} style={{ width: `${Math.min(100, Math.max(2, f.pct))}%` }} />}
          </div>
        </div>
      );
    })}
  </dl>
);

export const OverviewPage: React.FC<{
  address: string;
  /** the plan alone, as the site plan sheet draws it, without the title block */
  planSvg: string | null;
  headline: string | null;
  planState: PlanState;
  /** the plan's program: units, mix, size, area, stories, parking, intensity (only what the plan reports) */
  /** the plan against what the zoning allows: units, FAR, building SF, parking stalls */
  facts?: OverviewFact[];
  findings: ComplianceFinding[];
  impact: ImpactState;
  assumptions: string;
  renders: { massing: boolean; finalRender: boolean; still: StillState };
  onGo: (t: ProjectTab) => void;
  onPrice: () => void;
}> = ({ address, planSvg, headline, planState, facts = [], findings, impact, assumptions, renders, onGo, onPrice }) => {
  const shown = [...findings].sort(bySeverity);
  return (
    <Page tab="overview">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.9fr)_minmax(0,1fr)]">
        <div className="space-y-4">
          <Card title="Site Planner" action={{ label: 'Open planner', onClick: () => onGo('planner'), testid: 'overview-open-planner' }} testid="overview-plan">
            {facts.length > 0 && <FactsBanner facts={facts} />}
            {planSvg ? <Img svg={planSvg} alt={`Site plan, ${address}`} testid="overview-plan-image" className="h-[250px] bg-[#f3f1ea]" /> : <PlanEmpty planState={planState} testid="overview-plan-empty" className="h-[300px]" />}
            {/* the one-line summary only when the figures strip is not there to say it (owner, 12-01: no repeat) */}
            {headline && facts.length === 0 && <p className="mt-3 text-[15px] text-gray-900" data-testid="overview-headline">{headline}</p>}
            {planState.state !== 'none' && planState.state !== 'generating' && planState.reason && planSvg && <p className="mt-1 text-xs text-amber-800">{planState.reason}</p>}
          </Card>
          <Card title="Renders" action={{ label: 'Open render workspace', onClick: () => onGo('renders'), testid: 'overview-open-renders' }} testid="overview-renders">
            <div className="flex items-center gap-6">
              <div className="h-28 w-64 flex-shrink-0 overflow-hidden rounded-lg bg-gray-50" data-testid="overview-render-thumb">
                {renders.still.status === 'done'
                  ? <img src={renders.still.src} alt="Massing preview" className="h-full w-full object-cover" />
                  : <div className="flex h-full items-center justify-center text-xs text-gray-400">{renders.still.status === 'loading' ? <ProgressRing label="Drawing the massing" typicalMs={6000} size={44} /> : renders.massing ? 'Massing preview' : 'No building drawn'}</div>}
              </div>
              <div className="border-l border-gray-200 pl-6">
                <p className="text-[17px] font-semibold text-gray-900">{renders.massing ? 'Massing preview' : 'No building to preview'}</p>
                <p className="text-[15px] text-gray-600">{renders.finalRender ? 'A saved render belongs to this revision.' : 'Final rendering pending'}</p>
              </div>
            </div>
          </Card>
        </div>
        <div className="space-y-4">
          <Card title="Code Compliance" action={{ label: 'View checks', onClick: () => onGo('compliance'), testid: 'overview-open-compliance' }} testid="overview-compliance">
            <ul className="divide-y divide-gray-100 border-t border-gray-200">
              {shown.map(f => (
                <li key={f.key} className="flex items-center justify-between gap-2 py-2.5 text-[15px]"><span className="text-gray-900">{f.label}</span><StatusChip status={f.status} /></li>
              ))}
            </ul>
            <p className="mt-2 text-[12px] text-gray-500">Concept checks, not an approval.</p>
          </Card>
          <Card title="Financials" action={{ label: 'Open pro forma', onClick: () => onGo('financials'), testid: 'overview-open-financials' }} testid="overview-financials">
            <FinancialsSummary impact={impact} assumptions={assumptions} onPrice={onPrice} />
          </Card>
        </div>
      </div>
    </Page>
  );
};

/* ── Code Compliance ───────────────────────────────────────────────────── */

const RULES: Array<[keyof HardConstraints, string, (v: number) => string]> = [
  ['front_setback_ft', 'Front setback', v => `${v} ft`],
  ['side_setback_ft', 'Side setback', v => `${v} ft`],
  ['rear_setback_ft', 'Rear setback', v => `${v} ft`],
  ['max_far', 'Floor area ratio (max)', v => v.toFixed(2)],
  ['max_height_ft', 'Height (max)', v => `${v} ft`],
  ['max_density_du_acre', 'Density (max)', v => `${v} du/ac`],
  ['max_building_coverage_pct', 'Building coverage (max)', v => `${v}%`],
  ['max_impervious_pct', 'Impervious (max)', v => `${v}%`],
  ['min_open_space_pct', 'Open space (min)', v => `${v}%`],
];

/** What stands behind one finding: the figures, a note, and the planner's own tool for it. */
export interface FindingEvidence { rows: ScheduleRow[]; note?: string; action?: { label: string; onClick: () => void } }

export const CompliancePage: React.FC<{
  findings: ComplianceFinding[];
  evidence: Partial<Record<string, FindingEvidence>>;
  planSvg: string | null;
  planState: PlanState;
  decisionRows: ScheduleRow[];
  rules: HardConstraints | null;
  contextLabel: string;
  uses: string[];
  /** the planner's full Checks panel, unchanged */
  checks: React.ReactNode;
  onShowOnPlan: () => void;
  onOpenProfile: () => void;
}> = ({ findings, evidence, planSvg, planState, decisionRows, rules, contextLabel, uses, checks, onShowOnPlan, onOpenProfile }) => {
  const ordered = [...findings].sort(bySeverity);
  const [picked, setPicked] = useState<string | null>(null);
  const selected = ordered.find(f => f.key === picked) ?? ordered[0] ?? null;
  const ev = selected ? evidence[selected.key] : undefined;
  return (
    <Page tab="compliance">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        <section className="rounded-xl border border-gray-200 bg-white p-5" data-testid="compliance-findings">
          <h1 className="text-[30px] font-semibold tracking-tight text-gray-900">Code Compliance</h1>
          <p className="mb-4 text-[15px] text-gray-600">Concept checks · Not an approval</p>
          <table className="w-full text-[15px]">
            <thead className="text-left text-[15px] text-gray-700"><tr><th className="px-4 py-3 font-medium">Check</th><th className="py-3 pr-3 font-medium">Finding</th><th className="py-3 font-medium">Status</th></tr></thead>
            <tbody>
              {ordered.map(f => {
                const active = selected?.key === f.key;
                return (
                  <tr key={f.key} data-testid={`compliance-${f.key}`} aria-selected={active}
                    onClick={() => setPicked(f.key)} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setPicked(f.key); } }} tabIndex={0}
                    className={`cursor-pointer border-t border-gray-200 outline-none focus-visible:ring-2 focus-visible:ring-blue-400 ${active ? 'bg-blue-50' : 'hover:bg-gray-50'}`}>
                    <td className="px-4 py-3.5 font-semibold text-gray-900">{f.label}</td>
                    <td className="py-3.5 pr-3 text-gray-800">{f.finding}</td>
                    <td className="py-3.5"><StatusChip status={f.status} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div className="mt-4 flex flex-wrap gap-6">
            <button type="button" onClick={() => document.getElementById('compliance-zoning-sources')?.scrollIntoView({ behavior: 'smooth', block: 'start' })} className="inline-flex items-center gap-1 text-[15px] text-blue-700 hover:underline" data-testid="compliance-view-sources">View zoning sources <ArrowRight className="h-4 w-4" /></button>
            <button type="button" onClick={onShowOnPlan} className="inline-flex items-center gap-1 text-[15px] text-blue-700 hover:underline" data-testid="compliance-show-on-plan">Show on the plan <ArrowRight className="h-4 w-4" /></button>
          </div>
        </section>
        <section className="rounded-xl border border-gray-200 bg-white p-5" data-testid="compliance-evidence" data-finding={selected?.key ?? ''}>
          <div className="mb-3 flex items-center justify-between gap-3">
            <h2 className="text-[22px] font-semibold tracking-tight text-gray-900">{selected?.label ?? 'Evidence'}</h2>
            {ev?.action && <button type="button" onClick={ev.action.onClick} className="inline-flex items-center gap-1 whitespace-nowrap text-[15px] text-blue-700 hover:underline" data-testid="compliance-evidence-action">{ev.action.label}<ArrowRight className="h-4 w-4" /></button>}
          </div>
          {planSvg ? <Img svg={planSvg} alt="The plan this check reads" testid="compliance-plan-image" className="h-[300px] bg-[#f3f1ea]" /> : <PlanEmpty planState={planState} testid="compliance-plan-empty" className="h-48" />}
          {ev && ev.rows.length > 0 && (
            <dl className="mt-3 divide-y divide-gray-200 text-[15px]">
              {ev.rows.map(r => <div key={r.label} className="flex justify-between gap-3 py-2"><dt className="text-gray-800">{r.label}</dt><dd className="text-right tabular-nums text-gray-900">{r.value}</dd></div>)}
            </dl>
          )}
          <p className="mt-3 border-t border-gray-200 pt-3 text-[14px] text-gray-600">{ev?.note ?? selected?.finding ?? 'Nothing is checked until a plan is drawn.'}</p>
        </section>
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card title="Decision figures" testid="compliance-decision">
          {decisionRows.length
            ? <dl className="divide-y divide-gray-100 text-sm">{decisionRows.map(r => <div key={r.label} className="flex justify-between gap-3 py-1.5"><dt className="text-gray-600">{r.label}</dt><dd className="text-right text-gray-900">{r.value}</dd></div>)}</dl>
            : <p className="text-sm text-gray-500">No decision figures for the plan on the sheet.</p>}
          <p className="mt-2 text-[11px] text-gray-500">Drawn stalls are not verified stalls. Each count is named for what it is.</p>
          <button type="button" onClick={onOpenProfile} className="mt-2 text-xs text-blue-700 hover:underline" data-testid="compliance-open-profile">Street and grade profiles in the planner →</button>
        </Card>
        <Card title="Zoning sources" testid="compliance-rules" id="compliance-zoning-sources">
          <p className="mb-2 text-xs text-gray-500">{contextLabel}</p>
          {rules ? (
            <dl className="divide-y divide-gray-100 text-sm">
              {RULES.filter(([k]) => typeof rules[k] === 'number').map(([k, label, fmt]) => (
                <div key={k} className="flex justify-between py-1.5"><dt className="text-gray-600">{label}</dt><dd className="tabular-nums text-gray-900">{fmt(rules[k] as number)}</dd></div>
              ))}
            </dl>
          ) : <p className="text-sm text-gray-500">No compiled ordinance context for this parcel: rule values are not shown.</p>}
          {uses.length > 0 && <p className="mt-2 text-xs text-gray-600"><span className="font-medium">Permitted uses:</span> {uses.map(u => u.replace(/_/g, ' ')).join(', ')}</p>}
        </Card>
        <Card title="Checks and engine notes" testid="compliance-checks">{checks}</Card>
      </div>
    </Page>
  );
};

/* ── Renders ───────────────────────────────────────────────────────────── */

type RenderView = 'aerial' | 'street' | 'courtyard';
const RENDER_VIEWS: Array<[RenderView, string]> = [['aerial', 'Aerial'], ['street', 'Street'], ['courtyard', 'Courtyard']];

export const RendersPage: React.FC<{
  buildings: boolean;
  savedRender: boolean;
  still: StillState;
  /** draw the aerial still again (the camera button) */
  onStill: () => void;
  onOpen3d: () => void;
  onAerialSheet: (() => void) | null;
  /** the AI impression and the 4K scene pack run in the planner's 3D view */
  render4kConfigured: boolean;
}> = ({ buildings, savedRender, still, onStill, onOpen3d, onAerialSheet, render4kConfigured }) => {
  const [view, setView] = useState<RenderView>('aerial');
  return (
    <Page tab="renders" title="Renders" subtitle="Use the selected design revision.">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,2.1fr)_minmax(0,1fr)]">
        <section className="rounded-xl border border-gray-200 bg-white p-3" data-testid="renders-massing">
          <div className="mb-2 flex items-center gap-3">
            <div className="inline-flex overflow-hidden rounded-md border border-gray-300" role="group" aria-label="View">
              {RENDER_VIEWS.map(([k, label]) => (
                <button key={k} type="button" onClick={() => setView(k)} aria-pressed={view === k} data-testid={`renders-view-${k}`}
                  className={`border-r border-gray-300 px-4 py-1.5 text-[15px] last:border-r-0 ${view === k ? 'bg-blue-50 font-semibold text-blue-700' : 'bg-white text-gray-800 hover:bg-gray-50'}`}>{label}</button>
              ))}
            </div>
            <span className="h-6 w-px bg-gray-200" aria-hidden />
            <button type="button" onClick={onStill} disabled={!buildings || still.status === 'loading'} title="Draw the aerial preview again" aria-label="Draw the aerial preview again" data-testid="renders-snapshot"
              className="rounded-md border border-gray-300 bg-white p-1.5 text-gray-700 hover:bg-gray-50 disabled:opacity-40"><Camera className="h-5 w-5" /></button>
          </div>
          <div className="relative flex aspect-[16/6.4] items-center justify-center overflow-hidden rounded-lg bg-gray-100" data-testid="renders-viewer" data-view={view}>
            {view === 'aerial' && still.status === 'done'
              ? <img src={still.src} alt="Massing preview, aerial" className="h-full w-full object-cover" data-testid="renders-still" />
              : (
                <div className="max-w-sm p-4 text-center text-sm text-gray-600">
                  {!buildings ? 'No building is drawn yet.'
                    : view !== 'aerial' ? `The ${view} view is framed in the planner's 3D view, from the street the plan fronts.`
                    : still.status === 'loading' ? <ProgressRing label="Drawing the massing preview" typicalMs={6000} size={72} />
                    : still.status === 'error' ? 'The massing preview could not be drawn here. The 3D view still opens.'
                    : 'Massing preview'}
                  {buildings && (view !== 'aerial' || still.status === 'error') && (
                    <div className="mt-3"><button type="button" onClick={onOpen3d} className="rounded-md bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-700" data-testid="renders-open-3d-view">Open the 3D view</button></div>
                  )}
                </div>
              )}
          </div>
          <p className="mt-2 px-1 text-[15px] text-gray-800">Massing preview <span className="text-gray-500">· the 3D massing of this revision, not a finished render</span></p>
        </section>
        <div className="space-y-4">
          <Card title="Render jobs" testid="renders-jobs">
            <ul className="divide-y divide-gray-200 border-t border-gray-200 text-[15px]">
              <li className="flex items-center justify-between py-2.5"><span>Massing preview</span><span className="rounded-md bg-amber-100 px-2.5 py-0.5 text-[13px] text-amber-900">Concept</span></li>
              <li className="flex items-center justify-between py-2.5"><span>Street view</span><span className="rounded-md bg-amber-100 px-2.5 py-0.5 text-[13px] text-amber-900">Not rendered</span></li>
              <li className="flex items-center justify-between py-2.5"><span>Courtyard view</span><span className="rounded-md bg-amber-100 px-2.5 py-0.5 text-[13px] text-amber-900">Not rendered</span></li>
            </ul>
          </Card>
          <section className="rounded-xl border border-gray-200 bg-white p-5">
            <button type="button" onClick={onOpen3d} disabled={!buildings} data-testid="renders-open-3d"
              className="w-full rounded-lg bg-blue-600 py-2.5 text-[17px] font-semibold text-white hover:bg-blue-700 disabled:opacity-40">New render</button>
            <p className="mt-3 text-[15px] text-gray-600">{savedRender ? 'This revision is saved; renders made from it belong to it.' : 'Final render not attached to this revision.'}</p>
            <p className="mt-2 text-[13px] text-gray-500">
              New render opens the 3D view, where the AI impression and the {render4kConfigured ? '4K render' : '4K scene pack'} are made from this revision, under Export.
            </p>
            {onAerialSheet && <button type="button" onClick={onAerialSheet} disabled={!buildings} className="mt-2 text-[13px] text-blue-700 hover:underline disabled:opacity-40" data-testid="renders-aerial-sheet">Aerial view sheet →</button>}
          </section>
        </div>
      </div>
      <section className="flex items-center gap-4 rounded-xl border border-gray-200 bg-white px-5 py-3" data-testid="renders-om-images">
        <span className="text-[17px] font-semibold text-gray-900">OM image set</span>
        <span className="h-6 w-px bg-gray-200" aria-hidden />
        <span className="text-[15px] text-gray-600">No final images selected.</span>
      </section>
    </Page>
  );
};

/* ── Financials ────────────────────────────────────────────────────────── */

type FinTab = 'summary' | 'cashflow' | 'sources' | 'sensitivity' | 'assumptions';
const FIN_TABS: Array<[FinTab, string]> = [['summary', 'Summary'], ['cashflow', 'Cash flow'], ['sources', 'Sources & uses'], ['sensitivity', 'Sensitivity'], ['assumptions', 'Assumptions']];

/** The assumptions the proforma ran under, in words: the hold, the refinance, and whose market figures. */
export function assumptionsLabel(o: FinancialsOptions): string {
  return `${o.hold_years ?? 5}-year hold · ${o.use_market_stats === false ? 'model inputs' : 'market figures'}${o.refinance === false ? ' · no refinance' : ''}`;
}

const T: React.FC<{ head: string[]; rows: Array<Array<React.ReactNode>>; testid?: string }> = ({ head, rows, testid }) => (
  <table className="w-full text-[15px]" data-testid={testid}>
    <thead><tr className="bg-gray-100 text-gray-900">{head.map((h, i) => <th key={h} className={`px-4 py-2.5 font-semibold ${i ? 'text-right' : 'text-left'}`}>{h}</th>)}</tr></thead>
    <tbody>{rows.map((r, i) => <tr key={i} className="border-t border-gray-200">{r.map((c, j) => <td key={j} className={`px-4 py-2.5 ${j ? 'text-right tabular-nums' : 'text-left text-gray-900'}`}>{c}</td>)}</tr>)}</tbody>
  </table>
);

export const FinancialsPage: React.FC<{
  state: { status: 'idle' | 'loading' | 'done' | 'error'; data: Financials | null; error?: string | null };
  options: FinancialsOptions;
  planLine: string | null;
  openCheck: string | null;
  /** the existing Financials panel, unchanged: controls, sign-in, manual pricing, every section */
  panel: React.ReactNode;
  /** the plan-type comparison (frontier), unchanged */
  frontier: React.ReactNode;
  onViewCheck: () => void;
}> = ({ state, options, planLine, openCheck, panel, frontier, onViewCheck }) => {
  const [tab, setTab] = useState<FinTab>('summary');
  const f: FinancialsResult | null = state.status === 'done' && state.data && state.data.available ? state.data : null;
  const yoc = f?.yield_and_coverage?.stabilized_yield_on_cost;
  // the engine returns the cases in its own order (Bear, Base, Bull): the base case is found by name and leads
  const base = f?.scenarios?.find(c => /base/i.test(c.case)) ?? f?.scenarios?.[0] ?? null;
  const others = (f?.scenarios ?? []).filter(c => c !== base);
  const money = (v: number | null | undefined) => usd(v, true);
  return (
    <Page tab="financials">
      <div className="flex flex-wrap items-end gap-x-10 gap-y-3 px-1">
        <div className="flex items-center gap-5">
          <h1 className="text-[40px] font-semibold tracking-tight text-gray-900">Financials</h1>
          <span className="rounded-md border border-gray-300 px-3 py-1 text-[15px] text-gray-800" data-testid="financials-assumptions">{assumptionsLabel(options)}</span>
        </div>
        <dl className="ml-auto flex divide-x divide-gray-200" data-testid="financials-headline-figures">
          {[
            ['Total development cost', f ? money(f.uses?.total_uses) : '—'],
            ['Yield on cost', f ? pct(yoc, 2) : '—'],
            ['Supported land price', 'Not modeled'],
          ].map(([label, value]) => (
            <div key={label} className="px-8 first:pl-0">
              <dt className="text-[15px] text-gray-700">{label}</dt>
              <dd className={`text-[30px] font-semibold tabular-nums ${value === 'Not modeled' ? 'text-gray-400' : 'text-gray-900'}`} title={value === 'Not modeled' ? 'The proforma carries land as a cost; it does not solve for the land price a plan supports.' : undefined}>{value}</dd>
            </div>
          ))}
        </dl>
      </div>
      <div role="tablist" aria-label="Financials" className="flex gap-2 border-b border-gray-200">
        {FIN_TABS.map(([k, label]) => (
          <button key={k} role="tab" type="button" aria-selected={tab === k} onClick={() => setTab(k)} data-testid={`financials-tab-${k}`}
            className={`-mb-px border-b-[3px] px-5 py-2.5 text-[16px] ${tab === k ? 'border-blue-600 font-semibold text-blue-700' : 'border-transparent text-gray-700 hover:text-gray-900'}`}>{label}</button>
        ))}
      </div>
      {!f || tab === 'assumptions' ? (
        <section className="rounded-xl border border-gray-200 bg-white" data-testid="financials-full">{panel}{tab === 'assumptions' || !f ? <div className="px-3 pb-3">{frontier}</div> : null}</section>
      ) : tab === 'summary' ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,2.1fr)_minmax(0,1fr)]">
          <Card title="Scenario comparison" testid="financials-scenario-table">
            <T head={['Metric', base ? `${base.case[0]?.toUpperCase()}${base.case.slice(1)} case` : 'Base case', ...others.map(s => `${s.case[0]?.toUpperCase()}${s.case.slice(1)} case`)]}
              rows={[
                ['Total development cost', money(f.uses?.total_uses), ...others.map(() => '—')],
                ['Peak equity', money(f.sources?.equity), ...others.map(() => '—')],
                ['Stabilized NOI', money(f.revenue?.stabilized_noi), ...others.map(() => '—')],
                ['Yield on cost', pct(yoc, 2), ...others.map(() => '—')],
                ['Sale value', money(base?.sale_value ?? f.revenue?.sale_value), ...others.map(s => money(s.sale_value))],
                ['Profit', money(base?.profit ?? f.returns?.profit), ...others.map(s => money(s.profit))],
                ['IRR', pct(base?.irr_annual ?? f.returns?.irr_annual), ...others.map(s => pct(s.irr_annual))],
              ]} />
          </Card>
          <Card title="Model inputs" testid="financials-model-inputs">
            <ul className="divide-y divide-gray-200 border-t border-gray-200">
              {([['Market comps', 'assumptions'], ['Construction & sitework', 'sources'], ['Financing', 'sources'], ['Lease-up & exit', 'cashflow']] as Array<[string, FinTab]>).map(([label, to]) => (
                <li key={label}><button type="button" onClick={() => setTab(to)} className="flex w-full items-center justify-between py-2.5 text-[16px] text-blue-700 hover:underline">{label}<ArrowRight className="h-5 w-5" /></button></li>
              ))}
            </ul>
            <div className="mt-4 border-t border-gray-200 pt-3">
              {planLine && <p className="text-[15px] text-gray-800">{planLine}</p>}
              {openCheck && <button type="button" onClick={onViewCheck} className="mt-2 rounded-md bg-amber-100 px-2.5 py-1 text-[14px] text-amber-900 hover:bg-amber-200" data-testid="financials-open-check">{openCheck}</button>}
            </div>
          </Card>
        </div>
      ) : tab === 'cashflow' ? (
        <Card title="Cash flow by year" testid="financials-cashflow">
          {f.by_year?.length
            ? <T head={['Year', 'Costs', 'Revenue', 'Equity cash flow']} rows={f.by_year.map(y => [String(y.year), money(y.costs), money(y.revenue), money(y.equity_cash_flow)])} />
            : <p className="text-sm text-gray-500">The proforma returned no year-by-year detail for this plan.</p>}
          {f.revenue?.lease_up_months != null && <p className="mt-3 text-sm text-gray-700">Lease-up {f.revenue.lease_up_months} months · exit after year {f.revenue.hold_years ?? options.hold_years ?? 5}{f.revenue.sale_value != null ? ` at ${money(f.revenue.sale_value)}` : ''}.</p>}
        </Card>
      ) : tab === 'sources' ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Card title="Uses" testid="financials-su-uses">
            <T head={['Line', 'Amount']} rows={[...(f.budget?.length ? f.budget.map(b => [b.line, money(b.amount)]) : Object.entries(f.uses ?? {}).filter(([k, v]) => v != null && k !== 'total_uses' && k !== 'per_unit').map(([k, v]) => [k.replace(/_/g, ' '), money(v)])), [<b key="t">Total</b>, <b key="v">{money(f.uses?.total_uses)}</b>]]} />
          </Card>
          <Card title="Sources" testid="financials-su-sources">
            <T head={['Source', 'Amount']} rows={[['Equity', money(f.sources?.equity)], ['Senior debt (peak)', money(f.sources?.senior_debt_peak)], ['Debt share of cost', pct(f.sources?.debt_share_of_cost)], ['All-in rate', pct(f.sources?.all_in_rate, 2)]]} />
          </Card>
        </div>
      ) : (
        <div className="space-y-4">
          <Card title="Exit sensitivity" testid="financials-sensitivity">
            {f.scenarios?.length
              ? <T head={['Case', 'Exit cap', 'Sale value', 'Profit', 'IRR', 'Multiple']} rows={f.scenarios.map(s => [s.case, pct(s.exit_cap, 2), money(s.sale_value), money(s.profit), pct(s.irr_annual), s.equity_multiple != null ? `${s.equity_multiple.toFixed(2)}×` : '—'])} />
              : <p className="text-sm text-gray-500">The proforma returned no exit scenarios for this plan.</p>}
          </Card>
          <section className="rounded-xl border border-gray-200 bg-white p-3">{frontier}</section>
        </div>
      )}
    </Page>
  );
};

/* ── Documents ─────────────────────────────────────────────────────────── */

export type PackageStatus = 'included' | 'pending' | 'missing';
export interface PackagePart { key: string; label: string; status: PackageStatus; detail: string }
const PART_CLASS: Record<PackageStatus, string> = {
  included: 'bg-emerald-50 text-emerald-800',
  pending: 'bg-amber-100 text-amber-900',
  missing: 'bg-gray-100 text-gray-700',
};

export const DocumentsPage: React.FC<{
  address: string;
  schemeName: string;
  revision: string | null;
  saved: boolean | null;
  parts: PackagePart[];
  planSvg: string | null;
  choices: ExportChoice[];
  blocked: string | null;
}> = ({ address, schemeName, revision, saved, parts, planSvg, choices, blocked }) => {
  const set = choices.find(c => c.key === 'set');
  const report = choices.find(c => c.key === 'report');
  return (
    <Page tab="documents" title="Documents" subtitle="Build the package from this revision">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <div className="space-y-4">
          <Card title="Package contents" testid="documents-package">
            <ul className="divide-y divide-gray-200 border-t border-gray-200">
              {parts.map(p => (
                <li key={p.key} className="flex items-center justify-between gap-3 py-3" data-testid={`documents-part-${p.key}`} data-status={p.status}>
                  <span className="min-w-0"><span className="block text-[16px] text-gray-900">{p.label}</span><span className="block text-xs text-gray-500">{p.detail}</span></span>
                  <span className={`whitespace-nowrap rounded-md px-2.5 py-1 text-[14px] ${PART_CLASS[p.status]}`}>{p.status === 'included' ? 'Included' : p.status === 'pending' ? 'Pending' : 'Not in the app yet'}</span>
                </li>
              ))}
            </ul>
          </Card>
          <Card title="Exports" testid="documents-exports">
            <p className="mb-2 text-xs text-gray-600">{address} · {schemeName}{revision ? <> · revision <span className="font-mono">{revision}</span></> : null}</p>
            {blocked && <p className="mb-2 rounded border border-amber-200 bg-amber-50 px-2 py-1 text-xs text-amber-900" data-testid="documents-blocked">{blocked}</p>}
            <ul className="divide-y divide-gray-100">
              {choices.map(c => {
                const copy = EXPORT_COPY[c.key];
                const why = blocked ?? c.blocked ?? null;
                return (
                  <li key={c.key} className="flex items-center justify-between gap-3 py-2">
                    <span className="min-w-0">
                      <span className="block text-sm text-gray-900">{c.label ?? copy.label}</span>
                      <span className="block text-xs text-gray-500">{why ?? c.detail ?? copy.detail}</span>
                    </span>
                    <button type="button" disabled={!!why} onClick={c.run} data-testid={`documents-${copy.testid}`} className="flex-shrink-0 rounded-md border border-gray-300 bg-white px-3 py-1 text-sm hover:bg-gray-50 disabled:opacity-40">Open</button>
                  </li>
                );
              })}
            </ul>
          </Card>
        </div>
        <Card title="Offering memorandum" testid="documents-om">
          <div className="flex items-center justify-between rounded-md border border-gray-300 px-3 py-2 text-[16px] text-gray-500" aria-disabled="true">External OM <ChevronDown className="h-4 w-4" /></div>
          <p className="mt-2 text-[14px] text-gray-600">{schemeName} · {saved ? 'Saved' : 'Draft'} revision{revision ? <span className="font-mono"> {revision}</span> : null}</p>
          <div className="mx-auto mt-3 w-full max-w-[22rem] rounded-lg border border-gray-300 bg-white p-4 shadow-sm" data-testid="documents-om-preview">
            <div className="mb-2 h-2 w-1/2 rounded bg-gray-400" /><div className="mb-1 h-1.5 w-full rounded bg-gray-200" /><div className="mb-3 h-1.5 w-3/4 rounded bg-gray-200" />
            {planSvg ? <Img svg={planSvg} alt="The site plan the package carries" className="max-h-40" /> : <div className="h-32 rounded bg-gray-50" />}
            <div className="mt-3 grid grid-cols-2 gap-2"><div className="h-1.5 rounded bg-gray-200" /><div className="h-1.5 rounded bg-gray-200" /></div>
          </div>
          <p className="mt-3 text-sm text-gray-700">An offering memorandum is not generated in the app yet.</p>
          <p className="mt-1 text-xs text-gray-500">The exhibit set, the scheme report and the pro forma are the parts that exist today, each from this revision.</p>
          <div className="mt-3 grid grid-cols-2 gap-3">
            <button type="button" disabled={!report || !!blocked} onClick={report?.run} data-testid="documents-preview-draft" className="rounded-lg border border-gray-300 bg-white py-2 text-[15px] text-gray-900 hover:bg-gray-50 disabled:opacity-40" title="Opens the scheme report: plan, tabulation and the solver receipts">Preview report</button>
            <button type="button" disabled={!set || !!blocked || !!set.blocked} onClick={set?.run} data-testid="documents-exhibit-pdf" className="rounded-lg bg-blue-600 py-2 text-[15px] font-semibold text-white hover:bg-blue-700 disabled:opacity-40" title="Site plan, aerial view, section and street profiles in one PDF">Exhibit set PDF</button>
          </div>
        </Card>
      </div>
    </Page>
  );
};

/** A small amber line for an open check, as the Site Planner inspector shows it. */
export const OpenCheckBanner: React.FC<{ label: string; onView: () => void }> = ({ label, onView }) => (
  <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-[15px]" data-testid="inspector-open-check">
    <AlertTriangle className="h-5 w-5 flex-shrink-0 text-amber-700" />
    <span className="font-semibold text-amber-900">{label}</span>
    <span className="text-amber-700">·</span>
    <button type="button" onClick={onView} className="text-blue-700 hover:underline">View check</button>
  </div>
);
