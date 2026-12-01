import React from 'react';
import { X, Filter } from 'lucide-react';
import { useUIStore } from '../store/ui';
import { legendClasses } from '../map/parcelLegend';
import { ANY_AREA, describeArea } from '../map/areaFilter';

/**
 * Everything the map is restricted by, on the map, in one place (map-to-underwriting brief, scope 4): the area range,
 * each zoning district and the hidden legend classes, each removable, and one Clear all. Before, the rail could read
 * "All Parcels" while the legend showed only mixed-use. Shown only while something is restricted.
 */
const ActiveFilters: React.FC = () => {
  const { zoningFilters, setZoningFilters, areaRange, setAreaRange, colorMode, legendHidden, showAllLegendClasses, clearAllFilters } = useUIStore();
  const zones = zoningFilters.activeZones;
  const area = describeArea(areaRange);
  const classes = legendClasses(colorMode);
  const hidden = classes.filter(c => legendHidden[colorMode].includes(c.id));
  if (zones.length === 0 && !area && hidden.length === 0) return null;
  const reload = (next: string[]) => document.dispatchEvent(new CustomEvent('forceMapReload', { detail: { zoningFilters: next } }));
  const applyZones = (next: string[]) => { setZoningFilters({ activeZones: next }); reload(next); };
  const shown = classes.filter(c => !legendHidden[colorMode].includes(c.id));
  const legendText = shown.length === 1 && shown[0] ? `Only ${shown[0].label}` : `${hidden.length} of ${classes.length} legend classes hidden`;
  return (
    <div className="absolute top-2 left-2 right-2 z-10 flex flex-wrap items-center gap-1.5 bg-white/95 border border-gray-200 rounded-lg shadow-sm px-2 py-1.5 text-xs" data-testid="active-filters" role="group" aria-label="Active map filters">
      <Filter className="w-3.5 h-3.5 text-gray-500" />
      <span className="text-gray-600">Showing only:</span>
      {area && <Chip label={area} remove={() => setAreaRange(ANY_AREA)} testid="active-filter-area" />}
      {zones.length > 0 && <span className="text-gray-600">{zones.length === 1 ? 'zoning district' : `${zones.length} zoning districts`}</span>}
      {zones.map(z => <Chip key={z} label={z} remove={() => applyZones(zones.filter(x => x !== z))} />)}
      {hidden.length > 0 && <Chip label={legendText} remove={() => showAllLegendClasses(colorMode)} removeLabel="Reset the legend" testid="active-filter-legend" />}
      <button type="button" onClick={() => { clearAllFilters(); reload([]); }} data-testid="filters-clear-all" className="ml-auto px-2 py-0.5 rounded border border-gray-300 text-gray-700 hover:bg-gray-50 focus-ring">
        Clear all
      </button>
    </div>
  );
};

function Chip({ label, remove, removeLabel, testid }: { label: string; remove: () => void; removeLabel?: string; testid?: string }) {
  return (
    <span className="inline-flex items-center gap-1 pl-2 pr-1 py-0.5 rounded-full bg-blue-50 text-blue-800 border border-blue-200" data-testid={testid}>
      {label}
      <button type="button" onClick={remove} aria-label={removeLabel ?? `Remove ${label} from the filter`} className="rounded-full hover:bg-blue-100 p-0.5 focus-ring">
        <X className="w-3 h-3" />
      </button>
    </span>
  );
}

export default ActiveFilters;
