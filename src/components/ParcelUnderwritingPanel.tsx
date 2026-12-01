import React, { useState, useEffect, useMemo } from 'react';
import { 
  Calculator, DollarSign, TrendingUp, RefreshCw, 
  Download, Settings, AlertTriangle, CheckCircle,
  Target, BarChart3, PieChart
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { getDefaultCosts, UnderwritingOutputs } from '../lib/finance';
import CostEditor from './CostEditor';
import { useDetailedCosts } from '../hooks/useDetailedCosts';
import { SelectedParcel } from '../types/parcel';
import { assumedProgram, hardRate, parcelArea, quickScreen, readNumber, withHardRate, QUICK_SCREEN_FAR, QUICK_SCREEN_UNITS_PER_ACRE, type QuickScreenResult } from '../lib/parcelQuickScreen';
import SaveScenario from './SaveScenario';

interface DefaultCosts {
  use_type: string;
  land_cost_per_acre: number;
  hard_cost_per_sf: number;
  soft_cost_percentage: number;
  contingency_percentage: number;
  loan_to_cost: number;
  interest_rate: number;
  rent_per_sf_per_month: number;
  sale_price_per_sf: number;
  rent_per_unit_per_month: number;
  sale_price_per_unit: number;
  vacancy_rate: number;
  operating_expense_ratio: number;
  cap_rate: number;
  development_months: number;
  lease_up_months: number;
}


interface ParcelUnderwritingPanelProps {
  parcel: SelectedParcel;
  onClose?: () => void;
  /** Draw a plan for this parcel: the plan-backed proforma replaces the assumed program */
  onDrawPlan?: () => void;
}

// Helper function to map zoning to use type using enhanced zoning data
function getUseTypeFromZoning(parcel: SelectedParcel): string {
  // First try to use the enhanced zoning data
  if (parcel.zoning_type) {
    switch (parcel.zoning_type.toLowerCase()) {
      case 'residential':
        if (parcel.zoning_subtype?.toLowerCase().includes('single')) return 'Single-Family';
        if (parcel.zoning_subtype?.toLowerCase().includes('multi')) return 'Multi-Family';
        if (parcel.zoning_subtype?.toLowerCase().includes('townhouse')) return 'Townhouse';
        return 'Multi-Family';
      case 'commercial':
        return 'Commercial';
      case 'industrial':
        return 'Industrial';
      case 'mixed-use':
        return 'Mixed-Use';
      case 'agricultural':
        return 'Agricultural';
      default:
        return 'General';
    }
  }
  
  // Fallback to legacy zoning code parsing
  const zoning = parcel.zoning || '';
  if (zoning.startsWith('RS')) return 'Single-Family';
  if (zoning.startsWith('R')) return 'Multi-Family';
  if (zoning.startsWith('RM')) return 'Mixed-Use';
  if (zoning.startsWith('C')) return 'Commercial';
  if (zoning.startsWith('MU')) return 'Mixed-Use';
  return 'General';
}

const ParcelUnderwritingPanel = React.memo(function ParcelUnderwritingPanel({ parcel, onDrawPlan }: ParcelUnderwritingPanelProps) {
  const [defaultCosts, setDefaultCosts] = useState<DefaultCosts | null>(null);
  const [editableCosts, setEditableCosts] = useState<Partial<DefaultCosts>>({});
  const [loading, setLoading] = useState(false);
  const [strategy, setStrategy] = useState<'for-sale' | 'rental'>('for-sale');
  const [exportingPDF, setExportingPDF] = useState(false);
  const [showDetailedCosts, setShowDetailedCosts] = useState(false);
  const [recalcAt, setRecalcAt] = useState<string | null>(null);

  // the parcel's area (the record's square feet, else its acres converted, else unknown) and the assumed program on it
  const area = useMemo(() => parcelArea(parcel), [parcel]);
  const program = useMemo(() => assumedProgram(area), [area]);

  // the line items: the one cost basis of this screen, shown and edited by the detailed editor
  const { lineItems, updateLineItems } = useDetailedCosts(null, String(parcel.ogc_fid), program);

  // Load default costs when parcel changes
  useEffect(() => {
    if (parcel?.zoning) {
      loadDefaultCosts(parcel);
    }
  }, [parcel?.zoning]);

  // One calculation (map-to-underwriting brief, 12-01): land + the line items. The summary, the editor's total, the PDF
  // and a saved scenario all read this result; opening the editor changes nothing until an input changes.
  const screen = useMemo((): QuickScreenResult | null => {
    if (!defaultCosts || loading) return null;
    const c = { ...defaultCosts, ...editableCosts };
    return quickScreen({ area, program, lineItems, strategy, costs: c });
  }, [defaultCosts, editableCosts, strategy, area, program, lineItems, loading]);
  const metrics: UnderwritingOutputs | null = screen?.priced ? screen.outputs : null;

  const loadDefaultCosts = async (parcel: SelectedParcel, keepOverrides = false) => {
    setLoading(true);
    try {
      // Use client-side default costs
      const rpcData = getDefaultCosts(parcel.zoning);
      
      const costs: DefaultCosts = {
        use_type: getUseTypeFromZoning(parcel),
        land_cost_per_acre: rpcData.land_cost_per_acre || 500000,
        hard_cost_per_sf: rpcData.hard_cost_per_sf || 180,
        soft_cost_percentage: 20,
        contingency_percentage: 10,
        loan_to_cost: 75,
        interest_rate: 7.5,
        rent_per_sf_per_month: 1.80,
        sale_price_per_sf: 320,
        rent_per_unit_per_month: rpcData.rent_per_unit_per_month || 1800,
        sale_price_per_unit: rpcData.sale_price_per_unit || 350000,
        vacancy_rate: 5.0,
        operating_expense_ratio: 35.0,
        cap_rate: 5.5,
        development_months: 18,
        lease_up_months: 6
      };
      setDefaultCosts(costs);
      if (!keepOverrides) setEditableCosts({}); // Reset overrides
      // the hard construction line starts at the use type's rate: one rate, edited from the summary or the editor
      if (!keepOverrides) updateLineItems(withHardRate(lineItems, costs.hard_cost_per_sf));

    } catch (error) {
      console.error('Error loading default costs:', error);
      // Fallback to hardcoded defaults
      setDefaultCosts({
        use_type: 'General',
        land_cost_per_acre: 500000,
        hard_cost_per_sf: 180,
        soft_cost_percentage: 20,
        contingency_percentage: 10,
        loan_to_cost: 75,
        interest_rate: 7.5,
        rent_per_sf_per_month: 1.80,
        sale_price_per_sf: 320,
        rent_per_unit_per_month: 1800,
        sale_price_per_unit: 350000,
        vacancy_rate: 5.0,
        operating_expense_ratio: 35.0,
        cap_rate: 5.5,
        development_months: 18,
        lease_up_months: 6
      });
    } finally {
      setLoading(false);
    }
  };

  // an empty field is missing (the default applies again); 0 is zero
  const handleCostChange = (key: keyof DefaultCosts, text: string) => {
    const v = readNumber(text);
    setEditableCosts(prev => {
      const next = { ...prev };
      if (v == null) delete next[key]; else (next as Record<string, number>)[key] = v;
      return next;
    });
  };
  const handleHardRate = (text: string) => {
    const v = readNumber(text);
    if (v != null) updateLineItems(withHardRate(lineItems, v));
  };
  const recalculate = () => {
    // the screen is live; Recalculate re-reads the use type's defaults for anything not overridden and stamps the time
    if (parcel) void loadDefaultCosts(parcel, true).then(() => setRecalcAt(new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })));
  };

  const handleExportPDF = async () => {
    if (!parcel) return;

    setExportingPDF(true);
    try {
      const { data, error } = await supabase.functions.invoke('pdf-export', {
        body: {
          projectData: {
            name: `Parcel ${parcel.parcelnumb}`,
            parcel: parcel,
            metrics: metrics,
            costs: { ...defaultCosts, ...editableCosts },
            // the same scenario the screen shows: strategy, program assumptions, line items and the one total
            scenario: screen ? {
              strategy, program, area,
              assumptions: { far: QUICK_SCREEN_FAR, units_per_acre: QUICK_SCREEN_UNITS_PER_ACRE },
              land: screen.land, costs_ex_land: screen.costsExLand, total_development_cost: screen.tdc,
              line_items: screen.breakdown.items, revenue: screen.revenue, noi: screen.noi,
            } : null,
          },
          reportType: 'underwriting'
        }
      });

      if (error) throw error;

      // Trigger download
      const link = document.createElement('a');
      link.href = URL.createObjectURL(new Blob([data], { type: 'application/pdf' }));
      link.download = `parcel-${parcel.parcelnumb}-underwriting.pdf`;
      link.click();

    } catch (error) {
      console.error('PDF export error:', error);
    } finally {
      setExportingPDF(false);
    }
  };

  const formatCurrency = (amount: number) => {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD',
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    }).format(amount);
  };

  const formatPercentage = (num: number) => {
    return `${num.toFixed(1)}%`;
  };

  const getIRRColor = (irr: number) => {
    if (irr >= 20) return 'text-green-600';
    if (irr >= 15) return 'text-blue-600';
    if (irr >= 10) return 'text-yellow-600';
    return 'text-red-600';
  };

  if (!parcel) return null;

  return (
    <div className="bg-white border border-gray-200 rounded-lg overflow-hidden">
      {/* Header */}
      <div className="p-4 bg-gray-50 border-b border-gray-200">
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-bold text-gray-900 flex items-center space-x-2">
            <Calculator className="w-5 h-5" />
            <span>Underwriting Analysis</span>
          </h3>
          <div className="flex items-center space-x-2">
            <button
              type="button"
              onClick={recalculate}
              data-testid="uw-recalculate"
              className="flex items-center gap-1 rounded px-2 py-1 text-xs text-gray-600 hover:bg-white hover:text-blue-700"
              title="Recalculate: re-read the defaults for anything you have not changed. Your edits stay."
            >
              <RefreshCw className="w-4 h-4" /><span>{recalcAt ? `Recalculated ${recalcAt}` : 'Recalculate'}</span>
            </button>
          </div>
        </div>
        <div className="mt-2">
          <p className="text-sm text-gray-600">
            {parcel.address} • {parcel.parcelnumb} • {parcel.zoning}
            {parcel.zoning_type && (
              <span className="ml-2 px-2 py-1 bg-blue-100 text-blue-800 text-xs rounded">
                {parcel.zoning_type}
                {parcel.zoning_subtype && ` - ${parcel.zoning_subtype}`}
              </span>
            )}
          </p>
          <p className="text-xs text-gray-500" data-testid="uw-area">
            {area.acres != null ? `${area.acres.toFixed(2)} acres` : 'Area unknown'}
            {area.sqft != null && <> • {Math.round(area.sqft).toLocaleString()} sq ft{area.source === 'acres' ? ' (from deeded acres)' : ''}</>}
          </p>
          <div className="mt-2 rounded-md border border-amber-200 bg-amber-50 px-2 py-1.5 text-[11px] text-amber-900" data-testid="uw-assumptions">
            <b>Quick screen on an assumed program</b>: {QUICK_SCREEN_FAR.toFixed(1)} FAR → {Math.round(program.buildableSf).toLocaleString()} buildable SF,
            {' '}{QUICK_SCREEN_UNITS_PER_ACRE} units an acre → {program.units ?? 0} units. These are modelling assumptions, not a checked entitlement;
            the existing use is {parcel.usedesc ? parcel.usedesc.toLowerCase() : 'not on record'}.
            {onDrawPlan && <button type="button" onClick={onDrawPlan} data-testid="uw-draw-plan" className="ml-1 font-semibold text-blue-700 underline">Draw a plan</button>}
            {onDrawPlan && ' to price the plan the zoning allows.'}
          </div>
          {area.source == null && <p className="mt-1 text-[11px] text-red-700" data-testid="uw-no-area">The parcel has no area on record, so nothing is priced.</p>}
        </div>
      </div>

      {/* Strategy Toggle */}
      <div className="p-4 border-b border-gray-200">
        <div className="flex bg-gray-100 rounded-lg p-1">
          <button
            onClick={() => setStrategy('for-sale')}
            className={`flex-1 px-3 py-2 text-sm font-medium rounded-md transition-colors ${
              strategy === 'for-sale' ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-600'
            }`}
          >
            For-Sale
          </button>
          <button
            onClick={() => setStrategy('rental')}
            className={`flex-1 px-3 py-2 text-sm font-medium rounded-md transition-colors ${
              strategy === 'rental' ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-600'
            }`}
          >
            Rental
          </button>
        </div>
      </div>

      {/* Enhanced Zoning Information */}
      {(parcel.zoning_type || parcel.max_far || parcel.max_density_du_per_acre) && (
        <div className="p-4 border-b border-gray-200">
          <div className="flex items-center space-x-2 mb-3">
            <Target className="w-5 h-5 text-blue-600" />
            <h4 className="font-semibold text-gray-900">Zoning Constraints</h4>
          </div>
          <div className="grid grid-cols-2 gap-4 text-sm">
            {parcel.max_far && (
              <div>
                <span className="text-gray-600">Max FAR:</span>
                <span className="ml-2 font-medium text-gray-900">{parcel.max_far}</span>
              </div>
            )}
            {parcel.max_density_du_per_acre && (
              <div>
                <span className="text-gray-600">Max Density:</span>
                <span className="ml-2 font-medium text-gray-900">{parcel.max_density_du_per_acre} DU/acre</span>
              </div>
            )}
            {parcel.max_building_height_ft && (
              <div>
                <span className="text-gray-600">Max Height:</span>
                <span className="ml-2 font-medium text-gray-900">{parcel.max_building_height_ft} ft</span>
              </div>
            )}
            {parcel.max_coverage_pct && (
              <div>
                <span className="text-gray-600">Max Coverage:</span>
                <span className="ml-2 font-medium text-gray-900">{parcel.max_coverage_pct}%</span>
              </div>
            )}
            {parcel.min_lot_area_sq_ft && (
              <div>
                <span className="text-gray-600">Min Lot Area:</span>
                <span className="ml-2 font-medium text-gray-900">{parcel.min_lot_area_sq_ft.toLocaleString()} sq ft</span>
              </div>
            )}
            {parcel.min_front_setback_ft && (
              <div>
                <span className="text-gray-600">Front Setback:</span>
                <span className="ml-2 font-medium text-gray-900">{parcel.min_front_setback_ft} ft</span>
              </div>
            )}
          </div>
          {parcel.permitted_land_uses && (
            <div className="mt-3">
              <div className="text-gray-600 text-sm font-medium mb-2">Permitted Uses:</div>
              <div className="flex flex-wrap gap-1">
                {Object.entries(parcel.permitted_land_uses).slice(0, 3).map(([category, uses]) => (
                  <span key={category} className="px-2 py-1 bg-blue-100 text-blue-800 text-xs rounded">
                    {category}: {Array.isArray(uses) ? uses.slice(0, 2).join(', ') : uses}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Key Metrics Grid */}
      {metrics && (
        <div className="p-4 border-b border-gray-200">
          <h4 className="font-semibold text-gray-900 mb-3">Financial Results</h4>
          <div className="grid grid-cols-2 gap-4">
            <div className="bg-blue-50 p-3 rounded-lg text-center">
              <div className={`text-2xl font-bold ${getIRRColor(metrics.irr_annual_pct)}`} data-e2e="irr-cell">
                {formatPercentage(metrics.irr_annual_pct)}
              </div>
              <div className="text-xs text-gray-600">IRR</div>
            </div>
            <div className="bg-green-50 p-3 rounded-lg text-center">
              <div className="text-2xl font-bold text-green-600">
                {formatPercentage(metrics.yield_on_cost_pct)}
              </div>
              <div className="text-xs text-gray-600" title="Profit over total development cost">Margin on cost</div>
            </div>
            <div className="bg-purple-50 p-3 rounded-lg text-center">
              <div className="text-2xl font-bold text-purple-600">
                {metrics.equity_multiple.toFixed(2)}x
              </div>
              <div className="text-xs text-gray-600">Equity Multiple</div>
            </div>
            <div className="bg-orange-50 p-3 rounded-lg text-center">
              <div className="text-2xl font-bold text-orange-600">
                {formatPercentage(metrics.cash_on_cash_pct)}
              </div>
              <div className="text-xs text-gray-600">Cash-on-Cash</div>
            </div>
          </div>
        </div>
      )}

      {/* Cost Inputs */}
      {defaultCosts && (
        <div className="p-4 border-b border-gray-200">
          <div className="flex items-center justify-between mb-3">
            <h4 className="font-semibold text-gray-900">Cost Assumptions</h4>
            <div className="text-xs text-blue-600">
              Default: {defaultCosts.use_type}
            </div>
          </div>
          
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">
                  Hard Cost ($/SF)
                </label>
                <input
                  type="number"
                  value={hardRate(lineItems) ?? ''}
                  onChange={(e) => handleHardRate(e.target.value)}
                  data-testid="uw-hard-rate"
                  className="w-full px-2 py-1 text-sm border border-gray-300 rounded focus-ring"
                  step="10"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">
                  Interest Rate (%)
                </label>
                <input
                  type="number"
                  value={editableCosts.interest_rate ?? defaultCosts.interest_rate}
                  onChange={(e) => handleCostChange('interest_rate', e.target.value)}
                  className="w-full px-2 py-1 text-sm border border-gray-300 rounded focus-ring"
                  step="0.1"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">
                  {strategy === 'for-sale' ? 'Sale Price/Unit' : 'Rent/Unit/Month'}
                </label>
                <input
                  type="number"
                  value={
                    strategy === 'for-sale'
                      ? editableCosts.sale_price_per_unit ?? defaultCosts.sale_price_per_unit
                      : editableCosts.rent_per_unit_per_month ?? defaultCosts.rent_per_unit_per_month
                  }
                  onChange={(e) => 
                    handleCostChange(
                      strategy === 'for-sale' ? 'sale_price_per_unit' : 'rent_per_unit_per_month',
                      e.target.value
                    )
                  }
                  className="w-full px-2 py-1 text-sm border border-gray-300 rounded focus-ring"
                  step={strategy === 'for-sale' ? '10000' : '50'}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">
                  Loan-to-Cost (%)
                </label>
                <input
                  type="number"
                  value={editableCosts.loan_to_cost ?? defaultCosts.loan_to_cost}
                  onChange={(e) => handleCostChange('loan_to_cost', e.target.value)}
                  className="w-full px-2 py-1 text-sm border border-gray-300 rounded focus-ring"
                  step="5"
                  min="0"
                  max="95"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">Land ($/acre)</label>
                <input
                  type="number"
                  value={editableCosts.land_cost_per_acre ?? defaultCosts.land_cost_per_acre}
                  onChange={(e) => handleCostChange('land_cost_per_acre', e.target.value)}
                  data-testid="uw-land-rate"
                  className="w-full px-2 py-1 text-sm border border-gray-300 rounded focus-ring"
                  step="10000"
                  min="0"
                />
              </div>
            </div>

            {strategy === 'rental' && (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">
                    Vacancy Rate (%)
                  </label>
                  <input
                    type="number"
                    value={editableCosts.vacancy_rate ?? defaultCosts.vacancy_rate}
                    onChange={(e) => handleCostChange('vacancy_rate', e.target.value)}
                    className="w-full px-2 py-1 text-sm border border-gray-300 rounded focus-ring"
                    step="0.5"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">
                    Cap Rate (%)
                  </label>
                  <input
                    type="number"
                    value={editableCosts.cap_rate ?? defaultCosts.cap_rate}
                    onChange={(e) => handleCostChange('cap_rate', e.target.value)}
                    className="w-full px-2 py-1 text-sm border border-gray-300 rounded focus-ring"
                    step="0.25"
                  />
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Cost Breakdown */}
      {metrics && (
        <div className="p-4 border-b border-gray-200">
          <h4 className="font-semibold text-gray-900 mb-3">Cost Breakdown</h4>
          <div className="space-y-2 text-sm">
            <div className="flex justify-between">
              <span className="text-gray-600">Land ({area.acres?.toFixed(2)} ac at {formatCurrency((editableCosts.land_cost_per_acre ?? defaultCosts?.land_cost_per_acre) || 0)}/ac):</span>
              <span className="font-medium">{formatCurrency(screen?.land ?? 0)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-gray-600">Costs (the line items below):</span>
              <span className="font-medium">{formatCurrency(screen?.costsExLand ?? 0)}</span>
            </div>
            <div className="flex justify-between border-t pt-2">
              <span className="text-gray-900 font-medium">Total Development Cost:</span>
              <span className="font-semibold" data-testid="uw-tdc">{formatCurrency(metrics.total_cost)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-gray-600">Equity Required:</span>
              <span className="font-medium">{formatCurrency(metrics.equity_required)}</span>
            </div>
            <div className="flex justify-between border-t pt-2">
              <span className="text-gray-600">Estimated Profit:</span>
              <span className={`font-semibold ${metrics.profit > 0 ? 'text-green-600' : 'text-red-600'}`}>
                {formatCurrency(metrics.profit)}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Actions */}
      <div className="p-4 space-y-2">
        <button
          onClick={handleExportPDF}
          disabled={exportingPDF || !metrics}
          className="w-full bg-blue-600 text-white py-2 px-4 rounded-lg font-medium hover:bg-blue-700 disabled:bg-gray-300 transition-colors flex items-center justify-center space-x-2"
        >
          {exportingPDF ? (
            <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white"></div>
          ) : (
            <Download className="w-4 h-4" />
          )}
          <span>{exportingPDF ? 'Generating PDF...' : 'Export PDF Report'}</span>
        </button>
        
      {/* Detailed Cost Breakdown Tab */}
      <div className="mb-6">
        <div className="flex items-center justify-between mb-3">
          <button
            onClick={() => setShowDetailedCosts(!showDetailedCosts)}
            className="flex items-center space-x-2 text-sm font-medium text-blue-600 hover:text-blue-700"
          >
            <Calculator className="w-4 h-4" />
            <span>{showDetailedCosts ? 'Hide' : 'Show'} Detailed Cost Breakdown</span>
          </button>
          {screen && (
            <div className="text-right text-sm font-medium text-gray-900" data-testid="uw-editor-tdc" title="The same total as the summary: land plus these line items">
              TDC: {formatCurrency(screen.tdc)}
              <span className="block text-[11px] font-normal text-gray-500">land {formatCurrency(screen.land)} + costs {formatCurrency(screen.costsExLand)}</span>
            </div>
          )}
        </div>
        
        {showDetailedCosts && (
          <CostEditor
            program={program}
            items={lineItems}
            onChange={updateLineItems}
          />
        )}
      </div>

        <SaveScenario
          parcel={parcel}
          strategy={strategy}
          assumptions={{ ...(defaultCosts ?? {}), ...editableCosts }}
          lineItems={lineItems}
          program={program}
          result={screen?.priced ? { tdc: screen.tdc, land: screen.land, costs_ex_land: screen.costsExLand, revenue: screen.revenue, noi: screen.noi, ...screen.outputs } : null}
          onRestore={sc => {
            setStrategy(sc.strategy);
            const { use_type: _u, ...rest } = (sc.assumptions ?? {}) as Record<string, unknown>;
            setEditableCosts(rest as Partial<DefaultCosts>);
            if (Array.isArray(sc.line_items) && sc.line_items.length) updateLineItems(sc.line_items);
          }}
        />
      </div>

      {loading && (
        <div className="absolute inset-0 bg-white bg-opacity-75 flex items-center justify-center">
          <div className="text-center">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600 mx-auto mb-2"></div>
            <p className="text-sm text-gray-600">Loading cost data...</p>
          </div>
        </div>
      )}
    </div>
  );
});

export default ParcelUnderwritingPanel;