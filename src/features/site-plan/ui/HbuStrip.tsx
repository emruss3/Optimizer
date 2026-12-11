import React, { useEffect, useState } from 'react';
import { compilePlannerContext } from '../api/plannerContext';
import { fetchMaxBuildout } from '../api/maxBuildout';
import type { MaxStatement } from './overviewLimits';

export interface HbuRow {
  use: string;
  typology: string;
  allowed: boolean;
  maxGsf: number | null;
  /** the most homes the surface-parking buildout fits (its smallest-home corner), not the homes at its largest home */
  mostHomes: number | null;
  entitledUnits: number | null;
}

/**
 * A row's figures. An apartment row states the maximum the header states (`statement`, overviewLimits apartmentMaxima)
 * when the plan on the sheet is apartments: the same floor area and the same homes (1011 21st Ave N, 12-11: the strip
 * read "113k GSF · 73u" beside a header of 240,240 GSF and 274 homes). Other rows state their own buildout.
 */
export function hbuFigures(r: HbuRow, statement: MaxStatement | null | undefined): { gsf: number | null; homes: number | null; label: string } {
  if (r.typology === 'multifamily' && statement) return { gsf: statement.gsf, homes: statement.homes, label: statement.label };
  return { gsf: r.maxGsf, homes: r.mostHomes, label: 'theoretical envelope' };
}

/** The chip's text after the use's name: "240k GSF · 274 homes". */
export function hbuChipText(f: { gsf: number | null; homes: number | null }): string | null {
  if (f.gsf == null) return null;
  return `${Math.round(f.gsf / 1000)}k GSF${f.homes != null ? ` · ${f.homes.toLocaleString('en-US')} homes` : ''}`;
}

const mostHomesOf = (b: { units_at_max?: number | null; program_frontier?: { units_max_option?: { units?: number | null } | null } | null } | null): number | null => {
  const most = b?.program_frontier?.units_max_option?.units;
  const atMax = b?.units_at_max;
  const best = Math.max(typeof most === 'number' && most > 0 ? most : 0, typeof atMax === 'number' && atMax > 0 ? atMax : 0);
  return best > 0 ? best : null;
};

const labelForUse = (u: string): string =>
  u.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());

/**
 * HIGHEST & BEST USE comparator (P1-1): "highest and best" is analyzed,
 * never asserted. Every as-of-right use compiles (cached snapshots — this
 * is cheap on revisit), its theoretical envelope is fetched, and the uses
 * rank by legal GSF ceiling. Clicking a row flips the workspace to that
 * use through the same use-change path the Design Context panel uses.
 * Deliberately envelope-based in v1: financial ranking joins when the
 * pro-forma layer un-parks.
 */
const HbuStrip: React.FC<{
  ogcFid: number;
  uses: string[];
  activeUse: string;
  onSelectUse: (use: string) => void;
  /** the maximum the header states for the apartment plan on the sheet */
  statement?: MaxStatement | null;
}> = ({ ogcFid, uses, activeUse, onSelectUse, statement }) => {
  const [rows, setRows] = useState<HbuRow[] | null>(null);

  useEffect(() => {
    if (!ogcFid || uses.length < 2) {
      setRows(null);
      return;
    }
    let cancelled = false;
    Promise.all(
      uses.map(async (use): Promise<HbuRow> => {
        try {
          const ctx = await compilePlannerContext(ogcFid, use);
          const typology = ctx?.context.typology ?? use;
          const allowed = !!ctx?.generation_allowed;
          if (!ctx || typology !== 'multifamily') {
            return { use, typology, allowed, maxGsf: null, mostHomes: null, entitledUnits: null };
          }
          const b = await fetchMaxBuildout(ogcFid, 'multifamily');
          return {
            use,
            typology,
            allowed,
            maxGsf: b?.max_gsf ?? null,
            mostHomes: mostHomesOf(b),
            entitledUnits: b?.entitlement_capacity?.max_units ?? null,
          };
        } catch {
          return { use, typology: use, allowed: false, maxGsf: null, mostHomes: null, entitledUnits: null };
        }
      })
    ).then(r => {
      if (cancelled) return;
      // Rank by legal GSF ceiling; envelope-less products sink but stay
      // visible (lot-fit uses are legitimate, just not GSF-ranked yet).
      setRows(r);
    });
    return () => {
      cancelled = true;
    };
  }, [ogcFid, uses.join('|')]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!rows || rows.length < 2) return null;
  // ranked by the floor area each row states, so an apartment row ranks on the header's ceiling
  const shown = rows.map(r => ({ r, f: hbuFigures(r, statement) })).sort((a, b) => (b.f.gsf ?? -1) - (a.f.gsf ?? -1));
  const best = shown[0]!.r;
  const bestGsf = shown[0]!.f.gsf;

  return (
    <div className="bg-white border border-gray-200 rounded-lg px-3 py-2">
      <div className="flex items-center gap-2 flex-wrap">
        <span className="text-[10px] font-semibold uppercase tracking-wide text-gray-400">
          Highest &amp; best (by legal envelope)
        </span>
        {shown.map(({ r, f }, i) => {
          const active = r.use === activeUse;
          const isBest = i === 0 && f.gsf != null;
          const chip = hbuChipText(f);
          return (
            <button
              key={r.use}
              onClick={() => !active && onSelectUse(r.use)}
              title={
                f.gsf != null
                  ? `${f.label[0]!.toUpperCase()}${f.label.slice(1)} ${Math.round(f.gsf).toLocaleString('en-US')} GSF` +
                    (f.homes != null ? ` · ${f.homes.toLocaleString('en-US')} homes max` : '') +
                    (r.entitledUnits != null ? ` · ${r.entitledUnits} homes entitled` : '')
                  : 'Lot-fit product — not GSF-ranked in v1'
              }
              className={`text-xs rounded-full px-2.5 py-1 border flex items-center gap-1.5 ${
                active
                  ? 'border-blue-500 bg-blue-50 text-blue-800'
                  : 'border-gray-200 text-gray-700 hover:border-gray-400'
              } ${!r.allowed ? 'opacity-50' : ''}`}
            >
              {isBest && <span aria-label="Highest and best" title="Highest legal envelope">★</span>}
              <span className="font-medium">{labelForUse(r.use)}</span>
              {chip != null ? (
                <span className="tabular-nums text-gray-500">
                  {chip}
                </span>
              ) : (
                <span className="text-gray-400">lot fit</span>
              )}
              {!r.allowed && <span className="text-red-500">not permitted</span>}
            </button>
          );
        })}
        {bestGsf != null && best.use !== activeUse && (
          <span className="text-[11px] text-amber-700">
            The active use is not the highest envelope — click {labelForUse(best.use)} to plan it.
          </span>
        )}
      </div>
    </div>
  );
};

export default HbuStrip;
