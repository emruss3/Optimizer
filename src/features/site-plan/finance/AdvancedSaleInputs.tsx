import type { SaleFacility, SalePhase, ForSaleValues } from './forSaleModel';

function Amount({ label, value, onSet, optional = false }: {
  label: string; value?: number | undefined; onSet: (value: number | undefined) => void; optional?: boolean;
}) {
  return <label className="flex flex-col gap-1 text-sm">{label}<input type="number" min="0" step="any"
    className="min-w-0 rounded border p-1.5" value={value ?? ''} placeholder={optional ? 'Model default' : undefined}
    onChange={e => onSet(e.currentTarget.value === '' ? (optional ? undefined : 0) : e.currentTarget.valueAsNumber)} /></label>;
}
const phaseFields = [
  ['homes', 'Homes'], ['startMonth', 'Start month'], ['heatedSf', 'Heated SF / home'], ['price', 'Sale price / home'],
  ['verticalPsf', 'Direct vertical $ / SF'], ['buildMonths', 'Build months'], ['closingLag', 'Closing lag months'],
  ['startsPerMonth', 'Starts / month'], ['closesPerMonth', 'Closings / month'], ['releasePerHome', 'Loan release / home'],
] as const;
const facilityFields = [
  ['cap', 'Borrowing cap ($)'], ['advance', 'Advance rate (0 to 1)'], ['interestReserve', 'Equity-funded interest reserve ($)'],
  ['maturityMonth', 'Initial maturity month'], ['extensionMonths', 'Extension months'], ['extensionFee', 'Exercise fee ($)'],
] as const;
export function SalePhaseEditor({ values, designs, onChange }: {
  values: ForSaleValues; designs: Array<{ label: string; homes: number; heatedSf: number | null }>; onChange: (phases: SalePhase[] | undefined) => void;
}) {
  const phases = values.phases ?? [];
  const newPhase = (homes: number, label: string): SalePhase => ({
    label, homes, startMonth: Math.round(values.site_months) + 1, heatedSf: values.home_sf, price: values.price_per_home,
    verticalPsf: values.vertical_psf, buildMonths: Math.round(values.build_months), closingLag: Math.round(values.sale_lag_months),
    startsPerMonth: values.starts_per_month, closesPerMonth: values.sales_per_month,
  });
  return <details className="rounded-lg border bg-white p-4" open={phases.length > 0}>
    <summary className="cursor-pointer font-semibold">Phase and home-type underwriting</summary>
    <p className="my-2 text-sm text-gray-600">Each phase has its own starts and closings pace. Prices are underwriting inputs and are not verified sales. The phase count must match the drawing. Shared land and horizontal costs allocate equally per home for the default loan release.</p>
    {phases.map((p, index) => <fieldset key={index} className="my-3 space-y-2 rounded border p-3">
      <legend className="font-medium">Phase {index + 1}</legend>
      <label className="block text-sm">Name<input className="ml-2 rounded border p-1.5" value={p.label}
        onChange={e => onChange(phases.map((x, i) => i === index ? { ...x, label: e.target.value } : x))} /></label>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">{phaseFields.map(([key, label]) => <Amount key={key} label={label}
        value={p[key]} optional={key === 'releasePerHome'} onSet={value => onChange(phases.map((x, i) => {
          if (i !== index) return x;
          const next = { ...x };
          if (key === 'releasePerHome' && value == null) delete next.releasePerHome;
          else Object.assign(next, { [key]: value });
          return next;
        }))} />)}</div>
      <button type="button" className="text-sm text-blue-700 underline" onClick={() => onChange(phases.filter((_, i) => i !== index))}>Remove phase {index + 1}</button>
    </fieldset>)}
    <div className="flex flex-wrap gap-3">
      <button type="button" className="rounded border px-3 py-1" onClick={() => onChange([...phases,
        newPhase(Math.max(1, values.homes - phases.reduce((n, p) => n + p.homes, 0)), `Phase ${phases.length + 1}`)])}>
        {phases.length ? 'Add phase' : 'Start with the blended assumptions'}</button>
      {!phases.length && designs.length > 1 && designs.every(d => (d.heatedSf ?? 0) > 0) &&
        designs.reduce((n, d) => n + d.homes, 0) === values.homes &&
        <button type="button" className="rounded border px-3 py-1" onClick={() => {
          let prior = 0;
          onChange(designs.map((d, index) => {
            const phase = newPhase(d.homes, `${d.label} · ${index + 1}`);
            phase.startMonth += Math.ceil(prior / Math.max(.01, values.starts_per_month));
            phase.heatedSf = d.heatedSf!;
            phase.price = values.home_sf > 0 ? Math.round(values.price_per_home * d.heatedSf! / values.home_sf) : 0;
            prior += d.homes;
            return phase;
          }));
        }}>Seed from the drawn home mix</button>}
      {phases.length > 0 && <button type="button" className="text-blue-700 underline" onClick={() => onChange(undefined)}>Use blended case</button>}
      {phases.length > 0 && <span className="text-sm">{phases.reduce((n, p) => n + p.homes, 0)} of {values.homes} drawn homes allocated</span>}
    </div>
  </details>;
}
export function SaleFacilityEditor({ facility, values, onChange }: {
  facility?: SaleFacility | undefined; values: ForSaleValues; onChange: (value: SaleFacility | undefined) => void;
}) {
  return <details className="rounded-lg border bg-white p-4" open={!!facility}>
    <summary className="cursor-pointer font-semibold">Borrowing cap and facility terms</summary>
    <p className="my-2 text-sm text-gray-600">The model draws before closings, caps outstanding draws, funds the reserve with equity and releases unused reserve at payoff. The origination rate applies to the cap. A quote or signed agreement must be identified explicitly.</p>
    {!facility ? <button type="button" className="rounded border px-3 py-1" onClick={() => onChange({
      basis: 'modeled', reference: '', cap: 0, advance: values.loan_ltc, interestReserve: 0,
      maturityMonth: 24, extensionMonths: 0, extensionFee: 0,
    })}>Add facility terms</button> : <>
      <div className="mb-3 flex flex-wrap gap-3">
        <label className="text-sm">Basis <select className="rounded border p-1.5" value={facility.basis}
          onChange={e => onChange({ ...facility, basis: e.target.value as SaleFacility['basis'] })}>
          <option value="modeled">Modeled</option><option value="quoted">Quoted</option><option value="signed">Signed</option>
        </select></label>
        <label className="text-sm">Document reference <input className="rounded border p-1.5" value={facility.reference}
          onChange={e => onChange({ ...facility, reference: e.target.value })} /></label>
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">{facilityFields.map(([key, label]) => <Amount key={key}
        label={label} value={facility[key]} onSet={n => onChange({ ...facility, [key]: n ?? 0 })} />)}</div>
      <button type="button" className="mt-3 text-sm text-blue-700 underline" onClick={() => onChange(undefined)}>Return to modeled LTC</button>
    </>}
  </details>;
}
