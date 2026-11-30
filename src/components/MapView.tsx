import React, { useRef, useEffect, useCallback, useMemo } from 'react';
import 'mapbox-gl/dist/mapbox-gl.css';
import MapUnavailable from './MapUnavailable';
import { MAPBOX_TOKEN, MAP_STYLE, NASHVILLE_CENTER, SUPABASE_URL } from '../lib/mapbox';
import { currentParcelTilesMode, defaultManifestUrl, isMissingParcelTile, isRetryableParcelTileError, knownParcelManifest, loadParcelSource, newerParcelManifest, saveParcelManifest } from '../lib/parcelTiles';
import mapboxgl from 'mapbox-gl';
import { useActiveProject } from '../store/project';
import { useUIStore } from '../store/ui';
import { legendColorExpr, legendFilterExpr } from '../map/parcelLegend';
import { SelectedParcel } from '../types/parcel';


interface MapViewProps {
  onParcelClick: (parcel: SelectedParcel) => void;
  selectedParcelIds: string[];
  activeProjectId: string | null;
  activeProjectName: string | null;
}

const MapView = React.memo(function MapView({ 
  onParcelClick,
  selectedParcelIds,
  activeProjectId,
  activeProjectName
}: MapViewProps) {
  const mapRef = useRef<mapboxgl.Map | null>(null);
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const [containerError, setContainerError] = React.useState<string | null>(null);
  const [mapError, setMapError] = React.useState<string | null>(null);
  
  // Memoized filter calculations
  const { filterMode, zoningFilters } = useUIStore();
  const colorMode = useUIStore(s => s.colorMode);
  const legendHidden = useUIStore(s => s.legendHidden);
  const sizeFilter = useMemo(() => 
    filterMode === "large" ? [">=", ["to-number", ["get", "sqft"]], 5000] :
    filterMode === "huge"  ? [">=", ["to-number", ["get", "sqft"]], 20000] :
    true,
    [filterMode]
  );
  
  const zoningFilter = useMemo(() => {
    const zones = zoningFilters?.activeZones ?? [];
    return zones.length
      ? ["in", ["to-string", ["get", "zoning"]], ...zones]
      : true;
  }, [zoningFilters?.activeZones]);
  
  // the side legend's filter: only the classes of the colour mode on screen
  const legendFilter = useMemo(() => legendFilterExpr(colorMode, legendHidden[colorMode]), [colorMode, legendHidden]);
  const combinedFilter = useMemo(() => 
    ["all", sizeFilter, zoningFilter, legendFilter],
    [sizeFilter, zoningFilter, legendFilter]
  );
  // the parcel layers can be added after the filters were last applied (the
  // source waits for its manifest): they take the current filter when they arrive
  const combinedFilterRef = useRef(combinedFilter);
  combinedFilterRef.current = combinedFilter;

  // Create map once and add vector tiles
  useEffect(() => {
    if (mapRef.current) return; // prevent re-creation
    if (!mapContainerRef.current) return;
    
    const map = new mapboxgl.Map({
      container: mapContainerRef.current,
      style: MAP_STYLE,
      center: [NASHVILLE_CENTER.longitude, NASHVILLE_CENTER.latitude],
      zoom: NASHVILLE_CENTER.zoom,
      maxZoom: 17,
      transformRequest: (url) => {
        // NO headers on tile requests → no OPTIONS storms
        if (url.includes('/functions/v1/mvt-parcels')) {
          return { url }; // no headers -> no preflight
        }
        return undefined;
      }
    });

    // On-screen zoom buttons: parcels only render at zoom ≥ 14, and without
    // these the only way in is scroll-wheel — undiscoverable and unavailable
    // on some devices.
    map.addControl(new mapboxgl.NavigationControl({ showCompass: false }), 'top-right');

    map.on("load", async () => {
      // Which parcel tiles to read: the live edge tiles (legacy, the default) or a
      // published release of static tiles (candidate). See src/lib/parcelTiles.ts.
      const manifestUrl = import.meta.env.VITE_PARCEL_TILES_MANIFEST || defaultManifestUrl(SUPABASE_URL);
      const parcelSource = await loadParcelSource({ mode: currentParcelTilesMode(), manifestUrl, known: knownParcelManifest() });
      // a newer published release is noticed in the background and used from the next page load
      if (parcelSource.mode === 'candidate') {
        void newerParcelManifest({ manifestUrl, current: parcelSource.release }).then(m => { if (m) saveParcelManifest(m); });
      }
      if (mapRef.current !== map) return; // the map was taken down while the manifest loaded
      if (parcelSource.fallback) console.warn(`Parcel tiles: using the live edge tiles because ${parcelSource.fallback}.`);
      // what the page is drawing from, readable by a test or a reviewer without opening the console
      const host = map.getContainer();
      host.dataset.parcelTiles = parcelSource.mode;
      host.dataset.parcelTilesRelease = parcelSource.release ?? '';
      host.dataset.parcelTilesFallback = parcelSource.fallback ?? '';
      if (!map.getSource("parcels")) {
        map.addSource("parcels", {
          type: "vector",
          tiles: parcelSource.tiles,
          // Legacy: lot-level tiles only exist at z >= 14 (below that the tile RPC
          // refuses). Candidate: the release says its own zoom range and coverage.
          minzoom: parcelSource.minzoom,
          maxzoom: parcelSource.maxzoom,
          ...(parcelSource.bounds ? { bounds: parcelSource.bounds } : {}),
          ...(parcelSource.attribution ? { attribution: parcelSource.attribution } : {}),
          promoteId: parcelSource.promoteId
        });

        // A tile that failed with a server error is asked for again a few seconds
        // later, at most three times per minute: Mapbox does not retry it itself.
        let retries = 0, retryTimer: ReturnType<typeof setTimeout> | null = null;
        const retryWindow = setInterval(() => { retries = 0; }, 60000);
        map.once("remove", () => { clearInterval(retryWindow); if (retryTimer) clearTimeout(retryTimer); });

        // Listen for tile loading errors
        map.on("error", (e) => {
          if (isMissingParcelTile(e as never)) return; // an empty tile in the release, not a failure
          if (isRetryableParcelTileError(e as never) && !retryTimer && retries < 3) {
            retries += 1;
            retryTimer = setTimeout(() => {
              retryTimer = null;
              const src = map.getSource("parcels") as mapboxgl.VectorTileSource | undefined;
              if (src && mapRef.current === map) src.setTiles(parcelSource.tiles);
            }, 3000);
          }
          if (e.error?.message?.includes("parcels") || e.error?.message?.includes("mvt")) {
            console.error("Parcel tile error:", e.error);
          }
        });

        map.addLayer({
          id: "parcels-fill",
          type: "fill",
          source: "parcels",
          "source-layer": "parcels",  // must match ST_AsMVT layer name
          paint: { "fill-color": "#1d4ed8", "fill-opacity": 0.15 }
        });
        
        map.addLayer({
          id: "parcels-outline",
          type: "line",
          source: "parcels",
          "source-layer": "parcels",
          paint: { 
            "line-color": [
              "case",
              ["boolean", ["feature-state", "inProject"], false], "#f59e0b", // orange if selected
              "#1d4ed8" // default blue
            ],
            "line-width": 1
          }
        });
        
        map.setFilter("parcels-fill", combinedFilterRef.current as unknown as mapboxgl.FilterSpecification);
        map.setFilter("parcels-outline", combinedFilterRef.current as unknown as mapboxgl.FilterSpecification);

        // Mouse cursor for interactivity
        map.on("mouseenter", "parcels-fill", () => (map.getCanvas().style.cursor = "pointer"));
        map.on("mouseleave", "parcels-fill", () => (map.getCanvas().style.cursor = ""));
        
        // Click handler with robust validation - never sets 'unknown' parcels
        map.on("click", "parcels-fill", async (e) => {
          const hit = e.features?.[0] ?? map.queryRenderedFeatures(e.point, { layers: ["parcels-fill"] })[0];
          const { setDrawer, setSelectedParcel } = useUIStore.getState();
          const { activeProjectId, addParcel } = useActiveProject.getState();

          try {
            // Import supabase for the RPC call
            const { supabase } = await import('../lib/supabase');
            if (!supabase) {
              console.error('Supabase client not available');
              return;
            }

            let row = null;

            // 1) fast path via ogc_fid from tile
            const fid = Number((hit?.id as string | number) ?? hit?.properties?.ogc_fid);
            if (Number.isFinite(fid)) {
              const { data, error } = await supabase.rpc("get_parcel_by_id", { p_ogc_fid: fid });
              if (error) throw error;
              row = Array.isArray(data) ? data[0] : data;
            } else {
              // 2) fallback: point-in-polygon
              const { lng, lat } = e.lngLat;
              const { data, error } = await supabase.rpc("get_parcel_at_point", { lon: lng, lat });
              if (error) throw error;
              row = Array.isArray(data) ? data[0] : data;
            }

            // Bail if RPC failed or geometry missing
            if (!row?.geometry || !Array.isArray(row.geometry.coordinates) || !row.geometry.coordinates.length) {
              console.warn('Click had no parcel geometry; ignoring.');
              return;
            }

            const ogc_fid = row.ogc_fid ?? row.id ?? null;
            if (ogc_fid == null) {
              console.warn('Click had no valid parcel ID; ignoring.');
              return;
            }

            // Create validated parcel object with all available fields
            const parcel = {
              ogc_fid: String(ogc_fid),
              parcelnumb: row.parcelnumb ?? null,
              address: row.address ?? null,
              zoning: row.zoning ?? null,
              sqft: row.sqft ?? null,
              geometry: row.geometry, // GeoJSON (Polygon or MultiPolygon)
              // Include all additional fields from RPC response
              primary_owner: row.primary_owner ?? row.owner ?? null,
              owner: row.owner ?? row.primary_owner ?? null,
              usedesc: row.usedesc ?? null,
              yearbuilt: row.yearbuilt ?? null,
              deeded_acres: row.deeded_acres ?? null,
              parval: row.parval ?? null,
              landval: row.landval ?? null,
              improvval: row.improvval ?? null
            };

            if (activeProjectId) { 
              await addParcel(String(ogc_fid), parcel); 
              setDrawer("PROJECT"); 
            } else { 
              // Use the existing ParcelDrawer system
              onParcelClick(parcel);
            }

          } catch (err) { 
            console.error("parcel click failed", err); 
          }
        });

        // Debug click handler
        map.on("click", (e) => {
          const hit = map.queryRenderedFeatures(e.point, { layers: ["parcels-fill"] })[0];
          if (hit) {
            console.log("click →", { 
              id: hit.id, 
              props: hit.properties,
              source: hit.source,
              sourceLayer: hit.sourceLayer
            });
            console.log("Available properties:", Object.keys(hit.properties || {}));
          }
        });
      }
    })

    map.on('error', (e) => {
      if (isMissingParcelTile(e as never)) return; // an empty tile in the release, not a failure
      console.error('Map error:', e.error);
      if (e.error?.message?.includes('access token')) {
        setMapError('invalid-token');
      } else {
        setMapError('general-error');
      }
    });

    mapRef.current = map;

    return () => {
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
    };
  }, []); // Remove onParcelClick dependency to prevent map recreation

  // Project highlights - show selected parcels with orange outline
  const refreshProjectHighlights = useCallback(() => {
    const map = mapRef.current;
    if (!map || !map.getSource("parcels")) return;
    
    // Clear all feature states first
    if (map.querySourceFeatures) {
      const features = map.querySourceFeatures("parcels", { sourceLayer: "parcels" });
      features.forEach(feature => {
        if (feature.id) {
          map.setFeatureState(
            { source: "parcels", sourceLayer: "parcels", id: feature.id },
            { inProject: false }
          );
        }
      });
    }
    
    // Set selected parcels
    const selectedIds = useActiveProject.getState().selectedParcels;
    const ids = Array.isArray(selectedIds) ? selectedIds : Array.from(selectedIds || []);
    
    ids.forEach((id) => {
      const numericId = parseInt(id);
      if (Number.isFinite(numericId)) {
        map.setFeatureState(
          { source: "parcels", sourceLayer: "parcels", id: numericId },
          { inProject: true }
        );
      }
    });
  }, []);

  // A parcel opened from the search palette (or any `openParcelDrawer`
  // event) is centred and framed like one the user clicked (the scope's
  // P0.3, 2026-11-09): the drawer and the map agree on which parcel this is.
  useEffect(() => {
    const onOpen = (event: Event) => {
      const map = mapRef.current;
      const geom = (event as CustomEvent).detail?.geometry as { type?: string; coordinates?: unknown } | undefined;
      if (!map || !geom || !Array.isArray(geom.coordinates)) return;
      const rings: number[][][] = geom.type === 'MultiPolygon'
        ? (geom.coordinates as number[][][][]).flat()
        : (geom.coordinates as number[][][]);
      const pts = rings.flat().filter(p => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]));
      if (pts.length === 0) return;
      const lons = pts.map(p => p[0]); const lats = pts.map(p => p[1]);
      try {
        map.fitBounds([[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]], { padding: 120, maxZoom: 18, duration: 600 });
      } catch (e) {
        console.warn('centre on parcel failed', e);
      }
    };
    document.addEventListener('openParcelDrawer', onOpen);
    return () => document.removeEventListener('openParcelDrawer', onOpen);
  }, []);

  // Apply project highlights on mount and when selection changes
  useEffect(() => {
    // Initial application when map is ready
    const map = mapRef.current;
    if (map && map.isStyleLoaded()) {
      refreshProjectHighlights();
    } else if (map) {
      map.once('styledata', refreshProjectHighlights);
    }
    
    // Subscribe to selection changes
    const unsub = useActiveProject.subscribe(
      (s) => s.selectedParcels,
      refreshProjectHighlights
    );
    return () => unsub();
  }, [refreshProjectHighlights]);

  // Resize handler for layout changes
  useEffect(() => {
    const onResize = () => mapRef.current?.resize();
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  
  // Resize when drawer open/close state changes (only for layout-affecting drawers)
  useEffect(() => {
    const unsub = useUIStore.subscribe(
      (s) => s.openDrawer, 
      (newDrawer, prevDrawer) => {
        // Only resize for drawers that actually affect the layout (not parcel selection)
        if (newDrawer !== prevDrawer && newDrawer !== null) {
          // Use a longer delay to ensure the layout has settled
          setTimeout(() => {
            if (mapRef.current) {
              mapRef.current.resize();
            }
          }, 150);
        }
      }
    );
    return () => unsub();
  }, []);

  // Apply color styling based on mode
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    // Wait for map to be ready and layer to exist
    const applyColorMode = () => {
      if (!map.getLayer("parcels-fill")) {
        // Layer not ready yet, try again after a short delay
        setTimeout(applyColorMode, 100);
        return;
      }

      const mode = useUIStore.getState().colorMode; // 'size' | 'zoning'
      map.setPaintProperty(
        "parcels-fill",
        "fill-color",
        legendColorExpr(mode) as unknown as mapboxgl.Expression
      );
    };

    // Apply initial color mode
    if (map.isStyleLoaded()) {
      applyColorMode();
    } else {
      map.once('style.load', applyColorMode);
    }

    // Subscribe to future changes
    const unsub = useUIStore.subscribe(
      (s) => s.colorMode,
      (next) => {
        if (map.getLayer("parcels-fill")) {
          map.setPaintProperty(
            "parcels-fill",
            "fill-color",
            legendColorExpr(next) as unknown as mapboxgl.Expression
          );
        }
      }
    );
    
    return () => unsub();
  }, []);

  // Apply map filters based on UI state
  const applyMapFilters = useCallback(() => {
    const map = mapRef.current;
    if (!map) return;

    ["parcels-fill", "parcels-outline"].forEach((id) => {
      if (map.getLayer(id)) map.setFilter(id, combinedFilter as (string | number | boolean | null)[]);
    });
  }, [combinedFilter]);

  // Apply filters on mount and whenever UI filters change
  useEffect(() => {
    applyMapFilters();
  }, [applyMapFilters]);

  // Container height validation
  useEffect(() => {
    const el = mapContainerRef.current;
    if (!el) return;

    const check = () => {
      const h = el.clientHeight || 0;
      if (h < 1) setContainerError(`Map container has zero height. Container height: ${h}px`);
      else setContainerError(null);
    };

    const raf1 = requestAnimationFrame(() => requestAnimationFrame(check));
    const ro = new ResizeObserver(check);
    ro.observe(el);

    return () => {
      cancelAnimationFrame(raf1);
      ro.disconnect();
    };
  }, []);

  if (!MAPBOX_TOKEN) {
    return <MapUnavailable devHint="No map token is set. Add VITE_MAPBOX_TOKEN to the environment." />;
  }

  if (containerError) {
    return (
      <div className="flex-1 flex items-center justify-center bg-red-50">
        <div className="text-center p-8 max-w-md">
          <h3 className="text-lg font-semibold text-red-800 mb-2">
            Map Container Issue
          </h3>
          <p className="text-red-700 mb-4">
            {containerError}
          </p>
        </div>
      </div>
    );
  }

  if (mapError === 'invalid-token') {
    return <MapUnavailable devHint="The map token was rejected. Check VITE_MAPBOX_TOKEN." />;
  }

  return (
    <div 
      ref={mapContainerRef}
      className="relative w-full h-full flex-1 min-h-0"
      style={{ minHeight: 200 }}
      data-testid="map-container" 
      data-e2e="map-canvas"
    >
      {/* Map will be created in useEffect */}
    </div>
  );
});

export default MapView;