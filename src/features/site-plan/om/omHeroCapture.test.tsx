import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { MassingData } from '../ui/massingData';
import type { OmHeroPack } from './omHero';
import { useOmHeroPack } from './omHeroCapture';

const renderShots = vi.hoisted(() => vi.fn());
vi.mock('../render3d/heroShots', () => ({ renderHeroShots: renderShots }));

const cover = { src: 'data:image/jpeg;base64,cover', w: 1600, h: 900 };
const street = { src: 'data:image/jpeg;base64,street', w: 1600, h: 900 };
const data = async () => ({} as MassingData);

afterEach(() => { vi.restoreAllMocks(); renderShots.mockReset(); });

it('retains a partial pack and sends completed slots back on retry', async () => {
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('test-browser');
  renderShots.mockImplementation(async (_, opts: { existing?: OmHeroPack; onShots: (p: OmHeroPack, partial: boolean) => void }) => {
    const partial = !opts.existing?.cover;
    const pack = partial ? { cover } : { ...opts.existing, street };
    opts.onShots(pack, partial);
    return pack;
  });
  const { result } = renderHook(() => useOmHeroPack({ active: false, revision: 'r1', modelData: data, site: null, sources: null }));
  await act(async () => { await result.current.ensure(1000); });
  expect(result.current.modelPartial).toBe(true);
  expect(result.current.pack.cover).toBe(cover);
  act(() => result.current.retryModel());
  await waitFor(() => expect(result.current.pack.street).toBe(street));
  expect(result.current.modelPartial).toBe(false);
  expect(renderShots.mock.calls[1]?.[1].existing.cover).toBe(cover);
});

it('refuses to finish a deck capture after the revision switches', async () => {
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('test-browser');
  let finish: (v: OmHeroPack) => void = () => {};
  renderShots.mockImplementation(() => new Promise<OmHeroPack>(resolve => { finish = resolve; }));
  const { result, rerender } = renderHook(({ revision }) => useOmHeroPack({
    active: false, revision, modelData: data, site: null, sources: null,
  }), { initialProps: { revision: 'r1' } });
  let expectFailure: Promise<unknown> | undefined;
  act(() => { expectFailure = expect(result.current.ensure(1000)).rejects.toThrow(/revision changed/i); });
  await waitFor(() => expect(renderShots).toHaveBeenCalledTimes(1));
  rerender({ revision: 'r2' });
  await act(async () => { finish({ cover }); await expectFailure; });
  expect(result.current.pack.cover).toBeUndefined();
});
