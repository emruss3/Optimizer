/**
 * The project shell around the Site Planner (proforma workspace reorganization, 2026-12-01; laid out to the handoff's
 * six mockups, 2026-12-01): the header, the tab strip, the option row, the footer, and the Overview, Code Compliance,
 * Renders, Financials and Documents pages. Each page displays what the planner already holds and hands every action
 * back to the planner's own handler. No page fetches, prices or solves anything by itself. Mockup values are not used:
 * every figure is the plan's or the proforma's own, and a figure no model reports says so.
 */
import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, ArrowRight, Camera, ChevronDown, X } from 'lucide-react';
import { PROJECT_TABS, nextProjectTab, type ProjectTab } from '../projectTabs';
import { COMPLIANCE_LABEL, type ComplianceFinding, type ComplianceStatus } from '../api/complianceSummary';
import type { HardConstraints } from '../api/plannerContext';
import type { ScheduleRow } from '../api/exhibitSchedule';
import { EXPORT_COPY, type ExportChoice } from './ExportMenu';
import { workbookFailure, type WorkbookFailure } from '../finance/exportFailure';
import { WorkbookFailureNotice } from '../finance/WorkbookFailureNotice';
import { impactRows } from '../api/financialImpact';
import type { ImpactState } from './FinancialImpact';
import { headlineRows, type DetailedHeadline } from '../finance/detailedResult';
import { returnsLandBasis } from '../finance/supportedLand';
import { foldBudgetCredits } from '../finance/budgetCredits';
import { BY_RIGHT_LABEL, FILL_SCENARIO_LABEL, FILL_SCENARIO_TITLE, type CountLimitAction, type CountLimitLine } from '../api/countLimits';
import { financialsReasonText, FINANCIALS_NO_SESSION, landText, pct, readFlag, usd, type Financials, type FinancialsOptions, type FinancialsResult, type PlanLandValue } from '../api/planFinancials';
import {
  OM_AUDIENCES,
  OM_AUDIENCE_DETAIL, OM_SALE_AUDIENCE_DETAIL,
  OM_AUDIENCE_LABEL,
  type OmAudience,
} from '../om/audiences';
import type { OmDeckInput, OmDeckModel } from '../om/deckModel';
import type { OmImpressions } from '../om/omImpressions';
import { impressionEta, type ImpressionTiming } from '../om/omImpressionEta';
import { OmDeckPreviewModal, OmDeckThumb, useOmPreviewModel } from '../om/OmDeckPreview';

/** The land values as the pages receive them: still solving, or the answer (which may say why there is none). */
export type LandState = { status: 'loading' | 'done'; data: PlanLandValue | null } | null;
import { ProgressRing } from './ProgressRing';
import { programColumns, programRows } from './unitMixReconcile';
import { completeApartmentMix } from '../api/apartmentReconciliation';

/* ── header ────────────────────────────────────────────────────────────── */

/** The project header: product, Back to map, the parcel, the revision's state and the document package (audit db04c14:
 *  the header promises only what the app does; Generate OM returns when a complete memorandum is built). */
export const ProjectHeader: React.FC<{
  address: string;
  /** true: the plan on the sheet is a saved version; false: a draft; null: nothing drawn */
  saved: boolean | null;
  onBack?: () => void;
  onClose?: () => void;
  /** opens Documents: the exhibit and report package for the current revision */
  onGenerateOm: () => void;
  planStatus?: React.ReactNode;
  buildStamp?: string;
}> = ({ address, saved, onBack, onClose, onGenerateOm, buildStamp, planStatus }) => (
  <header className="flex flex-shrink-0 flex-wrap items-center gap-2 border-b border-gray-200 bg-white px-4 py-2 lg:flex-nowrap lg:gap-3" data-testid="project-header">
    <span className="whitespace-nowrap text-[17px] font-bold tracking-tight text-gray-900">Parcel Proforma</span>
    <span className="h-6 w-px flex-shrink-0 bg-gray-200" aria-hidden />
    <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-2 text-[15px]">
      {onBack && <>
        <button type="button" onClick={onBack} className="whitespace-nowrap text-gray-500 hover:text-gray-900" data-testid="project-back">← Back to map</button>
        <span className="text-gray-300" aria-hidden>/</span>
      </>}
      <span className="truncate font-medium text-gray-900" data-testid="project-address">{address}</span>
    </nav>
    <div className="ml-auto flex max-w-full flex-wrap items-center justify-end gap-2 lg:flex-shrink-0 lg:flex-nowrap">
      {buildStamp && <span className="hidden font-mono text-[10px] text-gray-300 xl:inline" title="Build (commit · UTC time)">{buildStamp}</span>}
      {planStatus}
      {saved != null && (
        <span className="rounded-md bg-gray-100 px-3 py-1 text-sm text-gray-700" data-testid="project-saved-state">{saved ? 'Saved' : 'Draft'}</span>
      )}
      <button type="button" onClick={onGenerateOm} data-testid="project-generate-om" title="The site plan, 3D image, exhibit set and report for this revision"
        className="whitespace-nowrap rounded-md bg-blue-600 px-3.5 py-1.5 text-sm font-semibold text-white hover:bg-blue-700">
        Open document package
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
      <div role="tablist" aria-label="Project" className="flex min-w-0 max-w-full gap-2 overflow-x-auto overflow-y-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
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
  /** which acreage that is: 'mapped' (the parcel polygon) or 'deeded' (the assessor's record) */
  acresBasis?: string | null;
  optionLabel: string;
  options: ProjectOption[];
  activeOptionId: string | null;
  pendingOptionId?: string | null;
  onOption?: (id: string) => void;
  /** e.g. "Draft revision" or "Saved revision", with the revision id in the title */
  revision: { label: string; id: string; saved: boolean } | null;
  /** homes and building SF against their limits, beside the acreage on every tab (owner, 12-01) */
  facts?: OverviewFact[];
  /** a rezoning scenario under test: its cap beside the by-right figures, labelled as a scenario */
  /** drawn: the plan on the sheet was compiled under the district; pending: it is being redrawn; lotsOnly: the district
   *  allows only lots, which the lot engine still draws under the current zoning */
  rezone?: { district: string; maxHomes: number; summary: string; status?: 'drawn' | 'pending' | 'lotsOnly' } | null;
  /** runs the action the count's limit line offers: the fill scenario (an override), or back to by right */
  onLimitAction?: ((action: CountLimitAction) => void) | undefined;
  /** a plan run is out: the action waits */
  limitBusy?: boolean;
}> = ({ address, zoning, acres, acresBasis, optionLabel, options, activeOptionId, pendingOptionId, onOption, revision, facts = [], rezone = null, onLimitAction, limitBusy = false }) => {
  const listedActive = options.some(o => o.id === activeOptionId) ? activeOptionId : null;
  const choosable = !!onOption && (options.length > 1 || (options.length === 1 && !listedActive));
  const limit = facts.find(f => f.limit)?.limit ?? null;
  return (
    <div className="flex flex-shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b border-gray-200 bg-white px-6 py-3" data-testid="project-context">
      <span className="text-xl font-semibold text-gray-900">{address}</span>
      <span className="h-6 w-px bg-gray-200" aria-hidden />
      <span className="text-[15px] text-gray-700">{[zoning, acres != null ? `${acres.toFixed(2)} acres · ${acresBasis ?? 'planner basis'}` : null].filter(Boolean).join(' · ')}</span>
      {rezone && (
        <span className="rounded-md border border-violet-300 bg-violet-50 px-2 py-0.5 text-[13px] font-semibold text-violet-900" title={rezone.summary} data-testid="project-rezone">
          Rezoning scenario · {rezone.district}: up to {Math.round(rezone.maxHomes).toLocaleString('en-US')} homes
          {rezone.status === 'drawn' && <span className="ml-1.5 font-normal" data-testid="project-rezone-status">· drawn and priced under {rezone.district}, not by right</span>}
          {rezone.status === 'pending' && <span className="ml-1.5 font-normal" data-testid="project-rezone-status">· redrawing under {rezone.district}…</span>}
          {rezone.status === 'lotsOnly' && <span className="ml-1.5 font-normal" data-testid="project-rezone-status">· {rezone.district} allows lots only; the lot plan is still drawn as zoned</span>}
        </span>
      )}
      {facts.map(f => {
        const over = f.pct != null && f.pct > 100;
        return (
          <span key={f.label} className="flex items-baseline gap-1 border-l border-gray-200 pl-4 text-[15px]" data-testid={`project-fact-${f.label.toLowerCase().replace(/[^a-z]+/g, '-')}`}
            title={[f.pct != null ? `${Math.round(f.pct)}% of the limit` : null, f.detail].filter(Boolean).join(' · ') || undefined}>
            <span className="text-gray-500">{f.label === 'Building SF' ? 'SF' : f.label}</span>
            <span className={`font-semibold tabular-nums ${over ? 'text-amber-700' : 'text-gray-900'}`}>{f.value}</span>
            <span className="text-gray-500">{f.max != null ? `/ ${f.max} max` : '· no max'}</span>
          </span>
        );
      })}
      <div className="ml-auto flex items-center gap-3" data-testid="project-revision">
        {choosable ? (
          <label className="relative">
            <span className="sr-only">Option on the sheet</span>
            <select value={pendingOptionId ?? listedActive ?? ''} onChange={e => onOption?.(e.target.value)} data-testid="project-option"
              className="min-w-[16rem] appearance-none rounded-md border border-gray-300 bg-white py-1.5 pl-3 pr-9 text-[15px] text-gray-900 hover:border-gray-400">
              {listedActive == null && <option value="">{optionLabel}</option>}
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
      {limit && (
        // its own row under the count, on every tab: the reason is read without hovering or scrolling (audit 12-10, 13a)
        <p className="flex basis-full flex-wrap items-center gap-x-3 gap-y-1 text-[14px] text-gray-800" data-testid="project-count-limit" data-binding={limit.binding}>
          <span>{limit.text}</span>
          {limit.action && onLimitAction && (
            <button type="button" disabled={limitBusy} onClick={() => onLimitAction(limit.action!)} data-testid="project-count-limit-action" data-action={limit.action}
              title={limit.action === 'fill-scenario' ? FILL_SCENARIO_TITLE : 'Draw the by-right plan again'}
              className={`rounded-md border px-2.5 py-0.5 text-[13px] font-medium disabled:opacity-60 ${limit.action === 'fill-scenario' ? 'border-amber-500 bg-white text-amber-800 hover:bg-amber-50' : 'border-gray-300 bg-white text-gray-800 hover:bg-gray-50'}`}>
              {limit.action === 'fill-scenario' ? FILL_SCENARIO_LABEL : BY_RIGHT_LABEL}
            </button>
          )}
        </p>
      )}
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
/** what the planner is doing (audit db04c14: a normal wait never reads as a blocked site): loading the zoning context,
 *  drawing, a real block, a failed solve, or a reference plan */
export interface PlanState { state: 'none' | 'context' | 'generating' | 'blocked' | 'failed' | 'reference'; reason?: string }

const PlanEmpty: React.FC<{ planState: PlanState; testid: string; className?: string }> = ({ planState, testid, className = 'h-72' }) => (
  <div className={`flex items-center justify-center rounded-lg border border-dashed border-gray-300 text-sm text-gray-500 ${className}`} data-testid={testid}>
    {planState.state === 'generating' ? <ProgressRing label="The planner is drawing the plan" typicalMs={15000} size={64} />
      : planState.state === 'context' ? <ProgressRing label={planState.reason ?? 'Loading the zoning context'} typicalMs={8000} size={64} />
      : planState.reason ?? 'No plan drawn yet.'}
  </div>
);

/** The financial figures the Overview shows: the proforma's own, or why there are none. */
const FinancialsSummary: React.FC<{ impact: ImpactState; land: LandState; assumptions: string; onPrice: () => void; detailed?: DetailedHeadline | null; detailedPending?: boolean; onOpenFinancials?: () => void }> = ({ impact, land, assumptions, onPrice, detailed = null, detailedPending = false, onOpenFinancials }) => {
  // one answer (audit db04c14): the detailed model the Financials tab runs, formatted as that tab formats it
  if (detailed) {
    return (
      <>
        <span className="mb-1 inline-block rounded-md border border-emerald-200 bg-emerald-50 px-3 py-1 text-[13px] font-semibold text-emerald-800" data-testid="overview-fin-source">Detailed model · {detailed.caseName} · the same figures as Financials</span>
        {returnsLandBasis(detailed.land) && <span className="mb-1 ml-2 inline-block rounded-md border border-gray-300 px-3 py-1 text-[13px] font-semibold text-gray-900" data-testid="overview-fin-land-basis">Returns {returnsLandBasis(detailed.land)}</span>}
        <span className="mb-3 ml-2 inline-block rounded-md border border-gray-300 px-3 py-1 text-[13px] text-gray-800" data-testid="overview-assumptions">{assumptions}</span>
        <ul className="divide-y divide-gray-100">
          {headlineRows(detailed).map(r => (
            <li key={r.key} className="flex justify-between gap-3 py-2 text-[15px]" data-testid={`overview-fin-${r.key}`}><span className="text-gray-800">{r.label}</span><span className="text-right tabular-nums text-gray-900">{r.current}</span></li>
          ))}
        </ul>
        {onOpenFinancials && <button type="button" onClick={onOpenFinancials} className="mt-2 text-[13px] font-medium text-blue-700 hover:underline" data-testid="overview-fin-reconcile">How this differs from the engine's preliminary estimate →</button>}
      </>
    );
  }
  if (impact.status !== 'done') {
    return impact.status === 'loading' ? <ProgressRing label="Pricing the plan" typicalMs={4000} size={56} className="py-3" />
      : impact.status === 'unavailable' ? <p className="text-sm text-gray-600">{impact.reason === FINANCIALS_NO_SESSION || impact.reason === 'sign_in_required' ? FINANCIALS_NO_SESSION : `No proforma for this plan: ${financialsReasonText(impact.reason)}`}</p>
      : impact.status === 'error' ? <p className="text-sm text-red-700">The proforma could not be fetched.</p>
      : impact.status === 'none' ? <p className="text-sm text-gray-500">No plan to price yet.</p>
      : <button type="button" onClick={onPrice} className="rounded-md border border-gray-300 bg-white px-3 py-1.5 text-sm hover:bg-gray-50" data-testid="overview-price">Price this plan</button>;
  }
  const lv = land?.status === 'done' && land.data?.available ? land.data : null;
  const solving = land?.status === 'loading';
  const sup = landText(lv?.supported), down = landText(lv?.downside);
  const rows = impactRows(impact.result, null).filter(r => r.key !== 'land').map((r): { key: string; label: string; current: string; note: string | null } => ({ key: r.key, label: r.label, current: r.current, note: r.note ?? null }));
  rows.push(
    { key: 'land', label: 'Supported land price', current: solving ? 'Solving…' : lv ? sup.value : 'Not modeled', note: sup.note ?? lv?.basis ?? null },
    { key: 'downside', label: 'Downside land value', current: solving ? 'Solving…' : lv ? down.value : '—', note: down.note ?? (lv?.downside?.exit_cap != null ? `at a ${pct(lv.downside.exit_cap, 2)} exit cap` : null) },
  );
  if (lv?.last_sale) rows.unshift({ key: 'sale', label: `Last sale${lv.last_sale.date ? ` (${lv.last_sale.date.slice(0, 4)})` : ''}`, current: usd(lv.last_sale.price, true), note: 'the parcel\'s last recorded sale' });
  return (
    <>
      <span className="mb-1 inline-block rounded-md border border-amber-200 bg-amber-50 px-3 py-1 text-[13px] font-semibold text-amber-900" data-testid="overview-fin-source">{detailedPending ? 'Preliminary estimate · the detailed model is running' : 'Preliminary estimate (annual screen)'}</span>
      {returnsLandBasis(impact.result.uses?.land) && <span className="mb-1 ml-2 inline-block rounded-md border border-gray-300 px-3 py-1 text-[13px] font-semibold text-gray-900" data-testid="overview-fin-land-basis">Returns {returnsLandBasis(impact.result.uses?.land)}</span>}
      <span className="mb-3 ml-2 inline-block rounded-md border border-gray-300 px-3 py-1 text-[14px] text-gray-800" data-testid="overview-assumptions">{assumptions}</span>
      <ul className="divide-y divide-gray-100">
        {rows.map(r => (
          <li key={r.key} className="flex justify-between gap-3 py-2 text-[15px]" data-testid={`overview-fin-${r.key}`}>
            <span className="text-gray-800">{r.label}</span>
            <span className={`text-right tabular-nums ${r.current === 'Not modeled' || r.current === 'Solving…' ? 'text-gray-500' : 'text-gray-900'}`} title={r.note ?? undefined}>{r.current}{(r.key === 'land' || r.key === 'downside') && r.note && r.current === '$0' ? <span className="block text-[11px] text-amber-800">{r.note}</span> : null}</span>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-[13px] text-gray-500">{impact.result.model ?? 'Proforma'} · figures from the plan on the sheet</p>
    </>
  );
};

/* ── Overview ──────────────────────────────────────────────────────────── */

/** The Overview plan box's width to height at the two-column layout: the plan is cropped to this shape so it fills the box */
export const OVERVIEW_PLAN_ASPECT = 1.6;

/** One figure of the plan against its limit; max null when the zoning sets none (the detail says so). */
export interface OverviewFact {
  label: string; value: string; max: string | null; maxLabel?: string; pct: number | null; detail: string | null;
  /** the home count only: what limits it and what that costs, said under the count on the project header (owner, 12-10) */
  limit?: CountLimitLine | null;
}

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
  land?: LandState;
  assumptions: string;
  renders: { massing: boolean; finalRender: boolean; still: StillState; onRetry?: () => void };
  onGo: (t: ProjectTab) => void;
  onPrice: () => void;
  /** the detailed model's answer, once ready (audit db04c14) */
  detailed?: DetailedHeadline | null;
  detailedPending?: boolean;
}> = ({ address, planSvg, headline, planState, facts = [], findings, impact, land = null, assumptions, renders, onGo, onPrice, detailed = null, detailedPending = false }) => {
  const shown = [...findings].sort(bySeverity);
  return (
    <Page tab="overview">
      {/* the plan and the render side by side, as large as the page allows (owner, 12-01: "see the site plan and render
          better"); the checks and the figures beneath */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Card title="Site Planner" action={{ label: 'Open planner', onClick: () => onGo('planner'), testid: 'overview-open-planner' }} testid="overview-plan">
          {facts.length > 0 && <FactsBanner facts={facts} />}
          {planSvg ? <Img svg={planSvg} alt={`Site plan, ${address}`} testid="overview-plan-image" className="h-[560px] bg-[#f3f1ea]" /> : <PlanEmpty planState={planState} testid="overview-plan-empty" className="h-[560px]" />}
          {/* the one-line summary only when the figures strip is not there to say it (owner, 12-01: no repeat) */}
          {headline && facts.length === 0 && <p className="mt-3 text-[15px] text-gray-900" data-testid="overview-headline">{headline}</p>}
          {planState.state !== 'none' && planState.state !== 'generating' && planState.reason && planSvg && <p className="mt-1 text-xs text-amber-800">{planState.reason}</p>}
        </Card>
        <Card title="Renders" action={{ label: 'Open render workspace', onClick: () => onGo('renders'), testid: 'overview-open-renders' }} testid="overview-renders">
          <div className="relative h-[618px] overflow-hidden rounded-lg bg-gray-100" data-testid="overview-render-thumb">
            {renders.still.status === 'done'
              ? <img src={renders.still.src} alt="Massing preview, hero view" className="h-full w-full object-cover" />
              : <div className="flex h-full items-center justify-center text-sm text-gray-500" data-testid="overview-render-state" data-state={renders.still.status}>
                  {renders.still.status === 'loading' || (renders.still.status === 'idle' && renders.massing)
                    ? <ProgressRing label="Drawing the massing" typicalMs={9000} size={64} />
                    : renders.still.status === 'error'
                      ? <span className="flex flex-col items-center gap-2 text-center">
                          <span>The massing preview could not be drawn in this browser just now.</span>
                          {renders.onRetry && <button type="button" className="rounded-md border border-gray-300 bg-white px-3 py-1.5 text-[13px] text-gray-800 hover:bg-gray-50" data-testid="overview-render-retry" onClick={renders.onRetry}>Try again</button>}
                        </span>
                      : renders.massing ? 'Massing preview' : 'No building drawn'}
                </div>}
            <div className="absolute bottom-3 left-3 rounded-md bg-white/90 px-3 py-1.5 shadow-sm">
              <p className="text-[14px] font-semibold text-gray-900">{renders.massing ? 'Massing preview' : 'No building to preview'}</p>
              <p className="text-[12px] text-gray-600">{renders.finalRender ? 'A saved render belongs to this revision.' : 'Final rendering pending'}</p>
            </div>
          </div>
        </Card>
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card title="Code Compliance" action={{ label: 'View checks', onClick: () => onGo('compliance'), testid: 'overview-open-compliance' }} testid="overview-compliance">
          <ul className="divide-y divide-gray-100 border-t border-gray-200">
            {shown.map(f => (
              <li key={f.key} className="flex items-center justify-between gap-2 py-2.5 text-[15px]"><span className="text-gray-900">{f.label}</span><StatusChip status={f.status} /></li>
            ))}
          </ul>
          <p className="mt-2 text-[12px] text-gray-500">Concept checks, not an approval.</p>
        </Card>
        <Card title="Financials" action={{ label: 'Open pro forma', onClick: () => onGo('financials'), testid: 'overview-open-financials' }} testid="overview-financials">
          <FinancialsSummary impact={impact} land={land} assumptions={assumptions} onPrice={onPrice} detailed={detailed} detailedPending={detailedPending} onOpenFinancials={() => onGo('financials')} />
        </Card>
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

const MIX_ORDER = ['studio', '1br', '2br', '3br', '4br'];
const USES_ORDER: Array<[string, string]> = [
  ['land', 'Land'], ['sitework', 'Sitework'], ['building', 'Hard cost'], ['vertical', 'Vertical'], ['soft_costs', 'Soft costs'], ['city_fees', 'City fees'], ['developer_fee', 'Developer fee'],
  ['financing_fee', 'Financing fee'], ['interest_reserve', 'Interest reserve'], ['operating_deficit', 'Operating deficit'],
];
const FLAG_KINDS: Array<[ReturnType<typeof readFlag>['kind'], string]> = [['gap', 'Not modelled or missing'], ['proxy', 'Chosen values'], ['caveat', 'Caveats'], ['market', 'Market figures'], ['basis', 'Basis']];

/** Label / value rows in the page's table style. */
const Rows: React.FC<{ rows: Array<[string, string, boolean?]>; testid?: string }> = ({ rows, testid }) => (
  <dl className="divide-y divide-gray-200 border-t border-gray-200 text-[15px]" data-testid={testid}>
    {rows.map(([label, value, strong]) => (
      <div key={label} className={`flex justify-between gap-3 py-2 ${strong ? 'font-semibold text-gray-900' : ''}`}><dt className="text-gray-800">{label}</dt><dd className="tabular-nums text-gray-900">{value}</dd></div>
    ))}
  </dl>
);

export const FinancialsPage: React.FC<{
  state: { status: 'idle' | 'loading' | 'done' | 'error'; data: Financials | null; error?: string | null };
  /** supported land price, downside land value and the last sale (fn_plan_land_value_app) */
  land?: LandState;
  options: FinancialsOptions;
  onOptions: (o: FinancialsOptions) => void;
  onRun: () => void;
  drawnUnits: number | null;
  drawnMix: Record<string, number> | null;
  /** what the floor plates draw, by unit type, where they draw other than the plan */
  platesMix?: Record<string, number> | null;
  planLine: string | null;
  openCheck: string | null;
  /** the existing Financials panel: shown while there is no proforma (its loading, error and unavailable states) */
  panel: React.ReactNode;
  /** the plan-type comparison (frontier), unchanged */
  frontier: React.ReactNode;
  onViewCheck: () => void;
  /** a completed design is on the sheet: without one the page offers Site Planner and nothing priced */
  hasPlan?: boolean;
  /** the design behind the page (design-first rule, 12-01): none yet, the planner drawing it, or completed */
  designState?: 'none' | 'drawing' | 'incomplete' | 'ready';
  /** what the design's takeoff lacks for its product, when it is incomplete */
  takeoffMissing?: string[];
  onDrawPlan?: () => void;
}> = ({ state, land = null, hasPlan = true, designState, takeoffMissing = [], onDrawPlan, options, onOptions, onRun, drawnUnits, drawnMix, platesMix = null, planLine, openCheck, panel, frontier, onViewCheck }) => {
  const [tab, setTab] = useState<FinTab>('summary');
  const f: FinancialsResult | null = state.status === 'done' && state.data && state.data.available ? state.data : null;
  const yoc = f?.yield_and_coverage?.stabilized_yield_on_cost;
  // the engine returns the cases in its own order (Bear, Base, Bull): the base case is found by name and leads
  const base = f?.scenarios?.find(c => /base/i.test(c.case)) ?? f?.scenarios?.[0] ?? null;
  const others = (f?.scenarios ?? []).filter(c => c !== base);
  const money = (v: number | null | undefined) => usd(v, true);
  const cap = (s: string) => `${s[0]?.toUpperCase() ?? ''}${s.slice(1)}`;
  const financed = f ? (f.unit_program?.units ?? f.units ?? null) : null;
  const columns = completeApartmentMix(drawnMix, drawnUnits) ? programColumns(drawnMix, platesMix, financed) : null;
  // no budget line shows a negative cost: credits fold into the line they credit; one that credits nothing is a caveat
  const shownBudget = foldBudgetCredits(f?.budget);
  const flags = [...(f?.flags ?? []), ...shownBudget.issues.map(issue => `caveat: budget · ${issue}`)].map(readFlag);
  const lv = land?.status === 'done' && land.data?.available ? land.data : null;
  const solving = !!f && land?.status === 'loading';
  const sup = landText(lv?.supported), down = landText(lv?.downside);
  const controls = (
    <div className="flex flex-wrap items-center gap-4 text-[14px] text-gray-800" data-testid="financials-page-options">
      <label className="flex items-center gap-2">Hold
        <select value={options.hold_years ?? 5} onChange={e => onOptions({ ...options, hold_years: Number(e.target.value) })} className="rounded-md border border-gray-300 px-2 py-1" data-testid="financials-page-hold">
          {[3, 5, 7, 10, 15].map(y => <option key={y} value={y}>{y} years{y === 5 ? ' (baseline)' : ''}</option>)}
        </select>
      </label>
      <label className="flex items-center gap-2"><input type="checkbox" checked={options.refinance !== false} onChange={e => onOptions({ ...options, refinance: e.target.checked })} />Refinance</label>
      <label className="flex items-center gap-2"><input type="checkbox" checked={options.use_market_stats !== false} onChange={e => onOptions({ ...options, use_market_stats: e.target.checked })} />Market figures (cap rate, occupancy)</label>
      <button type="button" onClick={onRun} disabled={state.status === 'loading'} className="ml-auto rounded-md border border-gray-300 bg-white px-3 py-1.5 hover:bg-gray-50 disabled:opacity-50" data-testid="financials-page-run">{state.status === 'loading' ? 'Pricing…' : 'Price again'}</button>
    </div>
  );
  return (
    <Page tab="financials">
      <div className="flex flex-wrap items-end gap-x-10 gap-y-3 px-1">
        <div className="flex items-center gap-5">
          <h1 className="text-[40px] font-semibold tracking-tight text-gray-900">Financials</h1>
          <span className="rounded-md border border-gray-300 px-3 py-1 text-[15px] text-gray-800" data-testid="financials-assumptions">{assumptionsLabel(options)}</span>
        </div>
        {hasPlan && <dl className="ml-auto flex divide-x divide-gray-200" data-testid="financials-headline-figures">
          {([
            // a missing sale is said only once the lookup has answered; until then it reads as pending (audit db04c14)
            [lv?.last_sale ? `Last sale${lv.last_sale.date ? ` (${lv.last_sale.date.slice(0, 4)})` : ''}` : 'Last sale', lv?.last_sale ? usd(lv.last_sale.price, true) : land?.status === 'done' ? 'None on file' : 'Looking up…',
              lv?.last_sale ? 'The parcel\'s last recorded sale. No asking price is on file.' : land?.status === 'done' ? 'No recorded sale or asking price is on file for this parcel.' : 'Looking up the parcel\'s sale record…', null],
            ['Supported land price', !f ? '—' : solving ? '…' : lv ? sup.value : 'Not modeled', lv?.basis ?? null, sup.note],
            ['Downside land value', !f ? '—' : solving ? '…' : lv ? down.value : '—', lv?.downside?.exit_cap != null ? `The same solve at the Bear case's ${pct(lv.downside.exit_cap, 2)} exit cap.` : null, down.note],
          ] as Array<[string, string, string | null, string | null]>).map(([label, value, title, note]) => (
            <div key={label} className="px-8 first:pl-0" title={title ?? undefined} data-testid={`financials-headline-${label.toLowerCase().startsWith('last sale') ? 'sale' : label.toLowerCase().replace(/[^a-z]+/g, '-')}`}>
              <dt className="text-[15px] text-gray-700">{label}</dt>
              <dd className={`text-[30px] font-semibold tabular-nums ${value === 'Not modeled' || value === '—' || value === '…' || value === 'Looking up…' || value === 'None on file' ? 'text-gray-400' : 'text-gray-900'}`}>{value}</dd>
              {note && <dd className="text-[12px] text-amber-800">{note}</dd>}
            </div>
          ))}
        </dl>}
      </div>
      {hasPlan && <div role="tablist" aria-label="Financials" className="flex gap-2 border-b border-gray-200">
        {FIN_TABS.map(([k, label]) => (
          <button key={k} role="tab" type="button" aria-selected={tab === k} onClick={() => setTab(k)} data-testid={`financials-tab-${k}`}
            className={`-mb-px border-b-[3px] px-5 py-2.5 text-[16px] ${tab === k ? 'border-blue-600 font-semibold text-blue-700' : 'border-transparent text-gray-700 hover:text-gray-900'}`}>{label}</button>
        ))}
      </div>}
      {!hasPlan && (
        // design-first (owner, 12-01): no completed site plan, no economics, no alternate totals, no fallback proforma
        <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-blue-200 bg-blue-50 px-5 py-4" data-testid="financials-draw-plan" data-design={designState ?? 'none'}>
          <div>
            <p className="text-[16px] font-semibold text-gray-900">{designState === 'drawing' ? 'The planner is drawing this design' : designState === 'incomplete' ? 'This design cannot be priced yet' : 'No completed site plan to price'}</p>
            <p className="text-[14px] text-gray-700">
              {designState === 'drawing'
                ? 'Financials price the design when it finishes. No figures from an earlier plan or a density assumption are shown meanwhile.'
                : designState === 'incomplete'
                ? `Its takeoff is missing ${takeoffMissing.join(', ')}. Missing quantities are not priced as zero or filled with assumed figures; redraw or complete the design in the Site Planner.`
                : 'Underwriting prices the site design the planner draws. Design the site, or open a saved design, and its budget, cash flow, waterfall and returns appear here.'}
            </p>
          </div>
          {designState !== 'drawing' && onDrawPlan && (
            <button type="button" onClick={onDrawPlan} className="rounded-lg bg-blue-600 px-4 py-2 text-[15px] font-semibold text-white hover:bg-blue-700" data-testid="financials-draw-plan-button">Open Site Planner</button>
          )}
        </section>
      )}
      {!hasPlan ? null : !f ? (
        <section className="rounded-xl border border-gray-200 bg-white" data-testid="financials-full">{panel}<div className="px-3 pb-3">{frontier}</div></section>
      ) : tab === 'summary' ? (
        <>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,2.1fr)_minmax(0,1fr)]">
            <Card title="Scenario comparison" testid="financials-scenario-table">
              {returnsLandBasis(f.uses?.land) && <p className="mb-2 text-[14px] font-semibold text-gray-900" data-testid="financials-page-land-basis">Returns {returnsLandBasis(f.uses?.land)}</p>}
              <T head={['Metric', base ? `${cap(base.case)} case` : 'Base case', ...others.map(s => `${cap(s.case)} case`)]}
                rows={[
                  ['Total development cost', money(f.uses?.total_uses), ...others.map(() => '—')],
                  ['Peak equity', money(f.sources?.equity), ...others.map(() => '—')],
                  ['Stabilized NOI', money(f.revenue?.stabilized_noi), ...others.map(() => '—')],
                  ['Yield on cost', pct(yoc, 2), ...others.map(() => '—')],
                  ['Exit cap rate', pct(base?.exit_cap, 2), ...others.map(s => pct(s.exit_cap, 2))],
                  ['Sale value', money(base?.sale_value ?? f.revenue?.sale_value), ...others.map(s => money(s.sale_value))],
                  ['Profit', money(base?.profit ?? f.returns?.profit), ...others.map(s => money(s.profit))],
                  ['IRR', pct(base?.irr_annual ?? f.returns?.irr_annual), ...others.map(s => pct(s.irr_annual))],
                  ['Supported land price', solving ? '…' : lv ? sup.value : '—', ...others.map(s => (/bear/i.test(s.case) ? (solving ? '…' : lv ? down.value : '—') : '—'))],
                  ['Equity multiple', base?.equity_multiple != null ? `${base.equity_multiple.toFixed(2)}×` : f.returns?.equity_multiple != null ? `${f.returns.equity_multiple.toFixed(2)}×` : '—', ...others.map(s => (s.equity_multiple != null ? `${s.equity_multiple.toFixed(2)}×` : '—'))],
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
                {financed != null && drawnUnits != null && Math.round(financed) !== Math.round(drawnUnits) && (
                  <p className="mt-1 text-[13px] text-gray-600" data-testid="financials-page-units">Financed {financed} units against {drawnUnits} drawn: the proforma sizes the mix to the market.</p>
                )}
                {openCheck && <button type="button" onClick={onViewCheck} className="mt-2 rounded-md bg-amber-100 px-2.5 py-1 text-[14px] text-amber-900 hover:bg-amber-200" data-testid="financials-open-check">{openCheck}</button>}
              </div>
            </Card>
          </div>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Card title="Returns" testid="financials-page-returns">
              <Rows rows={[
                ['Profit', usd(f.returns?.profit)], ['Margin on cost', pct(f.returns?.margin_on_cost)], [`${f.revenue?.hold_years ?? options.hold_years ?? 5}-year IRR`, pct(f.returns?.irr_annual)],
                ['Equity multiple', f.returns?.equity_multiple != null ? `${f.returns.equity_multiple.toFixed(2)}×` : '—'],
                ...(f.waterfall?.lp ? [['LP IRR / multiple', `${pct(f.waterfall.lp.irr_annual)} / ${f.waterfall.lp.equity_multiple?.toFixed(2) ?? '—'}×`] as [string, string]] : []),
              ]} />
            </Card>
            <Card title="Yield and coverage" testid="financials-page-yield">
              <Rows rows={[
                ['Stabilized yield on cost', pct(yoc, 2), true], ['Development spread', pct(f.yield_and_coverage?.development_spread, 2)],
                ['Value to cost', f.yield_and_coverage?.value_to_cost != null ? `${f.yield_and_coverage.value_to_cost.toFixed(2)}× (target ${f.yield_and_coverage.target_value_to_cost?.toFixed(2) ?? '—'}×)` : '—'],
                ['Debt yield', pct(f.yield_and_coverage?.debt_yield, 2)], ['DSCR, interest only', f.yield_and_coverage?.dscr_interest_only?.toFixed(2) ?? '—'],
              ]} />
            </Card>
          </div>
        </>
      ) : tab === 'cashflow' ? (
        <>
          <Card title="Cash flow by year" testid="financials-cashflow">
            {f.by_year?.length
              ? <T head={['Year', 'Costs', 'Revenue', 'Equity cash flow']} rows={f.by_year.map(y => [String(y.year), money(y.costs), money(y.revenue), money(y.equity_cash_flow)])} />
              : <p className="text-sm text-gray-500">The proforma returned no year-by-year detail for this plan.</p>}
          </Card>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Card title="Lease-up and exit" testid="financials-page-revenue">
              <Rows rows={[
                ...(f.revenue?.lease_up_months != null ? [['Lease-up', `${f.revenue.lease_up_months} months`] as [string, string]] : []),
                ...(f.revenue?.concessions != null ? [['Concessions', usd(f.revenue.concessions)] as [string, string]] : []),
                ['Stabilized NOI', usd(f.revenue?.stabilized_noi)], ['Exit NOI', usd(f.revenue?.exit_noi)],
                [`Sale value (year ${f.revenue?.hold_years ?? options.hold_years ?? 5})`, usd(f.revenue?.sale_value)],
                ['Net proceeds and income', usd(f.revenue?.net_proceeds_and_income), true],
              ]} />
            </Card>
            <Card title={f.refinance ? `Refinance (month ${f.refinance.month ?? '—'})` : 'Refinance'} testid="financials-page-refinance">
              {f.refinance ? <Rows rows={[
                ['Value', usd(f.refinance.value)], ['Loan', usd(f.refinance.loan)], ['Rate', pct(f.refinance.rate, 2)], ['DSCR', f.refinance.dscr?.toFixed(2) ?? '—'],
                ['Cash out (negative: equity in)', usd(f.refinance.cash_out), true],
              ]} /> : <p className="text-sm text-gray-500">No refinance in this run.</p>}
            </Card>
          </div>
          {f.operations && (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <Card title="Revenue, stabilized year" testid="financials-page-ops-revenue">
                <Rows rows={[...(f.operations.revenue ?? []).map(l => [l.line, usd(l.amount)] as [string, string]), ['Effective gross income', usd(f.operations.egi), true]]} />
              </Card>
              <Card title="Expenses, stabilized year" testid="financials-page-ops-expenses">
                <Rows rows={[...(f.operations.expenses ?? []).map(l => [l.line, usd(l.amount)] as [string, string]), ['Total expenses', usd(f.operations.total_expenses), true], [`NOI (margin ${pct(f.operations.noi_margin)})`, usd(f.operations.noi), true]]} />
              </Card>
            </div>
          )}
        </>
      ) : tab === 'sources' ? (
        <>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Card title="Uses" testid="financials-su-uses">
              <Rows rows={[...USES_ORDER.filter(([k]) => f.uses?.[k] != null).map(([k, label]) => [label, usd(f.uses?.[k])] as [string, string]), ['Total', usd(f.uses?.total_uses), true],
                ...(f.uses?.per_unit ? [['Per unit financed', usd(f.uses.per_unit)] as [string, string]] : []),
                ...(f.uses?.interest_paid_from_operations != null ? [['Interest paid from operations (outside the total)', usd(f.uses.interest_paid_from_operations)] as [string, string]] : [])]} />
            </Card>
            <div className="space-y-4">
              <Card title="Sources" testid="financials-su-sources">
                <Rows rows={[['Equity', usd(f.sources?.equity)], ['Senior debt (peak)', usd(f.sources?.senior_debt_peak)], ['Debt share of cost', pct(f.sources?.debt_share_of_cost)], ['All-in rate', pct(f.sources?.all_in_rate, 2)]]} />
              </Card>
              {f.waterfall && (
                <Card title="Waterfall" testid="financials-page-waterfall">
                  <Rows rows={[
                    ...(f.waterfall.lp ? [['LP equity', usd(f.waterfall.lp.equity)], ['LP profit', usd(f.waterfall.lp.profit)], ['LP IRR / multiple', `${pct(f.waterfall.lp.irr_annual)} / ${f.waterfall.lp.equity_multiple?.toFixed(2) ?? '—'}×`]] as Array<[string, string]> : []),
                    ...(f.waterfall.gp_promote != null ? [['GP promote', usd(f.waterfall.gp_promote)] as [string, string]] : []),
                    ...(f.waterfall.developer_fee_in_budget != null ? [['Developer fee in the budget', usd(f.waterfall.developer_fee_in_budget)] as [string, string]] : []),
                    ...(f.waterfall.total_to_gp != null ? [['To GP (incl. fee)', usd(f.waterfall.total_to_gp), true] as [string, string, boolean]] : []),
                  ]} />
                </Card>
              )}
            </div>
          </div>
          {!!shownBudget.lines.length && (
            <Card title="Construction & sitework budget" testid="financials-page-budget">
              <T head={['Line', 'Quantity', 'Rate', 'Amount']} rows={shownBudget.lines.map(b => [b.note ? `${b.line}. ${b.note}` : b.line, b.qty != null ? `${Math.round(b.qty).toLocaleString()} ${b.qty_unit ?? ''}` : '—', b.rate != null ? (b.rate > 0 && b.rate < 1 ? pct(b.rate, 2) : usd(b.rate)) : '—', usd(b.amount)])} />
            </Card>
          )}
        </>
      ) : tab === 'sensitivity' ? (
        <div className="space-y-4">
          <Card title="Exit sensitivity" testid="financials-sensitivity">
            {f.scenarios?.length
              ? <T head={['Case', 'Exit cap', 'Sale value', 'Per unit', 'Profit', 'IRR', 'Multiple']} rows={[...(base ? [base] : []), ...others].map(s => [`${cap(s.case)} case`, pct(s.exit_cap, 2), money(s.sale_value), money(s.value_per_unit), money(s.profit), pct(s.irr_annual), s.equity_multiple != null ? `${s.equity_multiple.toFixed(2)}×` : '—'])} />
              : <p className="text-sm text-gray-500">The proforma returned no exit scenarios for this plan.</p>}
          </Card>
          <section className="rounded-xl border border-gray-200 bg-white p-3">{frontier}</section>
        </div>
      ) : (
        <div className="space-y-4" data-testid="financials-page-assumptions">
          <section className="rounded-xl border border-gray-200 bg-white px-5 py-3">{controls}</section>
          <Card title={`Market comps${f.unit_program?.n_comps ? ` · rents from ${f.unit_program.n_comps} comps` : ''}`} testid="financials-page-comps">
            {f.unit_program?.by_type?.length
              ? <>
                <T head={['Type', 'Units financed', ...(columns ? ['In the plan'] : []), ...(columns?.platesMix ? ['Plates draw'] : []), 'Share', 'Net SF', 'Rent / month']}
                  rows={programRows(f.unit_program.by_type, columns, financed).slice().sort((x, y) => MIX_ORDER.indexOf(x.unit_type) - MIX_ORDER.indexOf(y.unit_type)).map(t => [t.unit_type, String(t.units ?? '—'), ...(columns ? [String(columns.planMix[t.unit_type] ?? 0)] : []), ...(columns?.platesMix ? [String(columns.platesMix[t.unit_type] ?? 0)] : []), pct(t.share, 0), t.net_sf != null ? String(t.net_sf) : '—', usd(t.rent_month)])
                    .concat(columns ? [['Total', String(financed ?? '—'), String(columns.planTotal), ...(columns.platesTotal != null ? [String(columns.platesTotal)] : []), '', '', '']] : [])} />
                {columns?.note && <p className="mt-1 text-[13px] text-gray-600" data-testid="financials-page-program-columns">{columns.note}</p>}
              </>
              : <p className="text-sm text-gray-500">The proforma did not report rents by unit type for this plan.</p>}
          </Card>
          {flags.length > 0 && (
            <Card title={`What stands behind these figures (${flags.length})`} testid="financials-page-flags">
              <div className="grid grid-cols-1 gap-4 text-[14px] lg:grid-cols-2">
                {FLAG_KINDS.map(([kind, label]) => {
                  const list = flags.filter(x => x.kind === kind);
                  return list.length ? (
                    <div key={kind} data-flag-kind={kind}>
                      <div className="font-semibold text-gray-900">{label}</div>
                      <ul className="mt-1 list-disc space-y-0.5 pl-5 text-gray-700">{list.map(x => <li key={x.text}>{x.text}</li>)}</ul>
                    </div>
                  ) : null;
                })}
              </div>
            </Card>
          )}
          <section className="rounded-xl border border-gray-200 bg-white p-3">{frontier}</section>
        </div>
      )}
    </Page>
  );
};

/* ── Documents ─────────────────────────────────────────────────────────── */

export type PackageStatus = 'included' | 'pending' | 'missing' | 'partial';
export interface PackagePart {
  key: string; label: string; status: PackageStatus; detail: string;
  /** Still being made (the renderings, owner 12-04: "a progress bar that shows how far along they are in the 'included'
   *  box"): shown in the status box until it is done. `total` 0 means how far along is not known yet. */
  progress?: { done: number; total: number; label: string } | null;
}
const PART_CLASS: Record<PackageStatus, string> = {
  partial: 'bg-amber-50 text-amber-800',
  included: 'bg-emerald-50 text-emerald-800',
  pending: 'bg-amber-100 text-amber-900',
  missing: 'bg-gray-100 text-gray-700',
};

const OmImpressionEta: React.FC<{ timing: ImpressionTiming }> = ({ timing }) => {
  const [now, setNow] = useState(() => performance.now());
  useEffect(() => {
    const tick = window.setInterval(() => setNow(performance.now()), 5_000);
    return () => window.clearInterval(tick);
  }, []);
  const label = impressionEta(timing, now);
  return label ? <span className="whitespace-nowrap font-medium text-gray-700 tabular-nums" data-testid="documents-om-ai-eta">{label}</span> : null;
};

/**
 * The deck's optional AI impressions: the user asks for them here, sees how many there are, and chooses whether the
 * deck uses them. Nothing is sent to the image model until the button is pressed.
 */
const OmImpressionsPanel: React.FC<Pick<OmImpressions, 'state' | 'use' | 'setUse' | 'make'> & { disabled?: boolean }> = ({ state, use, setUse, make, disabled = false }) => {
  const working = state.status === 'working';
  const pictures = (n: number) => `${n} ${n === 1 ? 'AI impression' : 'AI impressions'}`;
  return (
    <div className="mt-3 rounded-lg border border-gray-200 bg-gray-50 p-3" data-testid="documents-om-ai" data-status={state.status}>
      <p className="text-[13px] font-medium text-gray-900">AI impressions <span className="font-normal text-gray-500">· optional</span></p>
      <p className="mt-1 text-xs text-gray-600">
        An image model repaints the deck’s model views as photographs. The layout stays the plan’s; materials, planting, sky and
        surroundings are illustrative. The deck discloses the use of AI imagery in its disclaimer.
      </p>
      {state.waiting > 0 && !working && (
        <p className="mt-1 text-xs text-gray-800" data-testid="documents-om-ai-cost">
          {state.made === 0 ? 'Make one image first, then review it before sending the rest.' : `${state.waiting} model ${state.waiting === 1 ? 'view remains' : 'views remain'}.`} Each image takes about a minute and is billed separately.
        </p>
      )}
      {state.made > 0 && (
        <label className="mt-2 flex items-center gap-2 text-[13px] text-gray-800">
          <input type="checkbox" checked={use} onChange={e => setUse(e.target.checked)} data-testid="documents-om-ai-use" />
          Use the {pictures(state.made)} in the deck
        </label>
      )}
      {working && (
        <div className="mt-2 text-[13px] text-gray-700">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3">
            <span role="status" data-testid="documents-om-ai-progress">
              Painting {pictures(state.asked)}: {state.finished} of {state.asked} done.
            </span>
            {state.timing && <OmImpressionEta timing={state.timing} />}
          </div>
          <p className="mt-0.5 text-xs text-gray-500">Keep this page open.</p>
        </div>
      )}
      {state.message && !working && (
        <p className="mt-2 rounded border border-amber-200 bg-amber-50 px-2 py-1 text-xs text-amber-900" data-testid="documents-om-ai-message">{state.message}</p>
      )}
      {!working && state.waiting === 0 && state.made === 0 && (
        <p className="mt-2 text-xs text-gray-500" data-testid="documents-om-ai-waiting">Available once this plan’s model views have been taken.</p>
      )}
      {(working || state.waiting > 0) && (
        <button
          type="button"
          disabled={working || disabled}
          onClick={() => make(state.made > 0 ? 'remaining' : 'one')}
          data-testid="documents-om-ai-make"
          className="mt-2 w-full rounded-md border border-gray-300 bg-white py-1.5 text-[13px] text-gray-900 hover:bg-gray-100 disabled:opacity-40"
        >
          {working ? 'Painting…' : state.made > 0 ? `Make the other ${state.waiting}` : 'Make 1 AI impression'}
        </button>
      )}
    </div>
  );
};

/** The Excel workbook as Documents offers it. */
export interface DocumentsWorkbook {
  /** what the file is, for this plan and case */
  detail: string;
  /** why it cannot be downloaded yet; null when it can */
  blocked: string | null;
  /** writes and downloads the workbook */
  run: () => Promise<void>;
  /** opens the current release when this tab's is gone, keeping the plan */
  onNewRelease?: (() => void) | undefined;
}

/** The workbook's row in Exports: a download, not a sheet to open, so it shows its own progress and any failure. */
const WorkbookRow: React.FC<{ workbook: DocumentsWorkbook }> = ({ workbook }) => {
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [failure, setFailure] = useState<WorkbookFailure | null>(null);
  const why = workbook.blocked;
  async function run() {
    if (busy || why) return;
    setBusy(true); setDone(false); setFailure(null);
    try {
      await workbook.run();
      setDone(true);
    } catch (e) {
      setFailure(await workbookFailure(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <li className="py-2" data-testid="documents-workbook" data-status={busy ? 'working' : failure ? 'failed' : done ? 'done' : why ? 'blocked' : 'ready'}>
      <div className="flex items-center justify-between gap-3">
        <span className="min-w-0">
          <span className="block text-sm text-gray-900">Financial model (Excel)</span>
          <span className="block text-xs text-gray-500" data-testid="documents-workbook-detail">{why ?? (done ? 'Downloaded. ' : '') + workbook.detail}</span>
        </span>
        <button type="button" disabled={!!why || busy} onClick={() => void run()} data-testid="documents-export-workbook" className="flex-shrink-0 rounded-md border border-gray-300 bg-white px-3 py-1 text-sm hover:bg-gray-50 disabled:opacity-40">{busy ? 'Building…' : 'Download'}</button>
      </div>
      {failure && <div className="mt-2"><WorkbookFailureNotice failure={failure} onRefresh={workbook.onNewRelease} testId="documents-workbook-failed" /></div>}
    </li>
  );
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
  /** Builds and downloads an audience OM PPTX from this revision. */
  underwritingHold?: string | null;
  onGenerateOmDeck?: (audience: OmAudience) => Promise<OmDeckModel | void>;
  /** Same input the PPTX uses — drives the Callington-styled preview. */
  buildOmDeckInput?: (audience: OmAudience) => OmDeckInput;
  onFreezePreview?: () => void;
  omReady?: boolean;
  forSale?: boolean;
  omBlockedReason?: string | null;
  /** True while this project's pictures for the deck (model views, maps) are still being taken. */
  omMediaBusy?: boolean;
  omModelUnavailable?: boolean;
  omModelPartial?: boolean;
  onRetryOmModel?: () => void;
  /** The optional AI impressions of the deck's model views (om/omImpressions): asked for here, never automatic. */
  omImpressions?: Pick<OmImpressions, 'state' | 'use' | 'setUse' | 'make'>;
  /** The financial model as an Excel workbook: the file the Financials tab's Export Excel writes, for the same case and edits. */
  workbook?: DocumentsWorkbook | undefined;
  stillDataUrl?: string | null;
}> = ({
  address, schemeName, revision, saved, parts, planSvg, choices, blocked,
  onGenerateOmDeck, buildOmDeckInput, onFreezePreview, forSale = false, omReady = false, omBlockedReason = null, omMediaBusy = false, omModelUnavailable = false, omModelPartial = false, onRetryOmModel, omImpressions, workbook, underwritingHold,
  stillDataUrl = null,
}) => {
  const set = choices.find(c => c.key === 'set');
  const report = choices.find(c => c.key === 'report');
  const [audience, setAudience] = useState<OmAudience>('lp');
  const [omBusy, setOmBusy] = useState(false);
  const [omError, setOmError] = useState<string | null>(null);
  const [omGaps, setOmGaps] = useState<string[] | null>(null);
  const [omPreviewOpen, setOmPreviewOpen] = useState(false);

  const omWhy = omBlockedReason ?? (audience !== 'ic' ? underwritingHold : null) ?? (!onGenerateOmDeck ? 'OM export is not wired for this revision.' : null);
  const canOm = !!onGenerateOmDeck && omReady && !omWhy && !omBusy;
  const previewModel = useOmPreviewModel(buildOmDeckInput, audience);
  const openPreview = () => { onFreezePreview?.(); setOmPreviewOpen(true); };

  async function runOm() {
    if (!onGenerateOmDeck || !canOm) return;
    setOmBusy(true);
    setOmError(null);
    setOmGaps(null);
    try {
      const model = await onGenerateOmDeck(audience);
      if (model?.gaps?.length) setOmGaps(model.gaps);
    } catch (err) {
      const raw = err instanceof Error ? err.message : String(err);
      // Stale tab after a production redeploy: the lazy OM chunk hash 404s.
      setOmError(/Failed to fetch dynamically imported module/i.test(raw)
        ? 'A newer app build is live — refresh this page, then download again.'
        : raw);
    } finally {
      setOmBusy(false);
    }
  }

  return (
    <Page tab="documents" title="Documents" subtitle="Build the package from this revision">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <div className="space-y-4">
          <Card title="Package contents" testid="documents-package">
            <ul className="divide-y divide-gray-200 border-t border-gray-200">
              {parts.map(p => (
                <li key={p.key} className="flex items-center justify-between gap-3 py-3" data-testid={`documents-part-${p.key}`} data-status={p.status}>
                  <span className="min-w-0"><span className="block text-[16px] text-gray-900">{p.label}</span><span className="block text-xs text-gray-500">{p.detail}</span></span>
                  {p.progress ? <PartProgress {...p.progress} /> : (
                    <span className={`whitespace-nowrap rounded-md px-2.5 py-1 text-[14px] ${PART_CLASS[p.status]}`}>{p.status === 'included' ? 'Included' : p.status === 'pending' ? 'Pending' : p.key === 'renderings' ? 'Unavailable for this revision' : 'Not in the app yet'}</span>
                  )}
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
              {workbook && <WorkbookRow workbook={workbook} />}
            </ul>
          </Card>
        </div>
        <Card title="Offering memorandum" testid="documents-om">
          <label className="block text-[13px] font-medium text-gray-700" htmlFor="documents-om-audience">Audience</label>
          <div className="relative mt-1">
            <select
              id="documents-om-audience"
              data-testid="documents-om-audience"
              value={audience}
              onChange={e => setAudience(e.target.value as OmAudience)}
              className="w-full appearance-none rounded-md border border-gray-300 bg-white px-3 py-2 pr-9 text-[15px] text-gray-900"
            >
              {OM_AUDIENCES.map(a => (
                <option key={a} value={a}>{OM_AUDIENCE_LABEL[a]}</option>
              ))}
            </select>
            <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-500" />
          </div>
          <p className="mt-1.5 text-[13px] text-gray-600" data-testid="documents-om-audience-detail">{(forSale ? OM_SALE_AUDIENCE_DETAIL : OM_AUDIENCE_DETAIL)[audience]}</p>
          <p className="mt-2 text-[14px] text-gray-600">{schemeName} · {saved ? 'Saved' : 'Draft'} revision{revision ? <span className="font-mono"> {revision}</span> : null}</p>
          <div className="mx-auto mt-3 w-full max-w-[22rem]">
            {omBusy ? (
              <div
                className="flex min-h-[14rem] items-center justify-center rounded-lg border border-gray-300 bg-[#FFFDF8] p-4 shadow-sm"
                data-testid="documents-om-preview"
              >
                <ProgressRing
                  label="Building the investment deck"
                  typicalMs={60_000}
                  size={72}
                  runKey={audience}
                  testid="documents-om-progress"
                />
              </div>
            ) : previewModel ? (
              <button
                type="button"
                className="block w-full text-left"
                onClick={openPreview}
                title="Open full deck preview (matches PPTX / print PDF)"
              >
                <OmDeckThumb model={previewModel} planSvg={planSvg} stillDataUrl={stillDataUrl} />
              </button>
            ) : (
              <div className="rounded-lg border border-gray-300 bg-white p-4 shadow-sm" data-testid="documents-om-preview">
                <div className="mb-2 h-2 w-1/2 rounded bg-gray-400" /><div className="mb-1 h-1.5 w-full rounded bg-gray-200" /><div className="mb-3 h-1.5 w-3/4 rounded bg-gray-200" />
                {planSvg ? <Img svg={planSvg} alt="The site plan the package carries" className="max-h-40" /> : <div className="h-32 rounded bg-gray-50" />}
                <div className="mt-3 grid grid-cols-2 gap-2"><div className="h-1.5 rounded bg-gray-200" /><div className="h-1.5 rounded bg-gray-200" /></div>
              </div>
            )}
          </div>
          {omModelUnavailable && <p data-testid="documents-om-model-unavailable" className="mt-2 text-sm text-amber-900">
            Model views unavailable for this revision. The deck can omit them.{' '}
            {onRetryOmModel && <button type="button" className="font-semibold underline" onClick={onRetryOmModel}>Retry model views</button>}
          </p>}
          {omModelPartial && <p data-testid="documents-om-model-partial" className="mt-2 text-sm text-amber-900">
            Some model views could not be captured. The deck keeps the views already taken.{' '}
            {onRetryOmModel && <button type="button" className="font-semibold underline" onClick={onRetryOmModel}>Retry missing views</button>}
          </p>}
          {omMediaBusy && !omBusy && (
            <p className="mt-2 text-center text-[13px] text-gray-500" data-testid="documents-om-media-busy">Taking this project’s views and maps for the deck…</p>
          )}
          <p className="mt-3 text-sm text-gray-700">
            {forSale
              ? 'Builds a for-sale deck from this layout and the selected rolling proforma. If pricing is incomplete, the deck shows the design without projections.'
              : 'Builds an investment deck from this revision’s plan and proforma, with views of its 3D model and maps of its location.'}{' '}
            Preview, print PDF and PowerPoint share the same slide layout. Figures and designs are preliminary.
          </p>
          {omImpressions && <OmImpressionsPanel {...omImpressions} disabled={omBusy} />}
          {omWhy && <p className="mt-2 rounded border border-amber-200 bg-amber-50 px-2 py-1 text-xs text-amber-900" data-testid="documents-om-blocked">{omWhy}</p>}
          {previewModel?.mediaManifest && <p className="mt-2 text-xs text-gray-600" data-testid="documents-media-manifest">{previewModel.mediaManifest}</p>}
          {omError && <p className="mt-2 rounded border border-red-200 bg-red-50 px-2 py-1 text-xs text-red-800" data-testid="documents-om-error">{omError}</p>}
          {omGaps && omGaps.length > 0 && (
            <ul className="mt-2 list-disc space-y-0.5 pl-5 text-xs text-gray-600" data-testid="documents-om-gaps">
              {omGaps.map(g => <li key={g}>{g}</li>)}
            </ul>
          )}
          <div className="mt-3 grid grid-cols-1 gap-2">
            <button
              type="button"
              disabled={!canOm}
              onClick={() => { void runOm(); }}
              data-testid="documents-om-generate"
              className="rounded-lg bg-blue-600 py-2 text-[15px] font-semibold text-white hover:bg-blue-700 disabled:opacity-40"
              title="Download an audience PPTX built from this revision"
              aria-busy={omBusy}
            >
              {omBusy ? 'Building deck…' : `Download ${OM_AUDIENCE_LABEL[audience]}`}
            </button>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-3">
            <button
              type="button"
              disabled={!previewModel || !!blocked || omBusy}
              onClick={openPreview}
              data-testid="documents-preview-draft"
              className="rounded-lg border border-gray-300 bg-white py-2 text-[15px] text-gray-900 hover:bg-gray-50 disabled:opacity-40"
              title="Opens the OM deck preview — same Callington formatting as the PPTX / print PDF"
            >
              Preview report
            </button>
            <button type="button" disabled={!set || !!blocked || !!set.blocked || omBusy} onClick={set?.run} data-testid="documents-exhibit-pdf" className="rounded-lg border border-gray-300 bg-white py-2 text-[15px] text-gray-900 hover:bg-gray-50 disabled:opacity-40" title="Site plan, aerial view, section and street profiles in one PDF">Exhibit set PDF</button>
          </div>
          {/* Scheme report (solver receipts) remains under Exports → Open */}
          {report && (
            <button
              type="button"
              disabled={!!blocked}
              onClick={report.run}
              data-testid="documents-scheme-report"
              className="mt-2 w-full rounded-lg border border-dashed border-gray-300 bg-transparent py-1.5 text-[13px] text-gray-600 hover:bg-gray-50 disabled:opacity-40"
              title="Scheme report with plan, tabulation and solver receipts"
            >
              Open scheme report (solver receipts)
            </button>
          )}
        </Card>
      </div>
      {omPreviewOpen && previewModel && (
        <OmDeckPreviewModal
          model={previewModel}
          planSvg={planSvg}
          stillDataUrl={stillDataUrl}
          onClose={() => setOmPreviewOpen(false)}
        />
      )}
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

/** The status box of a part still being made: what is happening, how far along, and a bar. */
export function PartProgress({ done, total, label }: { done: number; total: number; label: string }) {
  const pct = total > 0 ? Math.round((100 * Math.min(done, total)) / total) : null;
  return (
    <span className="w-44 shrink-0 rounded-md bg-blue-50 px-2.5 py-1.5 text-[12px] text-blue-900" data-testid="documents-part-progress">
      <span className="flex justify-between gap-2"><span className="truncate">{label}</span>{total > 0 && <span className="tabular-nums">{Math.min(done, total)} of {total}</span>}</span>
      <span className="mt-1 block h-1.5 w-full overflow-hidden rounded-full bg-blue-100" role="progressbar" aria-label={label}
        {...(pct != null ? { 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': pct } : {})}>
        {pct != null
          ? <span className="block h-full rounded-full bg-blue-600 transition-all" style={{ width: `${Math.max(4, pct)}%` }} />
          : <span className="block h-full w-1/3 rounded-full bg-blue-600" style={{ animation: 'planFeedbackSlide 1.2s ease-in-out infinite' }} />}
      </span>
    </span>
  );
}
