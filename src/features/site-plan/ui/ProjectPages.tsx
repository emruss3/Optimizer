/**
 * The project shell around the Site Planner (proforma workspace reorganization, 2026-12-01): the tab strip and the
 * Overview, Code Compliance, Renders and Documents pages. Each page displays what the planner already holds and
 * hands every action back to the planner's own handler. No page fetches, prices or solves anything by itself.
 */
import React, { useRef } from 'react';
import { ArrowRight } from 'lucide-react';
import { PROJECT_TABS, nextProjectTab, type ProjectTab } from '../projectTabs';
import { COMPLIANCE_LABEL, type ComplianceFinding, type ComplianceStatus } from '../api/complianceSummary';
import type { HardConstraints } from '../api/plannerContext';
import type { ScheduleRow } from '../api/exhibitSchedule';
import { EXPORT_COPY, type ExportChoice } from './ExportMenu';
import { impactRows } from '../api/financialImpact';
import type { ImpactState } from './FinancialImpact';
import { financialsReasonText, FINANCIALS_NO_SESSION } from '../api/planFinancials';

/* ── tab strip ─────────────────────────────────────────────────────────── */

export const ProjectTabsBar: React.FC<{
  tab: ProjectTab;
  onTab: (t: ProjectTab) => void;
  /** checks that ask something of the user, counted on the Code Compliance tab */
  openChecks: number;
  revisionLabel: string | null;
  schemeName: string;
}> = ({ tab, onTab, openChecks, revisionLabel, schemeName }) => {
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});
  return (
    <div className="flex flex-wrap items-center gap-x-4 border-b border-gray-200 bg-white px-4 flex-shrink-0" data-testid="project-tabs">
      <div role="tablist" aria-label="Project" className="flex min-w-0 max-w-full overflow-x-auto">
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
              className={`whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-medium -mb-px ${active ? 'border-blue-600 text-blue-700' : 'border-transparent text-gray-600 hover:text-gray-900'}`}
            >
              {t.label}
              {t.key === 'compliance' && openChecks > 0 && (
                <span className="ml-1.5 rounded-full bg-amber-100 px-1.5 py-px text-[10px] tabular-nums text-amber-800">{openChecks}</span>
              )}
            </button>
          );
        })}
      </div>
      <div className="ml-auto flex items-center gap-2 py-1.5 text-xs text-gray-600" data-testid="project-revision">
        <span className="truncate max-w-[16rem]" title={schemeName}>{schemeName}</span>
        {revisionLabel && <span className="rounded bg-amber-50 px-2 py-0.5 font-mono text-[11px] text-amber-800">{revisionLabel}</span>}
      </div>
    </div>
  );
};

/* ── shared bits ───────────────────────────────────────────────────────── */

const STATUS_CLASS: Record<ComplianceStatus, string> = {
  met: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  review: 'bg-amber-50 text-amber-800 border-amber-200',
  unresolved: 'bg-red-50 text-red-800 border-red-200',
  'not-verified': 'bg-gray-100 text-gray-700 border-gray-200',
};
export const StatusChip: React.FC<{ status: ComplianceStatus }> = ({ status }) => (
  <span className={`whitespace-nowrap rounded border px-2 py-0.5 text-[11px] font-medium ${STATUS_CLASS[status]}`} data-status={status}>{COMPLIANCE_LABEL[status]}</span>
);

const Card: React.FC<{ title: string; action?: { label: string; onClick: () => void; testid?: string }; children: React.ReactNode; testid?: string; className?: string }> = ({ title, action, children, testid, className = '' }) => (
  <section className={`rounded-lg border border-gray-200 bg-white p-4 ${className}`} data-testid={testid}>
    <div className="mb-3 flex items-center justify-between gap-3">
      <h2 className="text-base font-semibold text-gray-900">{title}</h2>
      {action && (
        <button type="button" onClick={action.onClick} data-testid={action.testid} className="inline-flex items-center gap-1 text-sm font-medium text-blue-700 hover:underline">
          {action.label}<ArrowRight className="h-4 w-4" />
        </button>
      )}
    </div>
    {children}
  </section>
);

const Page: React.FC<{ tab: ProjectTab; title: string; subtitle?: string; children: React.ReactNode }> = ({ tab, title, subtitle, children }) => (
  <div role="tabpanel" id={`project-page-${tab}`} aria-labelledby={`project-tab-${tab}`} data-testid={`project-page-${tab}`} className="mx-auto max-w-7xl space-y-4 p-4 md:p-6">
    <div>
      <h1 className="text-2xl font-semibold text-gray-900">{title}</h1>
      {subtitle && <p className="text-sm text-gray-500">{subtitle}</p>}
    </div>
    {children}
  </div>
);

/** What the plan says right now when nothing usable is drawn (the KPI strip's own empty states). */
export interface PlanState { state: 'none' | 'generating' | 'blocked' | 'failed' | 'reference'; reason?: string }

/* ── Overview ──────────────────────────────────────────────────────────── */

export const OverviewPage: React.FC<{
  address: string;
  zoning: string | null;
  acres: number | null;
  planSvg: string | null;
  headline: string | null;
  planState: PlanState;
  findings: ComplianceFinding[];
  impact: ImpactState;
  renders: { massing: boolean; finalRender: boolean };
  onGo: (t: ProjectTab) => void;
  onPrice: () => void;
}> = ({ address, zoning, acres, planSvg, headline, planState, findings, impact, renders, onGo, onPrice }) => {
  const rows = impact.status === 'done' ? impactRows(impact.result, null).filter(r => r.key !== 'land') : [];
  return (
    <Page tab="overview" title={address} subtitle={[zoning, acres != null ? `${acres.toFixed(2)} acres` : null].filter(Boolean).join(' · ')}>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card title="Site Planner" action={{ label: 'Open planner', onClick: () => onGo('planner'), testid: 'overview-open-planner' }} className="lg:col-span-2" testid="overview-plan">
          {planSvg
            ? <img src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(planSvg)}`} alt={`Site plan, ${address}`} className="w-full rounded border border-gray-100 bg-white" data-testid="overview-plan-image" />
            : <div className="flex h-56 items-center justify-center rounded border border-dashed border-gray-300 text-sm text-gray-500" data-testid="overview-plan-empty">
                {planState.state === 'generating' ? 'The planner is drawing the plan…' : planState.reason ?? 'No plan drawn yet.'}
              </div>}
          {headline && <p className="mt-2 text-sm text-gray-800" data-testid="overview-headline">{headline}</p>}
          {planState.state !== 'none' && planState.state !== 'generating' && planState.reason && planSvg && <p className="mt-1 text-xs text-amber-800">{planState.reason}</p>}
        </Card>
        <div className="space-y-4">
          <Card title="Code Compliance" action={{ label: 'View checks', onClick: () => onGo('compliance'), testid: 'overview-open-compliance' }} testid="overview-compliance">
            <ul className="divide-y divide-gray-100">
              {findings.map(f => (
                <li key={f.key} className="flex items-center justify-between gap-2 py-1.5 text-sm"><span className="text-gray-800">{f.label}</span><StatusChip status={f.status} /></li>
              ))}
            </ul>
            <p className="mt-2 text-[11px] text-gray-500">Concept checks, not an approval.</p>
          </Card>
          <Card title="Financials" action={{ label: 'Open pro forma', onClick: () => onGo('financials'), testid: 'overview-open-financials' }} testid="overview-financials">
            {impact.status === 'done' ? (
              <>
                <div className="mb-1 text-[11px] text-gray-500">{impact.result.model ?? 'Proforma'}</div>
                <ul className="divide-y divide-gray-100">
                  {rows.map(r => <li key={r.key} className="flex justify-between py-1.5 text-sm"><span className="text-gray-700">{r.label}</span><span className="tabular-nums text-gray-900">{r.current}</span></li>)}
                </ul>
              </>
            ) : impact.status === 'loading' ? <p className="text-sm text-gray-600">Pricing the plan…</p>
              : impact.status === 'unavailable' ? <p className="text-sm text-gray-600">{impact.reason === FINANCIALS_NO_SESSION || impact.reason === 'sign_in_required' ? FINANCIALS_NO_SESSION : `No proforma for this plan: ${financialsReasonText(impact.reason)}`}</p>
              : impact.status === 'error' ? <p className="text-sm text-red-700">The proforma could not be fetched.</p>
              : impact.status === 'none' ? <p className="text-sm text-gray-500">No plan to price yet.</p>
              : <button type="button" onClick={onPrice} className="rounded border border-gray-300 bg-white px-2 py-1 text-sm hover:bg-gray-50" data-testid="overview-price">Price this plan</button>}
          </Card>
          <Card title="Renders" action={{ label: 'Open renders', onClick: () => onGo('renders'), testid: 'overview-open-renders' }} testid="overview-renders">
            <p className="text-sm text-gray-800">{renders.massing ? 'Massing preview available in 3D' : 'No building drawn to preview'}</p>
            <p className="text-xs text-gray-500">{renders.finalRender ? 'A saved render belongs to this revision.' : 'No final render attached to this revision.'}</p>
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

export const CompliancePage: React.FC<{
  findings: ComplianceFinding[];
  decisionRows: ScheduleRow[];
  rules: HardConstraints | null;
  contextLabel: string;
  uses: string[];
  /** the planner's full Checks panel, unchanged */
  checks: React.ReactNode;
  onShowOnPlan: () => void;
  onOpenProfile: () => void;
}> = ({ findings, decisionRows, rules, contextLabel, uses, checks, onShowOnPlan, onOpenProfile }) => (
  <Page tab="compliance" title="Code Compliance" subtitle="Concept checks · not an approval">
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
      <Card title="Findings" action={{ label: 'Show on the plan', onClick: onShowOnPlan, testid: 'compliance-show-on-plan' }} className="lg:col-span-3" testid="compliance-findings">
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-gray-500"><tr><th className="py-1 font-medium">Check</th><th className="py-1 font-medium">Finding</th><th className="py-1 text-right font-medium">Status</th></tr></thead>
          <tbody>
            {findings.map(f => (
              <tr key={f.key} className="border-t border-gray-100" data-testid={`compliance-${f.key}`}>
                <td className="py-2 pr-3 font-medium text-gray-900">{f.label}</td>
                <td className="py-2 pr-3 text-gray-700">{f.finding}</td>
                <td className="py-2 text-right"><StatusChip status={f.status} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      <Card title="Decision figures" className="lg:col-span-2" testid="compliance-decision">
        {decisionRows.length
          ? <dl className="divide-y divide-gray-100 text-sm">{decisionRows.map(r => <div key={r.label} className="flex justify-between gap-3 py-1.5"><dt className="text-gray-600">{r.label}</dt><dd className="text-right text-gray-900">{r.value}</dd></div>)}</dl>
          : <p className="text-sm text-gray-500">No decision figures for the plan on the sheet.</p>}
        <p className="mt-2 text-[11px] text-gray-500">Drawn stalls are not verified stalls. Each count is named for what it is.</p>
        <button type="button" onClick={onOpenProfile} className="mt-2 text-xs text-blue-700 hover:underline" data-testid="compliance-open-profile">Street and grade profiles in the planner →</button>
      </Card>
    </div>
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
      <Card title="Rules this plan is held to" className="lg:col-span-2" testid="compliance-rules">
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
      <Card title="Checks and engine notes" className="lg:col-span-3" testid="compliance-checks">{checks}</Card>
    </div>
  </Page>
);

/* ── Renders ───────────────────────────────────────────────────────────── */

export const RendersPage: React.FC<{
  buildings: boolean;
  savedRender: boolean;
  onOpen3d: () => void;
  onAerialSheet: (() => void) | null;
  /** the AI impression and the 4K scene pack run in the planner's 3D view */
  render4kConfigured: boolean;
}> = ({ buildings, savedRender, onOpen3d, onAerialSheet, render4kConfigured }) => (
  <Page tab="renders" title="Renders" subtitle="From the selected design revision">
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
      <Card title="Massing preview" className="lg:col-span-2" testid="renders-massing">
        <p className="text-sm text-gray-700">The 3D massing view is the concept preview of this revision. It is not a finished render.</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" onClick={onOpen3d} disabled={!buildings} className="rounded-md bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-40" data-testid="renders-open-3d">Open the 3D view</button>
          {onAerialSheet && <button type="button" onClick={onAerialSheet} disabled={!buildings} className="rounded-md border border-gray-300 bg-white px-3 py-1.5 text-sm hover:bg-gray-50 disabled:opacity-40" data-testid="renders-aerial-sheet">Aerial view sheet</button>}
        </div>
        {!buildings && <p className="mt-2 text-xs text-gray-500">No building is drawn yet.</p>}
      </Card>
      <Card title="Render jobs" testid="renders-jobs">
        <ul className="divide-y divide-gray-100 text-sm">
          <li className="flex justify-between py-1.5"><span>Massing preview</span><span className="rounded border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] text-amber-800">Concept</span></li>
          <li className="flex justify-between py-1.5"><span>AI impression</span><span className="text-[11px] text-gray-500">From the 3D view, under Export</span></li>
          <li className="flex justify-between py-1.5"><span>{render4kConfigured ? 'Render 4K' : '4K scene pack'}</span><span className="text-[11px] text-gray-500">From the 3D view, under Export</span></li>
        </ul>
        <p className="mt-2 text-xs text-gray-500">{savedRender ? 'This revision is saved; renders made from it belong to it.' : 'Final render not attached to this revision.'}</p>
      </Card>
    </div>
  </Page>
);

/* ── Documents ─────────────────────────────────────────────────────────── */

export const DocumentsPage: React.FC<{
  address: string;
  schemeName: string;
  revision: string | null;
  choices: ExportChoice[];
  blocked: string | null;
}> = ({ address, schemeName, revision, choices, blocked }) => (
  <Page tab="documents" title="Documents" subtitle="Built from this revision">
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
      <Card title="Exports" className="lg:col-span-2" testid="documents-exports">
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
      <Card title="Offering memorandum" testid="documents-om">
        <p className="text-sm text-gray-700">An offering memorandum is not generated in the app yet.</p>
        <p className="mt-1 text-xs text-gray-500">The exhibit set, the scheme report and the pro forma are the parts that exist today, each from this revision.</p>
      </Card>
    </div>
  </Page>
);
