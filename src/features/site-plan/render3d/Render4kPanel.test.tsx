import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Render4kPanel } from './Render4kPanel';
import { buildRenderJob } from './exportJob';
import type { RenderJob } from './exportJob';

vi.mock('../../../lib/supabase', () => ({ supabase: null }));

const cam = (id: 'street' | 'drone' | 'approach' | 'garage'): RenderJob['cameras'][number] => ({
  id, basis: `${id} basis`, position_ft: [0, -40, 5.5], target_ft: [0, 0, 5.5],
  focal_length_mm: 32, sensor_width_mm: 36, shift_y: 0, clip_ft: [1, 5000],
  aspect: 16 / 9, resolution: [3840, 2160],
});

const job: RenderJob = {
  schema_version: 1, units: 'ft', frame: 'local', origin: { lat_deg: 36, lon_deg: -86 },
  site: { parcel_id: '488278', scheme_id: 'opt-1', revision: 'deadbeef' },
  scheme_sha256: 'a'.repeat(64),
  appearance: { preset: 'daylight', style: 'urban', kit: 'kit-2', assets_sha256: 'b'.repeat(64), build: 'test', sha256: 'c'.repeat(64) },
  quantities: { buildings: 1, stories: [4], units: 30, stalls: 52, gross_sf: 54244 },
  glb: { file: 'scene.glb', sha256: 'd'.repeat(64), bytes: 12, units: 'metres', axes: 'x east, y up, z south' },
  mesh_groups: [{ id: 'building:1__brick', owner: 'building:1', slot: 'brick', triangles: 12 }],
  bounds_ft: { min: [0, 0, 0], max: [10, 20, 40], size: [10, 20, 40] },
  known: null,
  planting: { trees: [], shrubs: [], shared: [] },
  omitted: [],
  terrain: null,
  cameras: [cam('street'), cam('drone'), cam('approach'), cam('garage')],
  lighting: { sun_azimuth_deg: 120, sun_altitude_deg: 45, sun_date: 'jun21', solar_hour: 9, exposure_ev: 0, seed: 1, sky: 'sky.hdr', sky_rotation_deg: 0 },
  anchors: [],
  renderer: { preset: 'daylight', style: 'urban', asset_version: 'kit-2' },
};

vi.mock('./exportJob', async () => {
  const actual = await vi.importActual<typeof import('./exportJob')>('./exportJob');
  return {
    ...actual,
    buildRenderJob: vi.fn(async () => ({ glb: new ArrayBuffer(8), job })),
  };
});

const scene = {
  identity: { key: 'k', parcelId: '488278', schemeId: 'opt-1', planRevision: 'deadbeef', revision: 'deadbeef', appearanceRevision: 'app1' },
  buildings: [{ id: '1' }],
} as never;

const data = {} as never;

describe('Render4kPanel offline fallback', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('shows provenance and offline options when no render service is configured', async () => {
    render(
      <Render4kPanel
        data={data}
        scene={scene}
        style="urban"
        sunKey="jun21"
        sunHour={9}
        camera="street"
        onClose={() => undefined}
      />,
    );
    expect(screen.getByTestId('render-4k-preparing')).toBeTruthy();
    await waitFor(() => expect(screen.getByTestId('render-4k-provenance')).toBeTruthy(), { timeout: 5000 });
    expect(screen.getByTestId('render-4k-offline').textContent).toMatch(/No hosted Cycles service/);
    expect(screen.getByTestId('render-4k-offline').textContent).toMatch(/native 4K still/);
    expect(screen.getByTestId('render-4k-provenance').textContent).toContain('aaaaaaaa');
    expect(screen.getByTestId('render-4k-provenance').textContent).toMatch(/Public street/);
    expect(screen.getByTestId('render-4k-provenance').textContent).toMatch(/Garage \/ lot approach/);
    expect(screen.getByTestId('render-4k-export')).toBeTruthy();
    expect(screen.queryByText('Request render')).toBeNull();
  });
  it('starts native rendering without assembling a bundle and prepares Blender only on request', async () => {
    const captureNativeStill = vi.fn(async (): Promise<Blob> => { throw new Error('Device cannot allocate UHD'); });
    render(<Render4kPanel data={data} scene={scene} style="urban" sunKey="jun21" sunHour={9}
      camera="street" captureNativeStill={captureNativeStill} onClose={() => undefined} />);
    expect(screen.queryByTestId('render-4k-preparing')).toBeNull();
    fireEvent.click(screen.getByTestId('render-native-4k'));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/Device cannot allocate UHD/));
    expect(captureNativeStill).toHaveBeenCalledOnce();
    expect(buildRenderJob).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('render-4k-prepare-pack'));
    expect(await screen.findByTestId('render-4k-provenance')).toBeTruthy();
    expect(buildRenderJob).toHaveBeenCalledOnce();
  });

});
