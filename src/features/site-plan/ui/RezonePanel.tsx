/**
 * Rezoning scenario, beside the plan (owner, 2026-12-01: an option to upzone within the pro forma / site planner).
 * The parcel's by-right caps against a chosen district's, all from the Metro standards table. Picking a district sets
 * the workspace's scenario: the header shows its cap beside the by-right one, labelled as a rezoning.
 */
import React from 'react';
import { rezoneSummary, type RezoneOptions } from '../api/rezoneOptions';
import { plainSource } from './plainWords';

export const RezonePanel: React.FC<{
  options: RezoneOptions | null;
  target: string | null;
  onTarget: (district: string | null) => void;
}> = ({ options, target, onTarget }) => {
  if (!options || !options.options.length) return null;
  const current = options.options.find(o => o.current) ?? null;
  const chosen = target ? options.options.find(o => o.district === target) ?? null : null;
  const more = options.options.filter(o => !o.current && o.max_homes > (current?.max_homes ?? 0));
  const n = (v: number) => Math.round(v).toLocaleString('en-US');
  return (
    <section className="rounded-lg border border-violet-200 bg-white px-4 py-3" data-testid="rezone-panel">
      <h3 className="text-[17px] font-semibold text-gray-900">Rezoning scenario</h3>
      <p className="mb-2 text-[12px] text-gray-600">What another district could allow. A rezoning is a scenario, not by right.{options.acres != null && <> The zoning screen uses {options.acres.toFixed(2)} acres. This calculation basis may differ from deeded or mapped acreage.</>}</p>
      <label className="mb-2 block text-[13px] text-gray-700">
        Test a district
        <select value={target ?? ''} onChange={e => onTarget(e.target.value || null)} data-testid="rezone-select"
          className="mt-1 block w-full rounded-md border border-gray-300 bg-white px-2 py-1.5 text-[14px]">
          <option value="">By right ({options.district ?? 'current'})</option>
          {more.map(o => <option key={o.district} value={o.district}>{o.district} · up to {n(o.max_homes)} homes</option>)}
        </select>
      </label>
      <dl className="space-y-1.5 text-[13px]">
        {current && <div data-testid="rezone-current"><dt className="font-semibold text-gray-900">By right · {current.district}</dt><dd className="text-gray-700">{rezoneSummary(current) || 'no residential standards loaded'}</dd></div>}
        {chosen && (
          <div className="rounded-md bg-violet-50 px-2 py-1.5" data-testid="rezone-target">
            <dt className="font-semibold text-violet-900">Rezoned to {chosen.district}{chosen.subtype ? ` · ${chosen.subtype}` : ''}</dt>
            <dd className="text-violet-900">{rezoneSummary(chosen)}</dd>
            {current && <dd className="mt-0.5 text-[12px] text-violet-800">+{n(chosen.max_homes - current.max_homes)} homes over by right</dd>}
          </div>
        )}
      </dl>
      <p className="mt-2 text-[11px] text-gray-500">{plainSource(options.source)}. The plan on the sheet is drawn under the current district.</p>
    </section>
  );
};

export default RezonePanel;
