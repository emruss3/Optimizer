/**
 * Market comps on a real map (owner, 12-01: "We should have a Mapbox map in here that can zoom and show satellite").
 * The subject parcel and each rent comp at its recorded latitude and longitude, numbered as in the comps table, blue when
 * it counts toward the recommendation and grey when it is outside the radius or excluded. Streets or satellite, zoom
 * and pan; the view opens fitted to every point. Uses the app's Mapbox token and library (lib/mapbox).
 */
import React, { useEffect, useRef, useState } from 'react';
import mapboxgl from 'mapbox-gl';
import 'mapbox-gl/dist/mapbox-gl.css';
import { MAPBOX_TOKEN, MAP_STYLE } from '../../../lib/mapbox';
import { webGL2Available } from '../render3d/quality';

export interface CompPin { id: number; n: number; lat: number; lon: number; label: string; inSet: boolean }

const SATELLITE_STYLE = 'mapbox://styles/mapbox/satellite-streets-v12';

export const CompsMap: React.FC<{ subject: { lat: number; lon: number; label: string }; comps: CompPin[]; radiusMi: number }> = ({ subject, comps, radiusMi }) => {
  const box = useRef<HTMLDivElement | null>(null);
  const map = useRef<mapboxgl.Map | null>(null);
  const markers = useRef<mapboxgl.Marker[]>([]);
  const [satellite, setSatellite] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const supported = !!MAPBOX_TOKEN && webGL2Available() !== false;

  useEffect(() => {
    if (unavailable || !supported || !box.current || !MAPBOX_TOKEN) return;
    mapboxgl.accessToken = MAPBOX_TOKEN;
    let m: mapboxgl.Map | undefined;
    try {
      m = new mapboxgl.Map({ container: box.current, style: MAP_STYLE, center: [subject.lon, subject.lat], zoom: 13, attributionControl: true, cooperativeGestures: true });
      m.addControl(new mapboxgl.NavigationControl({ showCompass: false }), 'top-right');
      m.addControl(new mapboxgl.ScaleControl({ unit: 'imperial' }), 'bottom-left');
    } catch (error) {
      m?.remove();
      console.warn('Comparable map could not initialize', error);
      setUnavailable(true);
      return;
    }
    map.current = m;
    const onContextLost = () => setUnavailable(true);
    const container = box.current;
    container.addEventListener('webglcontextlost', onContextLost, true);
    return () => {
      container.removeEventListener('webglcontextlost', onContextLost, true);
      markers.current.forEach(x => x.remove()); markers.current = []; m.remove(); map.current = null;
    };
  }, [subject.lat, subject.lon, unavailable, supported]);

  useEffect(() => {
    const m = map.current;
    if (!m) return;
    markers.current.forEach(x => x.remove());
    const pin = (html: string, cls: string, title: string) => { const el = document.createElement('div'); el.className = cls; el.innerHTML = html; el.title = title; return el; };
    markers.current = [
      ...comps.map(c => new mapboxgl.Marker({ element: pin(String(c.n), `flex h-6 w-6 items-center justify-center rounded-full border-2 border-white text-[11px] font-semibold text-white shadow ${c.inSet ? 'bg-blue-600' : 'bg-gray-400'}`, `${c.n} ${c.label}${c.inSet ? '' : ' · not in the recommendation'}`) })
        .setLngLat([c.lon, c.lat]).setPopup(new mapboxgl.Popup({ offset: 14, closeButton: false }).setText(`${c.n} ${c.label}`)).addTo(m)),
      new mapboxgl.Marker({ element: pin('S', 'flex h-7 w-7 items-center justify-center rounded border-2 border-white bg-gray-900 text-[12px] font-bold text-white shadow-md', subject.label) })
        .setLngLat([subject.lon, subject.lat]).addTo(m),
    ];
    const b = new mapboxgl.LngLatBounds([subject.lon, subject.lat], [subject.lon, subject.lat]);
    for (const c of comps) b.extend([c.lon, c.lat]);
    m.fitBounds(b, { padding: 48, maxZoom: 15, duration: 0 });
  }, [comps, subject.lat, subject.lon, subject.label]);

  useEffect(() => { map.current?.setStyle(satellite ? SATELLITE_STYLE : MAP_STYLE); }, [satellite]);

  if (unavailable || !supported) return (
    <p role="status" className="mb-3 rounded border border-gray-200 bg-gray-50 p-3 text-sm text-gray-700" data-testid="fin5-comps-map-unavailable">
      Map unavailable. You can still use the comparable properties in the table below.
    </p>
  );

  return (
    <div className="relative mb-3 overflow-hidden rounded-lg border border-gray-200" data-testid="fin5-comps-map">
      <div ref={box} className="h-80 w-full" role="region" aria-label={`Map of the subject parcel and rent comps within ${radiusMi} miles`} />
      <div className="absolute left-2 top-2 flex overflow-hidden rounded-md border border-gray-300 bg-white text-[12px] font-semibold shadow-sm" role="group" aria-label="Map style">
        {([['Map', false], ['Satellite', true]] as const).map(([label, sat]) => (
          <button key={label} type="button" aria-pressed={satellite === sat} onClick={() => setSatellite(sat)}
            className={`px-2.5 py-1 ${satellite === sat ? 'bg-blue-50 text-blue-700' : 'text-gray-700 hover:bg-gray-50'}`} data-testid={`fin5-comps-map-${label.toLowerCase()}`}>{label}</button>
        ))}
      </div>
      <div className="absolute bottom-7 right-2 rounded bg-white/90 px-2 py-1 text-[11px] text-gray-700 shadow-sm">
        <span className="mr-2"><i className="mr-1 inline-block h-2.5 w-2.5 rounded-full bg-blue-600 align-middle" />In the recommendation</span>
        <span className="mr-2"><i className="mr-1 inline-block h-2.5 w-2.5 rounded-full bg-gray-400 align-middle" />Outside {radiusMi} mi or excluded</span>
        <span><i className="mr-1 inline-block h-2.5 w-2.5 rounded-sm bg-gray-900 align-middle" />Subject</span>
      </div>
    </div>
  );
};

export default CompsMap;
