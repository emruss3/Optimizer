import { useEffect, useState } from 'react';
import { landBasisLabel, returnsLandBasis } from './supportedLand';

const dollars = (n: number) => n.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });

export function LandAcquisition(p: {
  missing?: string | undefined; shortfall?: string | undefined;
  limit: number | null; target: string; price: number; ask?: number | undefined; locked: boolean;
  homes: number; editablePurchase?: boolean; onAsk: (ask: number | undefined) => void; onLock: (price: number) => void; onReset: () => void;
}) {
  const [ask, setAsk] = useState(String(p.ask ?? ''));
  const displayPrice = p.price.toLocaleString('en-US', { maximumFractionDigits: 2 });
  const [purchase, setPurchase] = useState(displayPrice);
  useEffect(() => setPurchase(displayPrice), [displayPrice, p.locked]);
  useEffect(() => setAsk(String(p.ask ?? '')), [p.ask]);
  function commitAsk() {
    const clean = ask.replace(/[$,\s]/g, '');
    if (!clean) p.onAsk(undefined);
    else if (Number.isFinite(Number(clean)) && Number(clean) >= 0) p.onAsk(Number(clean));
    else setAsk(String(p.ask ?? ''));
  }
  return <section aria-label="Land acquisition" className="flex flex-wrap items-end gap-x-8 gap-y-3 rounded-xl border bg-white p-4 text-sm">
    <div><h2 className="font-semibold">Supported land price</h2>
      <strong className="text-xl">{p.missing ?? (p.limit === null ? 'No supported bid' : dollars(p.limit))}</strong>
      <p>{p.shortfall ?? p.target}{p.limit !== null && p.homes > 0 && ` · ${dollars(p.limit / p.homes)} per home`}</p>
    </div>
    <label>Seller asking price<input aria-label="Seller asking price" placeholder="Unknown" className="block w-36 rounded border px-2 py-1" inputMode="decimal"
      value={ask} onChange={e => setAsk(e.target.value)} onBlur={commitAsk} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} /></label>
    <div>{p.editablePurchase ? <label>Underwritten land price
      <input aria-label="Underwritten land price" data-testid="fs-input-land" className="block w-36 rounded border px-2 py-1"
        inputMode="decimal" value={purchase} onChange={e => setPurchase(e.target.value)}
        onBlur={() => {
          const raw = purchase.replace(/[$,\s]/g, '');
          const price = Number(raw);
          if (raw && Number.isFinite(price) && price >= 0 && price !== p.price) p.onLock(price);
          else setPurchase(displayPrice);
        }} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
      </label> : <strong>{dollars(p.price)} · </strong>}
      {p.limit === null && !p.locked && p.ask == null ? 'No supported purchase basis' : landBasisLabel(p.locked, p.ask)}
      {!p.missing && returnsLandBasis(p.price) && <p data-testid="land-returns-basis">Returns shown {returnsLandBasis(p.price)}.</p>}
      {p.ask != null && p.limit !== null && <p>{dollars(Math.abs(p.limit - p.ask))} {p.ask > p.limit ? 'above' : 'below'} the supported price at the seller’s ask.</p>}
    </div>
    {p.locked ? <button className="text-blue-700 underline" onClick={p.onReset}>Reset purchase price</button>
      : (p.ask != null || p.limit !== null) && <button className="text-blue-700 underline" onClick={() => p.onLock(p.price)}>Lock purchase price</button>}
  </section>;
}
