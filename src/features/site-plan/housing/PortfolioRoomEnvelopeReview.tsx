import type { HomeDesign } from './originalDesigns';
import { portfolioPlanForRevision } from './portfolioFloorPlans';
import receipts from './portfolioRoomEnvelopeReceipts.json';

type Review = {room: string; belowDiagnosticFt: number | null; obstructions: number; noUpperSurface: number};
type FloorReceipt = {
  label: string; floorDatumFt: number; datum: string; roomCount: number; sampleCount: number; review: Review[];
};
const audits: Readonly<Record<string, {sha256: string; floors: FloorReceipt[]}>> = receipts;
const ft = (n:number) => n.toLocaleString('en-US',{maximumFractionDigits:2});

export function PortfolioRoomEnvelopeReview({home}: {home: HomeDesign}) {
  const asset=home.exteriorAsset;
  const revision=home.modelRevision??'1';
  const plan=asset && portfolioPlanForRevision(asset.slug,revision);
  const receipt=asset && audits[`${asset.slug}-v${revision}`];
  if (!asset || !plan || !receipt || asset.sha256!==receipt.sha256 || plan.floors.length!==receipt.floors.length) return null;
  const issues=receipt.floors.flatMap(f=>f.review);
  return <details>
    <summary>Room-to-exterior dimensions</summary>
    <p>Exterior dimensions are the outer wall-to-wall extents of each plan level. Position and roof-clearance samples use the same 3D revision. The room labels show planning dimensions, not finished clear dimensions.</p>
    <table aria-label="Room envelope checks by floor">
      <thead><tr><th>Level</th><th>Exterior width × depth</th><th>Floor height datum</th><th>Interior mesh screening</th></tr></thead>
      <tbody>{plan.floors.map((floor,i)=>{
        const row=receipt.floors[i]!;
        const width=Math.max(...floor.shell.map(b=>b[2]))-Math.min(...floor.shell.map(b=>b[0]));
        const depth=Math.max(...floor.shell.map(b=>b[3]))-Math.min(...floor.shell.map(b=>b[1]));
        const datum=row.datum==='physical-plate'?'Modeled plate':row.datum==='surface'?'Existing mesh surface':'Nominal level';
        return <tr key={floor.label}>
          <td>{floor.label}</td><td>{ft(width)} × {ft(depth)} ft</td>
          <td>{datum} · {ft(row.floorDatumFt)} ft above model origin</td>
          <td>{row.roomCount} rooms · {row.sampleCount} sample points{row.review.length>0?' · Review needed':''}</td>
        </tr>;
      })}</tbody>
    </table>
    {issues.length ? <ul>{issues.map((r,i)=><li key={i}>
      {r.room} · {r.obstructions} low surfaces, {r.noUpperSurface} points with no surface
      {r.belowDiagnosticFt!=null && ` · Lowest at ${ft(r.belowDiagnosticFt)} ft`}
    </li>)}</ul> : <p>No overhead obstruction below 7 ft was found at the sampled interior points.</p>}
    <p>Seven feet is a screening threshold here. This audit does not verify wall assemblies, stair tread-to-ceiling clearances, or minimum finished headroom throughout the room.</p>
  </details>;
}
