import React, { useState } from 'react';

export interface ClosedHouseSale {
  id: string; address: string; date: string; price: number; finishedSf: number; source: string; included: boolean;
}

const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
const blank = { address: '', date: '', price: '', finishedSf: '', source: '' };

export function HouseSaleEvidence({ sales, onChange, requiredPsf }: {
  sales: ClosedHouseSale[];
  onChange: (sales: ClosedHouseSale[]) => void;
  requiredPsf: number | null;
}) {
  const [draft, setDraft] = useState(blank);
  const [editing, setEditing] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  const rates = sales.filter(s => s.included).map(s => s.price / s.finishedSf).sort((a, b) => a - b);
  const low = rates[0], high = rates[rates.length - 1];
  const field = (name: keyof typeof blank, label: string, type = 'text') => (
    <label className="grid gap-1 text-xs text-gray-700">{label}
      <input type={type} required value={draft[name]} min={type === 'number' ? '0.01' : undefined}
        step={type === 'number' ? 'any' : undefined} max={type === 'date' ? new Date().toLocaleDateString('en-CA') : undefined}
        onChange={e => setDraft({ ...draft, [name]: e.target.value })} className="min-w-0 rounded border px-2 py-1.5 text-sm" />
    </label>);
  return <section className="space-y-3 rounded-xl border bg-white p-4">
    <h2 className="font-semibold">Closed-sale evidence</h2>
    <p className="text-sm">{low == null || high == null ? 'Add a recorded closing to compare the required resale with observed prices.'
      : <>{rates.length} included · {dollars.format(low)}–{dollars.format(high)} per finished SF.
        {requiredPsf != null && ` Required resale is ${dollars.format(requiredPsf)}/heated SF, ${requiredPsf > high ? 'above' : requiredPsf < low ? 'below' : 'within'} the observed range.`}</>}</p>
    {sales.length > 0 && <div className="overflow-x-auto"><table className="w-full text-left text-sm tabular-nums">
      <thead><tr>{['Use', 'Address', 'Closed', 'Sale price', 'Finished SF', '$/SF', 'Source', ''].map(h => <th className="p-2" key={h}>{h}</th>)}</tr></thead>
      <tbody>{sales.map(s => <tr className="border-t" key={s.id}>
        <td className="p-2"><input aria-label={`Include ${s.address}`} type="checkbox" checked={s.included}
          onChange={() => onChange(sales.map(row => row.id === s.id ? { ...row, included: !row.included } : row))} /></td>
        {[s.address, s.date, dollars.format(s.price), s.finishedSf.toLocaleString('en-US'), dollars.format(s.price / s.finishedSf), s.source]
          .map((v, k) => <td className="p-2" key={k}>{v}</td>)}
        <td className="space-x-2 whitespace-nowrap"><button type="button" className="text-blue-700" aria-label={`Edit ${s.address}`}
          onClick={() => { setDraft({ address: s.address, date: s.date, source: s.source, price: String(s.price), finishedSf: String(s.finishedSf) });
            setEditing(s.id); setOpen(true); setError(''); }}>Edit</button>
          <button type="button" className="text-blue-700" aria-label={`Remove ${s.address}`} onClick={() => { onChange(sales.filter(row => row.id !== s.id)); if (editing === s.id) { setEditing(null); setDraft(blank); } }}>Remove</button></td>
      </tr>)}</tbody></table></div>}
    <details open={open} onToggle={e => setOpen(e.currentTarget.open)}><summary className="cursor-pointer text-sm font-semibold text-blue-700">{editing ? 'Edit closed sale' : 'Add a closed sale'}</summary>
      <form className="mt-3 grid gap-2 sm:grid-cols-3" onSubmit={e => {
        e.preventDefault();
        const address = draft.address.trim(), source = draft.source.trim(), price = Number(draft.price), finishedSf = Number(draft.finishedSf);
        if (!address || !source || !Number.isFinite(price / finishedSf) || price <= 0 || finishedSf <= 0) { setError('Enter the address, source, positive price and finished area.'); return; }
        if (sales.some(s => s.id !== editing && s.address.trim().toLowerCase() === address.toLowerCase() && s.date === draft.date)) { setError('This address and closing date are already in the schedule.'); return; }
        const changes = { address, source, date: draft.date, price, finishedSf };
        onChange(editing ? sales.map(s => s.id === editing ? { ...s, ...changes } : s)
          : [...sales, { id: crypto.randomUUID(), ...changes, included: true }]);
        setEditing(null);
        setDraft(blank); setError('');
      }}>
        {field('address', 'Street address')}{field('date', 'Closing date', 'date')}{field('price', 'Closed price ($)', 'number')}
        {field('finishedSf', 'Finished area (SF)', 'number')}{field('source', 'Source or record reference')}
        <button className="self-end rounded border p-2 text-sm font-semibold" type="submit">{editing ? 'Save changes' : 'Add sale'}</button>
        {editing && <button type="button" onClick={() => { setEditing(null); setDraft(blank); setError(''); }}>Cancel edit</button>}
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      </form></details>
  </section>;
}
