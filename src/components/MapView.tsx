import React, { useRef, useEffect, useCallback, useMemo } from 'react';
import 'mapbox-gl/dist/mapbox-gl.css';
import MapUnavailable from './MapUnavailable';
import { MAPBOX_TOKEN, MAP_STYLE, NASHVILLE_CENTER, SUPABASE_URL } from '../lib/mapbox';
import { currentParcelTilesMode, defaultManifestUrl, isMissingParcelTile, isRetryableParcelTileError, knownParcelManifest, loadParcelSource, newerParcelManifest, saveParcelManifest } from '../lib/parcelTiles';
import mapboxgl from 'mapbox-gl';
import { useActiveProject } from '../store/project';
import { useUIStore } from '../store/ui';
import { legendColorExpr, legendFilterExpr } from '../map/parcelLegend';
import { areaFilterExpr } from '../map/areaFilter';
import { latestOnly } from '../lib/latestOnly';
import { useAssembly, combinedBounds } from '../store/assembly';
import { rememberCamera, lastCamera, pushCamera, popCamera, drawerAwarePadding, geometryBounds, framingZoom, PARCEL_MIN_ZOOM, type Camera } from '../map/cameraMemory';
import { SelectedParcel } from '../types/parcel';


interface MapViewProps {
  onParcelClick: (parcel: SelectedParcel) => void;
  selectedParcelIds: string[];
  activeProjectId: string | null;
  activeProjectName: string | null;
  /** remount the map after a failure (Retry map) */
  onRetry?: () => void;
}

const MapView = React.memo(function MapView({ 
  onParcelClick,
  selectedParcelIds,
  activeProjectId,
  activeProjectName,
  onRetry,
}: MapViewProps) {
  const mapRef = useRef<mapboxgl.Map | null>(null);
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const [containerError, setContainerError] = React.useState<string | null>(null);
  const [mapError, setMapError] = React.useState<string | null>(null);
  const [zoomLow, setZoomLow] = React.useState(false);
  const [clickNote, setClickNote] = React.useState<{ text: string; retryFid?: number } | null>(null);
  const clickGate = useRef(latestOnly()).current;
  // the click handler is bound once; it reads the latest callback through this
  const onParcelClickRef = useRef(onParcelClick);
  onParcelClickRef.current = onParcelClick;
  
  // Memoized filter calculations
  const { areaRange, zoningFilters } = useUIStore();
  const colorMode = useUIStore(s => s.colorMode);
  const legendHidden = useUIStore(s => s.legendHidden);
  const sizeFilter = useMemo(() => areaFilterExpr(areaRange), [areaRange]);
  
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
    
    let map: mapboxgl.Map;
    try {
      map = new mapboxgl.Map({
        container: mapContainerRef.current,
        style: MAP_STYLE,
        // a remount (Retry map) comes back to the view the user had
        center: lastCamera()?.center ?? [NASHVILLE_CENTER.longitude, NASHVILLE_CENTER.latitude],
        zoom: lastCamera()?.zoom ?? NASHVILLE_CENTER.zoom,
        bearing: lastCamera()?.bearing ?? 0,
        pitch: lastCamera()?.pitch ?? 0,
        maxZoom: 17,
        transformRequest: (url) => {
          // NO headers on tile requests → no OPTIONS storms
          if (url.includes('/functions/v1/mvt-parcels')) {
            return { url }; // no headers -> no preflight
          }
          return undefined;
        }
      });
    } catch (error) {
      console.warn('Parcel map could not initialize', error);
      setMapError('general-error');
      return;
    }

    // On-screen zoom buttons: parcels only render at zoom ≥ 14, and without
    // these the only way in is scroll-wheel — undiscoverable and unavailable
    // on some devices.
    // Bottom left, not top right: the parcel drawer covers the right edge (map page brief 12-01, item 3)
    map.addControl(new mapboxgl.NavigationControl({ showCompass: false }), 'bottom-left');
    const noteCamera = () => {
      const c = map.getCenter();
      rememberCamera({ center: [c.lng, c.lat], zoom: map.getZoom(), bearing: map.getBearing(), pitch: map.getPitch() });
      setZoomLow(map.getZoom() < PARCEL_MIN_ZOOM);
    };
    map.on('moveend', noteCamera);
    map.on('load', noteCamera);

    const loadParcelLayers = async () => {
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
          paint: {
            "fill-color": ["case", ["boolean", ["feature-state", "active"], false], "#dc2626", ["boolean", ["feature-state", "inTray"], false], "#7c3aed", "#1d4ed8"],
            "fill-opacity": ["case", ["boolean", ["feature-state", "active"], false], 0.3, ["boolean", ["feature-state", "inTray"], false], 0.3, 0.15],
          }
        });
        
        map.addLayer({
          id: "parcels-outline",
          type: "line",
          source: "parcels",
          "source-layer": "parcels",
          paint: { 
            "line-color": [
              "case",
              ["boolean", ["feature-state", "active"], false], "#dc2626", // the parcel open in the drawer
              ["boolean", ["feature-state", "inTray"], false], "#7c3aed", // in the assembly tray
              ["boolean", ["feature-state", "inProject"], false], "#f59e0b", // orange if selected
              "#1d4ed8" // default blue
            ],
            "line-width": [
              "case",
              ["boolean", ["feature-state", "active"], false], 3,
              ["boolean", ["feature-state", "inTray"], false], 2.5,
              1
            ]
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
          // A then B clicked quickly: only the newest click may open its parcel, however the lookups finish
          const isCurrent = clickGate.next();
          setClickNote(null);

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
              // a tile hit with a fid but no outline from the lookup: say so, and offer the record through search
              if (isCurrent() && row && !row.geometry) {
                setClickNote({ text: `Parcel ${row.parcelnumb ?? fid} has no outline on record, so it cannot open from the map. Search its address or parcel ID to see the assessor record.` });
                return;
              }
            } else {
              // 2) fallback: point-in-polygon
              const { lng, lat } = e.lngLat;
              const { data, error } = await supabase.rpc("get_parcel_at_point", { lon: lng, lat });
              if (error) throw error;
              row = Array.isArray(data) ? data[0] : data;
            }

            if (!isCurrent()) return; // a newer click took over while this one looked up
            if (!row?.geometry || !Array.isArray(row.geometry.coordinates) || !row.geometry.coordinates.length) {
              setClickNote({ text: 'No parcel record was found where you clicked. Try clicking inside the outline, or search by address or parcel ID.' });
              return;
            }

            const ogc_fid = row.ogc_fid ?? row.id ?? null;
            if (ogc_fid == null) {
              setClickNote({ text: 'That parcel has no id on record, so it cannot open. Search by address or parcel ID instead.' });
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

            // One meaning per mode (map page brief 12-01, item 1): while assembling, a click toggles the parcel in the
            // tray; otherwise it inspects, with or without an open project. Adding to a project is an explicit button.
            const tray = useAssembly.getState();
            if (tray.active) {
              if (tray.parcels.some(p => p.id === String(ogc_fid))) tray.remove(String(ogc_fid));
              else tray.add(parcel);
            } else {
              onParcelClickRef.current(parcel);
            }

          } catch (err) { 
            if (!isCurrent()) return;
            console.error("parcel click failed", err);
            const fidForRetry = Number((hit?.id as string | number) ?? hit?.properties?.ogc_fid);
            setClickNote({
              text: `The parcel did not load (${err instanceof Error ? err.message : 'lookup failed'}).`,
              ...(Number.isFinite(fidForRetry) ? { retryFid: fidForRetry } : {}),
            });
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
    };
    map.on('load', () => {
      void loadParcelLayers().catch(error => {
        if (mapRef.current !== map) return;
        console.warn('Parcel map layers could not be prepared', error);
        setMapError('general-error');
      });
    });
    const onMapContextLost = () => {
      if (mapRef.current === map) setMapError('general-error');
    };
    map.getCanvas().addEventListener('webglcontextlost', onMapContextLost);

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
      map.getCanvas().removeEventListener('webglcontextlost', onMapContextLost);
      if (mapRef.current === map) mapRef.current = null;
      try { map.remove(); } catch (error) { console.warn('Parcel map could not finish cleanup', error); }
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
  // Search sends only the parcel's id: the boundary arrives with the opened parcel, and the map frames it then (audit
  // db04c14: after search opened Vantage the map still said "Zoom in to see parcels"). Never stops short of the zoom at
  // which parcels draw, so the parcel is visible beside the drawer.
  const pendingFitRef = useRef<string | null>(null);
  useEffect(() => {
    const frame = (geom: { type?: string; coordinates?: unknown } | null | undefined): boolean => {
      const map = mapRef.current;
      const bounds = geometryBounds(geom);
      if (!map || !bounds) return false;
      try {
        pushCamera(lastCamera());
        // the drawer opens over the right edge: frame the parcel in the part of the map still visible
        const padding = drawerAwarePadding(map.getContainer().clientWidth, true);
        const cam = typeof map.cameraForBounds === 'function' ? map.cameraForBounds(bounds, { padding, maxZoom: 18 }) : null;
        if (cam && cam.center && typeof cam.zoom === 'number') map.easeTo({ center: cam.center, zoom: framingZoom(cam.zoom), bearing: 0, duration: 600 });
        else map.fitBounds(bounds, { padding, maxZoom: 18, duration: 600 });
        return true;
      } catch (e) {
        console.warn('centre on parcel failed', e);
        return false;
      }
    };
    const onOpen = (event: Event) => {
      const detail = (event as CustomEvent).detail as { ogc_fid?: string | number; geometry?: { type?: string; coordinates?: unknown }; keepCamera?: boolean } | undefined;
      if (!detail || detail.keepCamera) { pendingFitRef.current = null; return; }
      if (frame(detail.geometry)) { pendingFitRef.current = null; return; }
      pendingFitRef.current = detail.ogc_fid != null ? String(detail.ogc_fid) : null;
    };
    const unsub = useUIStore.subscribe((st, prev) => {
      const sp = st.selectedParcel;
      if (!pendingFitRef.current || !sp || sp === prev.selectedParcel || String(sp.ogc_fid) !== pendingFitRef.current) return;
      if (frame(sp.geometry as { type?: string; coordinates?: unknown } | undefined)) pendingFitRef.current = null;
    });
    document.addEventListener('openParcelDrawer', onOpen);
    return () => { document.removeEventListener('openParcelDrawer', onOpen); unsub(); };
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

  // The open parcel and the assembly tray's parcels stand out from the other outlines (brief, scope 4)
  useEffect(() => {
    let prevActive: number | null = null;
    let prevTray: number[] = [];
    const apply = () => {
      const map = mapRef.current;
      if (!map || !map.getSource("parcels")) return;
      const ref = (id: number) => ({ source: "parcels", sourceLayer: "parcels", id });
      const active = Number(useUIStore.getState().selectedParcel?.ogc_fid);
      const tray = useAssembly.getState().parcels.map(p => Number(p.id)).filter(Number.isFinite);
      try {
        if (prevActive != null && prevActive !== active) map.setFeatureState(ref(prevActive), { active: false });
        prevTray.filter(id => !tray.includes(id)).forEach(id => map.setFeatureState(ref(id), { inTray: false }));
        if (Number.isFinite(active)) map.setFeatureState(ref(active), { active: true });
        tray.forEach(id => map.setFeatureState(ref(id), { inTray: true }));
      } catch { /* the source is not ready yet; the next change applies it */ }
      prevActive = Number.isFinite(active) ? active : null;
      prevTray = tray;
    };
    const map = mapRef.current;
    if (map?.isStyleLoaded()) apply(); else map?.once('idle', apply);
    const u1 = useUIStore.subscribe(apply);
    const u2 = useAssembly.subscribe(apply);
    return () => { u1(); u2(); };
  }, []);

  // Cancel on the assembly tray returns the camera to where it was when the tray started (brief item 1)
  useEffect(() => useAssembly.subscribe((st, prev) => {
    if (!st.restore || st.restore === prev.restore || !st.restore.camera) return;
    mapRef.current?.easeTo({ ...st.restore.camera, duration: 500 });
  }), []);

  // Fit selection and Previous view (brief item 3)
  const fitSelection = () => {
    const map = mapRef.current;
    if (!map) return;
    const tray = useAssembly.getState();
    const open = useUIStore.getState().selectedParcel;
    const geoms = tray.active && tray.parcels.length ? tray.parcels.map(p => p.geometry) : [open?.geometry];
    const b = combinedBounds(geoms);
    if (!b) return;
    pushCamera(lastCamera());
    map.fitBounds(b, { padding: drawerAwarePadding(map.getContainer().clientWidth, !!open), maxZoom: 18, duration: 500 });
  };
  const previousView = () => {
    const c: Camera | null = popCamera();
    if (c) mapRef.current?.easeTo({ ...c, duration: 500 });
  };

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
    return <MapUnavailable devHint="No map token is set. Add VITE_MAPBOX_TOKEN (or VITE_MAPBOX_ACCESS_TOKEN / VITE_MAPBOX_API_KEY) to the environment." />;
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
    return <MapUnavailable devHint="The map token was rejected. Check VITE_MAPBOX_TOKEN (or VITE_MAPBOX_ACCESS_TOKEN / VITE_MAPBOX_API_KEY)." {...(onRetry ? { onRetry } : {})} />;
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
      {/* Fit selection / Previous view sit beside the zoom buttons, clear of the drawer */}
      <div className="absolute bottom-9 left-12 z-10 flex gap-1" data-testid="map-view-tools">
        <button type="button" onClick={fitSelection} className="rounded border border-gray-300 bg-white/95 px-2 py-1 text-xs font-medium text-gray-800 shadow-sm hover:bg-gray-50 focus-ring" data-testid="map-fit-selection" title="Zoom to the open parcel, or to the parcels being assembled">
          Fit selection
        </button>
        <button type="button" onClick={previousView} className="rounded border border-gray-300 bg-white/95 px-2 py-1 text-xs font-medium text-gray-800 shadow-sm hover:bg-gray-50 focus-ring" data-testid="map-previous-view" title="Go back to the view before the last zoom to a parcel">
          Previous view
        </button>
      </div>
      {zoomLow && mapError !== 'general-error' && (
        // not the same as no parcels matching the filters, nor a tile failure
        <div className="pointer-events-none absolute left-1/2 top-14 z-10 -translate-x-1/2 rounded-full bg-gray-900/80 px-3 py-1 text-xs font-medium text-white" role="status" data-testid="map-zoom-in">
          Zoom in to see parcels
        </div>
      )}
      {clickNote && (
        <div className="absolute left-1/2 top-24 z-20 w-[min(28rem,calc(100%-1.5rem))] -translate-x-1/2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 shadow" role="alert" data-testid="map-click-note">
          <p>{clickNote.text}</p>
          <div className="mt-1.5 flex gap-3">
            {clickNote.retryFid != null && (
              <button type="button" className="font-medium text-blue-700 underline focus-ring" data-testid="map-click-retry"
                onClick={() => { const fid = clickNote.retryFid; setClickNote(null); document.dispatchEvent(new CustomEvent('openParcelDrawer', { detail: { ogc_fid: fid } })); }}>
                Try again
              </button>
            )}
            <button type="button" className="text-gray-700 underline focus-ring" onClick={() => setClickNote(null)}>Dismiss</button>
          </div>
        </div>
      )}
      {mapError === 'general-error' && (
        // the basemap or its tiles failed after the map started: search, the drawer and the planner still work
        <div className="absolute left-1/2 top-14 z-10 w-[min(24rem,calc(100%-1.5rem))] -translate-x-1/2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 shadow" role="status" data-testid="map-tiles-failed">
          <p className="font-medium">Part of the map did not load.</p>
          <p className="mt-0.5">Parcels may be missing from the map; that does not mean none match your filters. Search by address or parcel ID still works.</p>
          {onRetry && <button type="button" onClick={onRetry} className="mt-1.5 font-medium text-blue-700 underline focus-ring" data-testid="map-retry">Retry map</button>}
        </div>
      )}
    </div>
  );
});

export default MapView;