import React from 'react';
import { ChevronDown, ChevronRight, RotateCcw, Layers } from 'lucide-react';
import { useAssembly } from '../store/assembly';
import { useUIStore } from '../store/ui';
import { legendClasses } from '../map/parcelLegend';
import { AREA_PRESETS, presetOf, toSf, fromSf, describeArea, type AreaUnit } from '../map/areaFilter';

interface MapControlsProps {
  /** Reloads the map's parcels. The button shows only when a reload is wired. */
  onReload?: () => void;
  parcelStats?: {
    total: number;
    visible: number;
    avgSize: number;
    sizeDistribution: { tiny: number; small: number; medium: number; large: number; };
  } | null;
}

export default function MapControls({ onReload, parcelStats }: MapControlsProps) {
  const { 
    colorMode, 
    setColorMode, 
    legendHidden,
    toggleLegendClass,
    showOnlyLegendClass,
    showAllLegendClasses,
  } = useUIStore();
  const classes = legendClasses(colorMode);
  const hidden = legendHidden[colorMode];
  const [isExpanded, setIsExpanded] = React.useState(true);
  // how many restrictions are on, shown on the toggle so a folded panel still says the map is filtered
  const areaRange = useUIStore(st => st.areaRange);
  const zones = useUIStore(st => st.zoningFilters.activeZones);
  const restrictions = (describeArea(areaRange) ? 1 : 0) + (zones.length ? 1 : 0) + (hidden.length ? 1 : 0);

  return (
    <div className="bg-white border-b border-gray-200">
      <button
        type="button"
        onClick={() => setIsExpanded(!isExpanded)}
        aria-expanded={isExpanded}
        aria-controls="map-tools-panel"
        className="w-full flex items-center justify-between p-3 hover:bg-gray-50 transition-colors focus-ring"
        data-testid="map-tools-toggle"
      >
        <span className="font-medium text-gray-900">
          Map tools
          {restrictions > 0 && <span className="ml-2 rounded-full bg-amber-100 px-1.5 py-0.5 text-[11px] font-medium text-amber-900" data-testid="map-tools-active-count">{restrictions} filter{restrictions === 1 ? '' : 's'} on</span>}
        </span>
        {isExpanded ? (
          <ChevronDown className="w-4 h-4 text-gray-500" />
        ) : (
          <ChevronRight className="w-4 h-4 text-gray-500" />
        )}
      </button>
      
      {isExpanded && (
        <div className="px-3 pb-4 space-y-4" id="map-tools-panel">
          {/* Color Mode Selector */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Color by</label>
            <p className="mb-2 text-[11px] text-gray-500" data-testid="color-by-note">Changes the colours only. Which parcels show is set by Area, the legend and Filters.</p>
            <div className="space-y-2">
              <button
                onClick={() => setColorMode('size')}
                className={`w-full px-3 py-2 rounded text-sm font-medium transition-colors ${
                  colorMode === 'size' 
                    ? 'bg-blue-600 text-white' 
                    : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                }`}
                data-testid="color-mode-size"
              >
                📏 Parcel Size
              </button>
              <button
                onClick={() => setColorMode('zoning')}
                className={`w-full px-3 py-2 rounded text-sm font-medium transition-colors ${
                  colorMode === 'zoning' 
                    ? 'bg-purple-600 text-white' 
                    : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                }`}
                data-testid="color-mode-zoning"
              >
                🏘️ Zoning Type
              </button>
            </div>
          </div>
          
          {/* One selection (brief, scope 3): the tray on the map collects parcels to assemble */}
          <AssembleButton />

          {/* Area: presets and a custom range (map-to-underwriting brief, scope 4) */}
          <AreaFilter />

          {/* Statistics */}
          {parcelStats && (
            <div className="p-3 bg-gray-50 rounded">
              <h4 className="font-bold text-sm text-gray-800 mb-2">📊 Current View Stats</h4>
              <div className="space-y-1 text-xs">
                <div>Total Parcels: <span className="font-bold">{parcelStats.total}</span></div>
                <div>Avg Size: <span className="font-bold">{Math.round(parcelStats.avgSize).toLocaleString()} sqft</span></div>
                <div className="grid grid-cols-2 gap-1 mt-2 text-xs">
                  <div className="text-red-600">{'Tiny (<2k): '}{parcelStats.sizeDistribution.tiny}</div>
                  <div className="text-orange-600">{'Small (2-5k): '}{parcelStats.sizeDistribution.small}</div>
                  <div className="text-blue-600">{'Medium (5-20k): '}{parcelStats.sizeDistribution.medium}</div>
                  <div className="text-purple-600">{'Large (20k+): '}{parcelStats.sizeDistribution.large}</div>
                </div>
              </div>
            </div>
          )}

          {/* Colour legend: each entry filters the map (owner, 2026-11-30) */}
          <div data-testid="map-legend" data-mode={colorMode}>
            <div className="flex items-baseline justify-between mb-1">
              <h4 className="font-bold text-sm text-gray-800">Color legend</h4>
              {hidden.length > 0 && (
                <button type="button" onClick={() => showAllLegendClasses(colorMode)} className="text-[11px] text-blue-600 hover:underline focus-ring" data-testid="legend-show-all"
                  title="Show every class in this legend again. Area and zoning filters stay as they are.">
                  Reset legend
                </button>
              )}
            </div>
            <p className="text-[11px] text-gray-500 mb-1.5">Click a class to hide or show it; Only shows that class alone. Each colour scheme keeps its own hidden classes, and only the scheme on screen filters the map.</p>
            <ul className="space-y-0.5 text-xs">
              {classes.map(c => {
                const off = hidden.includes(c.id);
                return (
                  <li key={c.id} className="group flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => toggleLegendClass(colorMode, c.id)}
                      aria-pressed={!off}
                      title={off ? `Show ${c.label}` : `Hide ${c.label}`}
                      className={`flex-1 flex items-center gap-2 rounded px-1 py-0.5 text-left hover:bg-gray-100 ${off ? 'text-gray-400' : 'text-gray-800'}`}
                      data-testid={`legend-${c.id}`}
                      data-shown={off ? 'false' : 'true'}
                    >
                      <span className="w-3 h-3 rounded flex-shrink-0 border" style={{ backgroundColor: off ? 'transparent' : c.color, borderColor: c.color }} />
                      <span className={off ? 'line-through' : ''}>{c.label}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => showOnlyLegendClass(colorMode, c.id, classes.map(x => x.id))}
                      className="rounded px-1.5 py-0.5 text-[10px] text-blue-600 hover:bg-blue-50 hover:underline focus-ring"
                      title={`Show only ${c.label}`}
                      data-testid={`legend-only-${c.id}`}
                    >
                      Only
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>

{onReload && (
          <button
            onClick={onReload}
            className="w-full bg-blue-600 text-white px-3 py-2 rounded text-sm font-medium hover:bg-blue-700 transition-colors flex items-center justify-center space-x-2"
            data-testid="reload-parcels"
            title="Reload parcels"
          >
            <RotateCcw className="w-4 h-4" />
            <span>Reload Parcels</span>
          </button>
          )}
        </div>
      )}
    </div>
  );
}

/** Area presets and a custom minimum / maximum in SF or acres */
function AreaFilter() {
  const areaRange = useUIStore(st => st.areaRange);
  const setAreaRange = useUIStore(st => st.setAreaRange);
  const [unit, setUnit] = React.useState<AreaUnit>('sf');
  const preset = presetOf(areaRange);
  const [minText, setMinText] = React.useState('');
  const [maxText, setMaxText] = React.useState('');
  // the custom fields follow the range when a preset, Clear all or another unit changes it
  React.useEffect(() => {
    const show = (v: number | null) => (v == null || v === 0 ? '' : String(fromSf(v, unit)));
    setMinText(show(areaRange.minSf));
    setMaxText(show(areaRange.maxSf));
  }, [areaRange, unit]);
  const apply = (minT: string, maxT: string) => {
    const read = (t: string) => (t.trim() === '' ? null : toSf(Number(t), unit));
    const lo = read(minT), hi = read(maxT);
    setAreaRange({ minSf: lo, maxSf: hi != null && lo != null && hi < lo ? lo : hi });
  };
  return (
    <div data-testid="area-filter">
      <span className="block text-sm font-medium text-gray-700 mb-2" id="area-filter-label">Area</span>
      <div className="grid grid-cols-3 gap-1" role="group" aria-labelledby="area-filter-label">
        {AREA_PRESETS.map(p => (
          <button key={p.id} type="button" onClick={() => setAreaRange(p.range)} aria-pressed={preset === p.id}
            className={`rounded px-2 py-1.5 text-xs font-medium transition-colors focus-ring ${preset === p.id ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'}`}
            data-testid={`area-preset-${p.id}`}>
            {p.label}
          </button>
        ))}
      </div>
      <form className="mt-2 flex items-end gap-1 text-xs" onSubmit={e => { e.preventDefault(); apply(minText, maxText); }} data-testid="area-custom">
        <label className="flex-1">
          <span className="block text-gray-600">Min</span>
          <input type="number" min={0} step="any" inputMode="decimal" value={minText} onChange={e => setMinText(e.target.value)} onBlur={() => apply(minText, maxText)}
            className="w-full rounded border border-gray-300 px-1.5 py-1" data-testid="area-min" />
        </label>
        <label className="flex-1">
          <span className="block text-gray-600">Max</span>
          <input type="number" min={0} step="any" inputMode="decimal" value={maxText} onChange={e => setMaxText(e.target.value)} onBlur={() => apply(minText, maxText)}
            className="w-full rounded border border-gray-300 px-1.5 py-1" data-testid="area-max" />
        </label>
        <label>
          <span className="sr-only">Unit</span>
          <select value={unit} onChange={e => setUnit(e.target.value as AreaUnit)} className="rounded border border-gray-300 px-1 py-1" data-testid="area-unit">
            <option value="sf">SF</option>
            <option value="ac">acres</option>
          </select>
        </label>
      </form>
      {preset == null && <p className="mt-1 text-[11px] text-gray-500" data-testid="area-custom-active">Custom range applied.</p>}
    </div>
  );
}

/** Starts the assembly tray, or says it is open */
function AssembleButton() {
  const { active, parcels, start, cancel } = useAssembly();
  return (
    <div data-testid="assemble-control">
      {active ? (
        <div className="rounded bg-violet-50 p-2 text-xs text-violet-900">
          Assembling {parcels.length} parcel{parcels.length === 1 ? '' : 's'}: click parcels on the map to add them.
          <button type="button" onClick={cancel} className="ml-2 underline focus-ring" data-testid="assemble-cancel">Cancel</button>
        </div>
      ) : (
        <button type="button" onClick={() => start()} className="flex w-full items-center justify-center gap-2 rounded bg-gray-100 px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-200 focus-ring" data-testid="assemble-start">
          <Layers className="h-4 w-4" />Assemble parcels
        </button>
      )}
    </div>
  );
}
