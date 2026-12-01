import React, { useEffect, useState } from 'react';
import { X, TrendingUp } from 'lucide-react';
import { SelectedParcel } from '../types/parcel';
import SitePlanDesigner from './SitePlanDesigner';
import { useParcelDetail } from '../hooks/useParcelDetail';
import { measure, firstRecorded, NOT_RECORDED } from '../lib/formatMeasure';

interface FullAnalysisModalProps {
  parcel: SelectedParcel;
  isOpen: boolean;
  onClose: () => void;
}

const FullAnalysisModal = React.memo(function FullAnalysisModal({ parcel, isOpen, onClose }: FullAnalysisModalProps) {
  const [activeTab, setActiveTab] = useState<'options' | 'site'>('options');
  // Escape closes this, the topmost surface. On the planner tab the planner owns Escape.
  useEffect(() => {
    if (!isOpen || activeTab === 'site') return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [isOpen, activeTab, onClose]);
  
  // Use useParcelDetail hook to fetch and normalize full parcel data
  const { parcelDetail, loading: isLoadingDetail, error: parcelError } = useParcelDetail(
    isOpen ? parcel?.ogc_fid : null
  );

  // Use hydrated parcel detail if available, otherwise fall back to passed parcel
  const p = parcelDetail ?? parcel;

  if (!isOpen || !parcel) return null;

  // "Recorded zoning": the zoning regulations on record, which only this view lists, and the way into the planner.
  // The highest-and-best-use economics are gone (design-first rule, 12-01): no economics before a design.
  const zd = p.zoning_data;
  const regs: Array<[string, string]> = [
    ['Max FAR', measure(firstRecorded(p.max_far, zd?.max_far))],
    ['Max height', measure(firstRecorded(p.max_height_ft, zd?.max_building_height_ft), 'ft')],
    ['Max coverage', measure(firstRecorded(p.max_coverage_pct, zd?.max_coverage_pct), '%')],
    ['Max density', measure(firstRecorded(p.max_density_du_per_acre, zd?.max_density_du_per_acre), 'DU/acre')],
  ];
  const setbacks: Array<[string, string]> = [
    ['Front', measure(firstRecorded(p.min_front_setback_ft, zd?.min_front_setback_ft), 'ft')],
    ['Rear', measure(firstRecorded(p.min_rear_setback_ft, zd?.min_rear_setback_ft), 'ft')],
    ['Side', measure(firstRecorded(p.min_side_setback_ft, zd?.min_side_setback_ft), 'ft')],
  ];
  const anyReg = [...regs, ...setbacks].some(([, v]) => v !== NOT_RECORDED);

  if (activeTab === 'site') {
    // "Back to map" must mean the map: close the whole stack
    return <SitePlanDesigner parcel={p} onClose={onClose} initialTab="planner" />;
  }

  return (
    <div className="fixed inset-0 bg-black bg-opacity-50 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="dev-options-title" data-testid="development-options">
      <div className="bg-white rounded-lg shadow-xl w-full h-full max-w-7xl max-h-[95vh] flex flex-col">
        <div className="flex items-center justify-between p-6 border-b border-gray-200">
          <div className="flex min-w-0 flex-wrap items-baseline gap-x-4">
            <div className="flex items-center space-x-2">
              <TrendingUp className="w-6 h-6 text-blue-600" />
              <h1 className="text-2xl font-bold text-gray-900" id="dev-options-title">Recorded zoning</h1>
            </div>
            <div className="truncate text-sm text-gray-600">
              {[p.address, p.parcelnumb].filter(Boolean).join(' · ')}
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label="Close recorded zoning"
            className="p-2 hover:bg-gray-100 rounded-lg transition-colors focus-ring"
            autoFocus
          >
            <X className="w-6 h-6 text-gray-500" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {isLoadingDetail && (
            <div className="flex items-center space-x-2 rounded-lg border border-gray-200 p-4 text-sm text-gray-600">
              <div className="w-4 h-4 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" />
              <span>Loading parcel details…</span>
            </div>
          )}
          {parcelError && (
            <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">Parcel details did not load: {parcelError}</div>
          )}

          {/* No pre-design economics here (design-first rule, 12-01: the old screen showed −100% IRR and called
              alternatives viable). Zoning informs the design; the design is what gets priced. */}
          <section className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-blue-200 bg-blue-50 p-4" data-testid="dev-options-design-first">
            <p className="text-sm text-gray-800">Underwriting prices the site design the planner draws, not an assumed program. Design the site to see its yield and Financials.</p>
            <button type="button" onClick={() => setActiveTab('site')} className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700" data-testid="dev-options-open-planner">Open Site Planner</button>
          </section>

          {!isLoadingDetail && (
            <section className="bg-white border border-gray-200 rounded-lg p-6" data-testid="dev-options-zoning">
              <h2 className="text-xl font-semibold text-gray-900 mb-1">Zoning regulations{p.zoning ? ` · ${p.zoning}` : ''}</h2>
              <p className="mb-4 text-xs text-gray-500">From the zoning record. These are not yet checked against a plan; the planner's Code Compliance does that.</p>
              {anyReg ? (
                <div className="grid grid-cols-1 gap-6 md:grid-cols-2 text-sm">
                  <dl className="space-y-2">
                    <dt className="text-sm font-medium text-gray-600">Development limits</dt>
                    {regs.map(([k, v]) => <dd key={k}><span className="font-medium">{k}:</span> <span className={v === NOT_RECORDED ? 'text-gray-500' : ''}>{v}</span></dd>)}
                  </dl>
                  <dl className="space-y-2">
                    <dt className="text-sm font-medium text-gray-600">Setbacks</dt>
                    {setbacks.map(([k, v]) => <dd key={k}><span className="font-medium">{k}:</span> <span className={v === NOT_RECORDED ? 'text-gray-500' : ''}>{v}</span></dd>)}
                  </dl>
                </div>
              ) : (
                <p className="text-sm text-gray-600">The zoning record has no measurements for this district.</p>
              )}
            </section>
          )}
        </div>
      </div>
    </div>
  );
});

export default FullAnalysisModal;
