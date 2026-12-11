import mapboxgl from 'mapbox-gl';
import { MAPBOX_TOKEN } from './mapboxToken';

export { MAPBOX_TOKEN } from './mapboxToken';

export const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL;
export const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY;

mapboxgl.accessToken = MAPBOX_TOKEN || '';

export const NASHVILLE_CENTER = {
  longitude: -86.7816,
  latitude: 36.1627,
  zoom: 12
};

export const MAP_STYLE = 'mapbox://styles/mapbox/light-v11';

// Edge function tile endpoint
export const PARCELS_TILE_URL =
  "https://okxrvetbzpoazrybhcqj.supabase.co/functions/v1/mvt-parcels?z={z}&x={x}&y={y}";
