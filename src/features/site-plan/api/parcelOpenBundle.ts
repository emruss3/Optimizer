import { supabase } from '../../../lib/supabase';
import { withRpcDeadline, type RpcResult } from '../../../lib/rpcRetry';

type Part = 'frontage' | 'buildability' | 'permitted_uses' | 'unit_caps' | 'rules' | 'neighbors' | 'topo';
type Parts = Partial<Record<Part, unknown>>;

const OPEN_MS = 60_000;
const opens = new Map<number, { expires: number; parts: Promise<Parts | null> }>();
let flag: { expires: number; enabled: Promise<boolean> } | undefined;

// A stalled optimization must not block all seven readers until the server's statement timeout.
function request(fn: string, args: Record<string, number>, ms: number) {
  return withRpcDeadline<RpcResult<unknown>>(signal => {
    const call = supabase.rpc(fn, args);
    return call.abortSignal ? call.abortSignal(signal) : call;
  }, ms, 'Parcel lookup timed out');
}

async function loadParts(fid: number): Promise<Parts | null> {
  try {
    // Share the public boolean across opens. The bundle also checks the switch, returning null
    // if it has been turned off since the last check. Never read the configuration table.
    if (!flag || Date.now() >= flag.expires) {
      flag = {
        expires: Date.now() + OPEN_MS,
        enabled: request('fn_parcel_open_bundle_on', {}, 2000)
          .then(({ data, error }) => !error && data === true).catch(() => false),
      };
    }
    if (!(await flag.enabled)) return null;
    const { data, error } = await request('fn_parcel_open_bundle', { p_ogc_fid: fid }, 5000);
    if (error || !data || typeof data !== 'object') return null;
    const bundle = data as {
      bundle_version?: number; parcel_ogc_fid?: number;
      args?: { radius_ft?: number; rules_product?: string; typology?: string };
      parts?: Parts; errors?: Parts;
    };
    if (bundle.bundle_version !== 1 || bundle.parcel_ogc_fid !== fid ||
        bundle.args?.radius_ft !== 500 || bundle.args.rules_product !== 'single_family' ||
        bundle.args.typology !== 'multifamily' || !bundle.parts) return null;
    const parts = { ...bundle.parts };
    for (const part of Object.keys(bundle.errors ?? {})) delete parts[part as Part];
    return parts;
  } catch {
    return null;
  }
}

/** Prime only on a parcel open. Drawer prefetch and the planner may arrive in either order. */
export function startParcelOpen(fid: number): void {
  if (!supabase || !Number.isInteger(fid) || fid <= 0) return; // assemblages have negative IDs
  const now = Date.now();
  for (const [id, open] of opens) if (open.expires <= now) opens.delete(id);
  if (!opens.has(fid)) opens.set(fid, { expires: now + OPEN_MS, parts: loadParts(fid) });
}

// Check the fields the receiving readers rely on before trusting a bundled value.
function matchesPart(fid: number, part: Part, value: unknown): boolean {
  if (part === 'rules') return Array.isArray(value);
  if (!value || typeof value !== 'object' || Array.isArray(value) || 'error' in value) return false;
  if ('parcel_ogc_fid' in value && value.parcel_ogc_fid !== fid) return false;
  switch (part) {
    case 'buildability': return 'verdict' in value && typeof value.verdict === 'string';
    case 'frontage': return 'landlocked' in value && typeof value.landlocked === 'boolean';
    case 'topo': return 'grid' in value && !!value.grid && 'samples' in value && Array.isArray(value.samples) && value.samples.length > 0;
    case 'neighbors': return 'parcels' in value && Array.isArray(value.parcels)
      && 'roads' in value && Array.isArray(value.roads) && 'buildings' in value && Array.isArray(value.buildings);
    case 'permitted_uses': return 'as_of_right' in value || 'feasible_uses_as_of_right' in value || 'status' in value;
    case 'unit_caps': return 'district' in value || 'lots' in value || 'multifamily' in value || 'attached' in value;
  }
}

/** Retain each reader's own retry, projection and cache rules. A broken part costs one direct lookup. */
export async function readOpenPart(fid: number, part: Part, direct: () => PromiseLike<RpcResult<unknown>>): Promise<RpcResult<unknown>> {
  const open = opens.get(fid);
  if (open && open.expires > Date.now()) {
    const value = (await open.parts)?.[part];
    if (matchesPart(fid, part, value)) return { data: value, error: null };
  }
  return direct();
}
