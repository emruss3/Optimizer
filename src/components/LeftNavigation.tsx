import React from 'react';
import { Menu, X, Clock } from 'lucide-react';
import { useRecent } from '../lib/recentWork';
import { openParcel } from '../lib/parcelSearch';
import { useUIStore } from '../store/ui';
import MapControls from './MapControls';

export default function LeftNavigation() {
  const { leftNavOpen, setLeftNavOpen, isMobile } = useUIStore();
  // the parcel drawer covers a phone screen: its title and close button sit where the menu button would
  const drawerOpen = useUIStore(s => !!s.selectedParcel);
  
  // Props for MapControls - these would come from the map component
  const [parcelStats] = React.useState(null);
  // what this browser has actually opened: never sample activity
  const recent = useRecent().slice(0, 5);

  const NavContent = () => (
    <>
      {isMobile && (
        <div className="p-2 border-b border-gray-200 flex justify-end">
          <button
            onClick={() => setLeftNavOpen(false)}
            className="p-1 hover:bg-gray-100 rounded-lg lg:hidden focus-ring"
            aria-label="Close map tools"
            data-testid="nav-close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      )}

      <div className="flex-1 p-2 overflow-y-auto">
        {/* The single-item "Navigate / Map View" section is retired (map-to-underwriting brief, scope 4): this rail is
            the map's tools and the parcels opened recently. */}
        <div data-testid="map-controls">
          <MapControls parcelStats={parcelStats} />
        </div>

        {/* Recent: the parcels opened on this device */}
        <div className="mt-6" data-testid="nav-recent">
          <h3 className="px-3 text-xs font-semibold text-gray-500 uppercase tracking-wider mb-2">
            Recent parcels
          </h3>
          {recent.length === 0 ? (
            <p className="px-3 text-xs text-gray-500">Parcels you open on this device are listed here.</p>
          ) : (
            <div className="space-y-1">
              {recent.map(r => (
                <button
                  key={r.ogcFid}
                  onClick={() => openParcel(r, r.planned)}
                  className="w-full text-left px-3 py-2 text-sm text-gray-700 hover:bg-gray-100 rounded-lg flex items-start gap-2 focus-ring"
                >
                  <Clock className="w-3.5 h-3.5 mt-0.5 text-gray-400 flex-shrink-0" />
                  <span className="min-w-0">
                    <span className="block font-medium truncate">{r.address}</span>
                    <span className="block text-xs text-gray-500">{[r.zoning, r.planned ? 'plan' : 'parcel'].filter(Boolean).join(' · ')}</span>
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </>
  );

  return (
    <>
      {/* Mobile hamburger button */}
      {isMobile && !drawerOpen && (
        <button
          onClick={() => setLeftNavOpen(true)}
          aria-label="Open map tools"
          className="fixed top-4 left-4 z-50 p-2 bg-white rounded-lg shadow-md lg:hidden focus-ring"
          data-testid="mobile-hamburger"
        >
          <Menu className="w-5 h-5" />
        </button>
      )}

      {/* Mobile backdrop */}
      {isMobile && leftNavOpen && (
        <div 
          className="fixed inset-0 bg-black bg-opacity-50 z-10 lg:hidden pointer-events-none"
          onClick={() => setLeftNavOpen(false)}
        />
      )}

      {/* Navigation */}
      <nav 
        className={`
          bg-white border-r border-gray-200 flex flex-col z-10 pointer-events-auto
          ${isMobile 
            ? `fixed left-0 top-0 h-full w-80 transform transition-transform duration-300 ${
                leftNavOpen ? 'translate-x-0' : '-translate-x-full'
              } lg:relative lg:translate-x-0 lg:w-64`
            : 'relative w-64 h-full min-h-0'
          }
        `}
        data-testid="left-navigation"
      >
        <NavContent />
      </nav>
    </>
  );
}