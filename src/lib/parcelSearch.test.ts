import { describe, it, expect, vi, beforeEach } from 'vitest';

const { from, or, rpc, abortSignal, legacyAbortSignal, hasSession } = vi.hoisted(() => ({
  from: vi.fn(), or: vi.fn(), rpc: vi.fn(), abortSignal: vi.fn(), legacyAbortSignal: vi.fn(),
  hasSession: vi.fn(async () => false),
}));
vi.mock('./supabase', () => ({ supabase: { from, rpc } }));
vi.mock('./authSession', () => ({ hasSession }));
import { acresLabel, nearestOnStreet, sameStreet, searchParcels, SEARCH_TIMEOUT_MS } from './parcelSearch';

describe('searchParcels', () => {
  beforeEach(() => {
    hasSession.mockReset().mockResolvedValue(false);
    from.mockReset().mockReturnValue({ select: () => ({ or }) });
    or.mockReset().mockReturnValue({ limit: () => ({ abortSignal: legacyAbortSignal }) });
    rpc.mockReset().mockReturnValue({ abortSignal });
    abortSignal.mockReset().mockResolvedValue({ data: [], error: null });
    legacyAbortSignal.mockReset().mockResolvedValue({ data: [], error: null });
  });

  it('uses the indexed RPC and retains literal apostrophes and APN formatting', async () => {
    await searchParcels("12 O'Brien% St, (rear)", 7);
    await searchParcels('116 02 0 020.00');
    expect(rpc).toHaveBeenNthCalledWith(1, 'find_planner_parcels', { p_query: "12 O'Brien St rear", p_limit: 7 });
    expect(rpc).toHaveBeenNthCalledWith(2, 'find_planner_parcels', { p_query: '116 02 0 020.00', p_limit: 10 });
    expect(from).not.toHaveBeenCalled();
  });

  it('retains the legacy filters only where the RPC is not deployed', async () => {
    abortSignal.mockResolvedValue({ data: null, error: { code: 'PGRST202' } });
    await searchParcels('116 02 0 020.00');
    expect(or.mock.calls[0]?.[0]).toContain('parcelnumb_no_formatting.ilike.%11602002000%');
    await searchParcels("12 O'Brien% St, (rear)");
    expect(or.mock.calls[1]?.[0]).toContain('address.ilike.%12 O_Brien St rear%');
  });

  it('reports database errors without falling back to an unindexed search', async () => {
    abortSignal.mockResolvedValue({ data: null, error: { code: '57014', message: 'statement timeout' } });
    await expect(searchParcels('12 Main St')).rejects.toThrow('statement timeout');
    expect(from).not.toHaveBeenCalled();
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it('recovers an indexed lookup after a transient statement timeout', async () => {
    abortSignal.mockResolvedValueOnce({ data: null, error: { code: '57014' } })
      .mockResolvedValueOnce({ data: [{ ogc_fid: 1, address: '7610 CHIPMUNK LN', parcelnumb: '01', zoning: 'RS5' }], error: null });
    await expect(searchParcels('7610 Chipmunk Ln')).resolves.toMatchObject([{ ogcFid: 1 }]);
    expect(rpc).toHaveBeenCalledTimes(2);
    expect(abortSignal.mock.calls[0]?.[0]).toBe(abortSignal.mock.calls[1]?.[0]);
    expect(from).not.toHaveBeenCalled();
  });

  it('returns both parcels that share an address', async () => {
    const row = { ogc_fid: 1, address: '0 MAIN ST', parcelnumb: '012', zoning: null };
    abortSignal.mockResolvedValue({ data: [row, { ...row, ogc_fid: 2 }], error: null });
    const hits = await searchParcels('0 Main St');
    expect(hits.map(p => p.ogcFid)).toEqual([1, 2]);
    expect(hits[0]?.parcelNumber).toBe('012');
  });

  it('LIVE-10: same-address ties sort largest-first (0 Martingale Dr)', async () => {
    hasSession.mockResolvedValue(true);
    abortSignal.mockResolvedValue({
      data: [
        { ogc_fid: 1, address: '0 MARTINGALE DR', parcelnumb: 'a', zoning: 'R10' },
        { ogc_fid: 680719, address: '0 MARTINGALE DR', parcelnumb: 'b', zoning: 'R10' },
        { ogc_fid: 3, address: '0 MARTINGALE DR', parcelnumb: 'c', zoning: 'AG' },
      ],
      error: null,
    });
    const acresAbort = vi.fn().mockResolvedValue({
      data: [
        { ogc_fid: 1, deeded_acres: 0.044 },
        { ogc_fid: 680719, deeded_acres: 70.73 },
        { ogc_fid: 3, deeded_acres: 1.2 },
      ],
      error: null,
    });
    from.mockReturnValue({ select: () => ({ in: () => ({ abortSignal: acresAbort }), or }) });
    const hits = await searchParcels('0 MARTINGALE DR');
    expect(hits.map(h => h.ogcFid)).toEqual([680719, 3, 1]);
    expect(hits[0]).toMatchObject({ acres: 70.73 });
    expect(acresLabel(hits[0]!.acres)).toBe('70.73 ac');
  });

  it('LIVE-10: a pinned parcel-ID hit stays first even when a neighbour is larger', async () => {
    hasSession.mockResolvedValue(true);
    const idAbort = vi.fn().mockResolvedValue({
      data: [{ ogc_fid: 675423, address: '0 DELK AVE', parcelnumb: '08110007300', zoning: 'RS5' }],
      error: null,
    });
    abortSignal.mockResolvedValue({
      data: [
        { ogc_fid: 99, address: '100 BIG LOT RD', parcelnumb: 'x', zoning: 'AG' },
        { ogc_fid: 675423, address: '0 DELK AVE', parcelnumb: '08110007300', zoning: 'RS5' },
      ],
      error: null,
    });
    const acresAbort = vi.fn().mockResolvedValue({
      data: [
        { ogc_fid: 675423, deeded_acres: 0.2 },
        { ogc_fid: 99, deeded_acres: 80 },
      ],
      error: null,
    });
    from.mockReturnValue({
      select: () => ({
        eq: () => ({ limit: () => ({ abortSignal: idAbort }) }),
        in: () => ({ abortSignal: acresAbort }),
        or,
      }),
    });
    const hits = await searchParcels('675423');
    expect(hits.map(h => h.ogcFid)).toEqual([675423, 99]);
    expect(hits[0]).toMatchObject({ ogcFid: 675423, acres: 0.2 });
    expect(hits[1]).toMatchObject({ ogcFid: 99, acres: 80 });
  });

  it('LIVE-10: signed-out search leaves acres off and keeps RPC order', async () => {
    abortSignal.mockResolvedValue({
      data: [
        { ogc_fid: 1, address: '0 MARTINGALE DR', parcelnumb: 'a', zoning: 'R10' },
        { ogc_fid: 680719, address: '0 MARTINGALE DR', parcelnumb: 'b', zoning: 'R10' },
      ],
      error: null,
    });
    const hits = await searchParcels('0 MARTINGALE DR');
    expect(hits.map(h => h.ogcFid)).toEqual([1, 680719]);
    expect(hits[0]?.acres).toBeUndefined();
    expect(from).not.toHaveBeenCalled();
  });

  it('aborts the HTTP request when the search times out', async () => {
    vi.useFakeTimers();
    try {
      abortSignal.mockReturnValue(new Promise(() => {}));
      const pending = expect(searchParcels('12 Main St')).rejects.toThrow('no answer after 12 seconds');
      await vi.advanceTimersByTimeAsync(SEARCH_TIMEOUT_MS);
      await pending;
      expect(abortSignal.mock.calls[0]?.[0].aborted).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('aborts a superseded request without waiting for the deadline', async () => {
    abortSignal.mockReturnValue(new Promise(() => {}));
    const controller = new AbortController();
    const pending = expect(searchParcels('12 Main', 10, controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
    controller.abort();
    await pending;
    expect(abortSignal.mock.calls[0]?.[0].aborted).toBe(true);
  });

  it('does not search on a single character', async () => {
    expect(await searchParcels('a')).toEqual([]);
    expect(rpc).not.toHaveBeenCalled();
    expect(from).not.toHaveBeenCalled();
  });
});

describe('searchParcels: app parcel ID and assessor-style street words (audit 9379472 F7)', () => {
  beforeEach(() => {
    abortSignal.mockReset().mockResolvedValue({ data: [], error: null });
    rpc.mockReset().mockReturnValue({ abortSignal });
  });

  it('finds the parcel by its app ID and puts it first', async () => {
    const eqLimit = vi.fn().mockReturnValue({ abortSignal: vi.fn().mockResolvedValue({ data: [{ ogc_fid: 675423, address: '0 DELK AVE', parcelnumb: '08110007300', zoning: 'RS5' }], error: null }) });
    from.mockReset().mockReturnValue({ select: () => ({ eq: () => ({ limit: eqLimit }) }) });
    const hits = await searchParcels('675423', 10, new AbortController().signal);
    expect(hits[0]).toMatchObject({ ogcFid: 675423, address: '0 DELK AVE', parcelNumber: '08110007300' });
  });

  it('starts the APN lookup during a stalled exact ID request and returns its answer at the bound', async () => {
    vi.useFakeTimers();
    try {
      const exact = vi.fn().mockReturnValue(new Promise(() => {}));
      from.mockReset().mockReturnValue({ select: () => ({ eq: () => ({ limit: () => ({ abortSignal: exact }) }) }) });
      abortSignal.mockResolvedValue({ data: [{ ogc_fid: 2, address: '0 MAIN ST', parcelnumb: '662597', zoning: 'R80' }], error: null });
      const result = expect(searchParcels('662597')).resolves.toMatchObject([{ ogcFid: 2, parcelNumber: '662597' }]);
      expect(rpc).toHaveBeenCalledWith('find_planner_parcels', { p_query: '662597', p_limit: 10 });
      await vi.advanceTimersByTimeAsync(SEARCH_TIMEOUT_MS);
      await result;
      expect(exact.mock.calls[0]?.[0].aborted).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps a confirmed exact ID even if the broader numeric lookup times out', async () => {
    vi.useFakeTimers();
    try {
      const exact = vi.fn().mockResolvedValue({ data: [{ ogc_fid: 662597, address: '7610 CHIPMUNK LN', parcelnumb: '113140A00400CO', zoning: 'R80' }], error: null });
      from.mockReset().mockReturnValue({ select: () => ({ eq: () => ({ limit: () => ({ abortSignal: exact }) }) }) });
      abortSignal.mockReturnValue(new Promise(() => {}));
      const result = expect(searchParcels('662597')).resolves.toMatchObject([{ ogcFid: 662597 }]);
      await vi.advanceTimersByTimeAsync(SEARCH_TIMEOUT_MS);
      await result;
      expect(abortSignal.mock.calls[0]?.[0].aborted).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('cancels both numeric paths when the query is replaced', async () => {
    const exact = vi.fn().mockReturnValue(new Promise(() => {}));
    from.mockReset().mockReturnValue({ select: () => ({ eq: () => ({ limit: () => ({ abortSignal: exact }) }) }) });
    abortSignal.mockReturnValue(new Promise(() => {}));
    const ctl = new AbortController();
    const result = expect(searchParcels('662597', 10, ctl.signal)).rejects.toMatchObject({ name: 'AbortError' });
    ctl.abort();
    await result;
    expect(exact.mock.calls[0]?.[0].aborted).toBe(true);
    expect(abortSignal.mock.calls[0]?.[0].aborted).toBe(true);
  });

  it('retries once with street words abbreviated when the words as typed find nothing', async () => {
    abortSignal.mockResolvedValueOnce({ data: [], error: null })
      .mockResolvedValueOnce({ data: [{ ogc_fid: 1, address: '2500 W HEIMAN ST', parcelnumb: 'x', zoning: 'RM40' }], error: null });
    const hits = await searchParcels('2500 West Heiman Street');
    expect(rpc).toHaveBeenNthCalledWith(1, 'find_planner_parcels', { p_query: '2500 West Heiman Street', p_limit: 10 });
    expect(rpc).toHaveBeenNthCalledWith(2, 'find_planner_parcels', { p_query: '2500 W HEIMAN ST', p_limit: 10 });
    expect(hits[0]?.address).toBe('2500 W HEIMAN ST');
  });

  it('does not retry when the words as typed already find the parcel (West End Ave stays West End)', async () => {
    abortSignal.mockResolvedValueOnce({ data: [{ ogc_fid: 2, address: '2100 WEST END AVE', parcelnumb: 'y', zoning: 'MUI' }], error: null });
    await searchParcels('2100 West End Avenue');
    expect(rpc).toHaveBeenCalledTimes(1);
  });
});

describe('nearestOnStreet (audit 51faeab: "2500 W Heiman" is not a parcel number)', () => {
  beforeEach(() => {
    hasSession.mockReset().mockResolvedValue(false);
    from.mockReset().mockReturnValue({ select: () => ({ or }) });
  });

  it('lists the nearest numbers on the same street, closest first', async () => {
    rpc.mockReset().mockReturnValue({ abortSignal });
    abortSignal.mockReset().mockResolvedValue({ data: [
      { ogc_fid: 1, address: '2415 W HEIMAN ST', parcelnumb: null, zoning: 'R6' },
      { ogc_fid: 2, address: '2501 W HEIMAN ST', parcelnumb: null, zoning: 'R6' },
      { ogc_fid: 3, address: '2518 W HEIMAN ST', parcelnumb: null, zoning: 'SP' },
      { ogc_fid: 4, address: '2600 W HEIMAN ST', parcelnumb: null, zoning: 'RM40' },
      { ogc_fid: 5, address: '2501 HEIMAN CT', parcelnumb: null, zoning: 'R6' },
    ], error: null });
    const near = await nearestOnStreet('2500 West Heiman Street', 3);
    expect(rpc).toHaveBeenCalledWith('find_planner_parcels', { p_query: 'W HEIMAN ST', p_limit: 50 });
    expect(near.map(h => h.address)).toEqual(['2501 W HEIMAN ST', '2518 W HEIMAN ST', '2415 W HEIMAN ST']);
  });

  it('LIVE-10: attaches acres but keeps nearest-number order (does not lead with a bigger far lot)', async () => {
    hasSession.mockResolvedValue(true);
    rpc.mockReset().mockReturnValue({ abortSignal });
    abortSignal.mockReset().mockResolvedValue({ data: [
      { ogc_fid: 1, address: '2415 W HEIMAN ST', parcelnumb: null, zoning: 'R6' },
      { ogc_fid: 2, address: '2501 W HEIMAN ST', parcelnumb: null, zoning: 'R6' },
      { ogc_fid: 4, address: '2600 W HEIMAN ST', parcelnumb: null, zoning: 'RM40' },
    ], error: null });
    const acresAbort = vi.fn().mockResolvedValue({
      data: [
        { ogc_fid: 2, deeded_acres: 0.15 },
        { ogc_fid: 4, deeded_acres: 12 },
        { ogc_fid: 1, deeded_acres: 0.2 },
      ],
      error: null,
    });
    from.mockReturnValue({ select: () => ({ in: () => ({ abortSignal: acresAbort }), or }) });
    const near = await nearestOnStreet('2500 West Heiman Street', 3);
    expect(near.map(h => h.address)).toEqual(['2501 W HEIMAN ST', '2415 W HEIMAN ST', '2600 W HEIMAN ST']);
    expect(near.map(h => h.acres)).toEqual([0.15, 0.2, 12]);
  });

  it('asks nothing for a query without a street number', async () => {
    rpc.mockClear();
    expect(await nearestOnStreet('Heiman')).toEqual([]);
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe('street-token boundaries (audit 22f25e7, P2: nearby search is not canonical resolution)', () => {
  it('matches whole street words only', () => {
    expect(sameStreet('W HEIMAN ST', 'W HEIMAN ST')).toBe(true);
    expect(sameStreet('W HEIMAN ST #A', 'W HEIMAN ST')).toBe(true);
    expect(sameStreet('W HEIMAN ST', 'W HEIMAN')).toBe(true);
    expect(sameStreet('W HEIMANN ST', 'W HEIMAN')).toBe(false);
    expect(sameStreet('W HEIMANSVILLE RD', 'W HEIMAN')).toBe(false);
    expect(sameStreet('HEIMAN ST', 'W HEIMAN ST')).toBe(false);
    expect(sameStreet('w  heiman st', 'W HEIMAN ST')).toBe(true);
  });
  it('leaves a look-alike street out of the nearby list', async () => {
    rpc.mockReset().mockReturnValue({ abortSignal });
    abortSignal.mockReset().mockResolvedValue({ data: [
      { ogc_fid: 1, address: '2502 W HEIMANN ST', parcelnumb: null, zoning: 'R6' },
      { ogc_fid: 2, address: '2518 W HEIMAN ST', parcelnumb: null, zoning: 'SP' },
    ], error: null });
    const near = await nearestOnStreet('2500 W Heiman', 4);
    expect(near.map(h => h.address)).toEqual(['2518 W HEIMAN ST']);
  });
  it('fails out loud when the lookup fails, so the box can say so', async () => {
    rpc.mockReset().mockReturnValue({ abortSignal });
    abortSignal.mockReset().mockResolvedValue({ data: null, error: { code: '57014', message: 'canceling statement due to statement timeout' } });
    await expect(nearestOnStreet('2500 W Heiman St', 4)).rejects.toBeTruthy();
  });
});
