import { PortfolioRoomEnvelopeReview } from './PortfolioRoomEnvelopeReview';
import apertureReceipts from './portfolioApertureReceipts.json';
import wallReceipts from './portfolioWallReceipts.json';
import PortfolioPlanDiagram from './PortfolioPlanDiagram';
import obliqueManifest from './portfolioObliqueReceipts.json';
import { portfolioMeasurement } from './portfolioMeasurement';
import { hasMeasuredFloorPlates } from './measuredArea';
import { portfolioOpeningCoordination } from './portfolioOpeningCoordination';
import type { StudyFloor } from './portfolioFloorPlans';
import { portfolioPlanForRevision } from './portfolioFloorPlans';
import { useState } from 'react';
import { createGroundFrame } from '../scene/frame';
import type { HomeDesign, Point } from './originalDesigns';
import type { HomePlacement } from './placement';
import { hasReferenceSheets, PORTFOLIO_PLAN_SOURCES, type PortfolioPlanSource } from './portfolioPlanSources';

const FACES = { front: 'Street front', right: 'Right', back: 'Rear', left: 'Left' } as const;
export type PortfolioFace = keyof typeof FACES;
type ReviewView = PortfolioFace | 'oblique';
type ObliqueReceipt = { meshSha256: string; width: number; height: number };
const OBLIQUES: Readonly<Record<string, ObliqueReceipt>> = obliqueManifest;

function obliqueFor(asset: NonNullable<HomeDesign['exteriorAsset']>, revision: string) {
  const id = `${asset.slug}-v${revision}`;
  const receipt = OBLIQUES[id];
  if (!receipt || receipt.meshSha256 !== asset.sha256) return undefined;
  return { ...receipt, url: `${import.meta.env.BASE_URL}home-designs/middle-tennessee/placement/obliques/${id}.webp` };
}

export function portfolioElevationUrl(slug: string, face: PortfolioFace, revision = '1') {
  return `${import.meta.env.BASE_URL}home-designs/middle-tennessee/placement/elevations/${slug}-v${revision}-${face}.webp`;
}

const PILOT_NOTES: Record<string, string> = {
  gh02: 'No verified drawings are available for Unit B. The current original design follows the reference’s three stories and five-bedroom program, but the layout is drawn independently.',
  br01: 'The Witherspoon drawing set is not verified. Lockwood uses an original plan with rear openings registered to this mesh and a separate two-car side-load garage.',
  fr01: 'The exact Sara Ann first floor and front elevation informed this original five-bedroom layout. The exact upper drawing was not found. The designer kept a detached three-car alley garage rather than copying the source’s attached garage.',
  fr02: 'The property sheets show the house and garage as part of the same plan. The listing states three-car parking, and the placed revision now also has three spaces, but in an original detached garage. The property plan cannot be used as this model’s floor plan.',
  mj01: 'The builder’s Landon plans have configuration options. Dogwood is an original four-bedroom design with a first-floor primary suite. Both modeled garage doors feed one driveway. The builder sheets are a reference, not the placed plan.',
  gh01: 'The property sheets show an attached garage opening toward a court. The current original concept follows that visible approach, with an 18-foot inward-facing door inside the right gabled mass, not a separate street-facing wing. The reference drawings are separate from this original design.',
};

type ElevationReference = {thumb:string;full:string;width:number;height:number};
export function PortfolioElevationReview({home, reference}: {home: HomeDesign; reference?: ElevationReference}) {
  const [view,setView] = useState<ReviewView>('front');
  const asset = home.exteriorAsset;
  if (!asset) return null;
  const oblique = obliqueFor(asset, home.modelRevision ?? '1');
  const shown: ReviewView = view === 'oblique' && !oblique ? 'front' : view;
  const picture = shown === 'oblique' ? oblique : undefined;
  return <section aria-label="Live model elevations">
    <div className="home-options" role="group" aria-label="Elevation face">
      {(Object.keys(FACES) as PortfolioFace[]).map(key => <button key={key} type="button"
        aria-pressed={key===shown} onClick={() => setView(key)}>{FACES[key]}</button>)}
      {oblique && <button type="button" aria-pressed={shown==='oblique'}
        onClick={() => setView('oblique')}>Street three-quarter</button>}
    </div>
    <div className={reference ? 'portfolio-exterior-comparison' : undefined}>
    {reference && <figure>
      <a href={reference.full} target="_blank" rel="noopener noreferrer">
        <img src={reference.thumb} width={reference.width} height={reference.height}
          loading="lazy" decoding="async" alt={`${home.name} · inspiration reference`} />
      </a>
      <figcaption className="home-exterior-note">Edited inspiration image. This is the design reference, not a planner render.</figcaption>
    </figure>}
    <figure>
      {picture ? <img src={picture.url} width={picture.width} height={picture.height} loading="lazy" decoding="async"
        alt={`${home.name} · street three-quarter of the live placement mesh`} />
        : shown !== 'oblique' && <img src={portfolioElevationUrl(asset.slug,shown,home.modelRevision)} width={1100} height={606}
          loading="lazy" decoding="async" alt={`${home.name} · ${FACES[shown].toLowerCase()} elevation of the live placement mesh`} />}
      <figcaption className="home-exterior-note">{picture
        ? 'Eye-level view of the same building mesh the planner places. The neutral ground is for review only.'
        : 'Orthographic view from the same building mesh the planner places. Site-specific driveways and grading are shown only on the lot.'}</figcaption>
    </figure>
    </div>
  </section>;
}

type Route = {key: string; kind: 'walk' | 'driveway'; rings: Point[][]};

function placedRoutes(placement: HomePlacement | undefined): Route[] {
  const element = placement?.elements.find(e => e.id === placement.house);
  const origin = element?.properties.homeOrigin;
  const axis = element?.properties.homeAxis;
  if (!placement || !Array.isArray(origin) || !Array.isArray(axis)) return [];
  const frame = createGroundFrame(origin[0],origin[1]);
  const [dx,dy] = frame.toFeet(axis);
  const length = Math.hypot(dx,dy);
  if (!length) return [];
  return placement.elements.flatMap(e => {
    const kind = e.properties.kind;
    if (!e.id.startsWith(placement.house+'-home-') || (kind !== 'walk' && kind !== 'driveway')) return [];
    return [{key:e.id,kind,rings:e.geometry.coordinates.map(ring => ring.map(point => {
      const [x,y] = frame.toFeet(point);
      return [(dx*x+dy*y)/length,(-dy*x+dx*y)/length] as Point;
    }))}];
  });
}

export function PortfolioAccessReview({home, placement}: {home:HomeDesign;placement?:HomePlacement|undefined}) {
  const asset=home.exteriorAsset;
  if (!asset) return null;
  const routes=placedRoutes(placement);
  const [x,y,w,d]=asset.screen;
  const pts: Point[]=[[x,y],[x+w,y+d],...routes.flatMap(r=>r.rings.flat())];
  const left=Math.min(...pts.map(p=>p[0])), top=Math.min(...pts.map(p=>p[1]));
  const right=Math.max(...pts.map(p=>p[0])), bottom=Math.max(...pts.map(p=>p[1]));
  return <section aria-label="Live model footprint and access">
    <svg className="home-plan" role="img" aria-label={`${home.name} model footprint, garage thresholds and entry`}
      viewBox={`${left-5} ${top-7} ${right-left+10} ${bottom-top+13}`}>
      <rect x={left-5} y={top-7} width={right-left+10} height={bottom-top+13} fill="#f9f7f0" />
      <text x={(left+right)/2} y={top-3} textAnchor="middle" fontSize={2} fill="#435b52">STREET FRONT</text>
      {routes.map(r=><path key={r.key} fill={r.kind==='walk'?'#d6e3c8':'#c8d3df'} fillRule="evenodd" stroke="#8392a1" strokeWidth={.15}
        d={r.rings.map(ring=>'M '+ring.map(p=>p.join(',')).join(' L ')+' Z').join(' ')} />)}
      {asset.court && !routes.length && <rect x={asset.court.apron[0]} y={asset.court.apron[1]} width={asset.court.apron[2]}
        height={asset.court.apron[3]} fill="#c8d3df" stroke="#8392a1" strokeDasharray="1 .65" strokeWidth={.2} />}
      {home.volumes.map(({rect:[a,b,c,f]},i)=><rect key={i} x={a} y={b} width={c} height={f} fill="#eee4d4" stroke="#3d5048" strokeWidth={.28} />)}
      <rect x={x} y={y} width={w} height={d} fill="none" stroke="#83968c" strokeDasharray="1 .65" strokeWidth={.2} />
      {asset.garage.map(({at:[a,b],width,face},i)=>(face==='right' || face==='left')
        ? <line key={i} x1={a} x2={a} y1={b-width/2} y2={b+width/2} stroke="#345e80" strokeWidth={.68} />
        : <line key={i} x1={a-width/2} x2={a+width/2} y1={b} y2={b} stroke="#345e80" strokeWidth={.68} />)}
      <circle cx={asset.entry[0]} cy={asset.entry[1]} r={.84} fill="#4e7138" />
    </svg>
    <p className="home-exterior-note">Green marks the entry landing. Blue lines mark the modeled garage thresholds.
      {routes.length ? ' Filled paths are the exact driveway and walk polygons from this lot fit.' :
        ' Choose a compatible lot to view the fitted driveway and walkway.'} This is not a grading or turning-radius certification.</p>
  </section>;
}

export function PortfolioOpeningReview({ floors }: { floors: readonly StudyFloor[] }) {
  const checks = floors.map(portfolioOpeningCoordination);
  const count = checks.reduce((n,c) => n+c.assigned.length, 0);
  const assigned = checks.reduce((n,c) => n+c.assigned.filter(a => a.room).length, 0);
  const bedrooms = checks.reduce((n,c) => n+c.bedroomCount, 0);
  const unglazed = checks.flatMap(c => c.bedroomsWithoutWindow);
  return <details>
    <summary>Room-by-room exterior opening schedule</summary>
    <p>{assigned} of {count} modeled openings map to an interior room or detached garage.{' '}
      {bedrooms-unglazed.length} of {bedrooms} bedrooms have a directly scheduled exterior window.
      {' '}This is a design check, not a code or sash-operation check.</p>
    {floors.map((floor,i) => <section key={floor.label} aria-label={floor.label}>
      <h5>{floor.label}</h5>
      <table aria-label={`${floor.label} exterior openings`}>
        <thead><tr><th>Room</th><th>Opening</th><th>Wall face</th><th>Span (ft)</th></tr></thead>
        <tbody>{checks[i]!.assigned.map(({opening,room,side}, index) => <tr key={index}>
          <td>{room ?? 'Review needed'}</td><td>{opening.motion === 'slide' ? 'Sliding door' : opening.kind}</td>
          <td>{side ?? 'Not registered'}</td><td>{(opening.x2-opening.x1).toFixed(2)}</td>
        </tr>)}</tbody>
      </table>
    </section>)}
  </details>;
}

export function PortfolioSourceReview({home,placement}: {home:HomeDesign;placement?:HomePlacement|undefined}) {
  const slug=home.exteriorAsset?.slug;
  const source = slug ? (PORTFOLIO_PLAN_SOURCES as Record<string,PortfolioPlanSource|undefined>)[slug] : undefined;
  if (!slug || !source) return null;
  const measured=portfolioMeasurement(home);
  const sf=(n:number)=>Math.round(n).toLocaleString('en-US');
  const currentStudy = portfolioPlanForRevision(slug,home.modelRevision ?? '1');
  const auditKey=`${slug}-v${home.modelRevision ?? '1'}` as keyof typeof apertureReceipts;
  const apertureAudit=apertureReceipts[auditKey];
  const alignedAudit=apertureAudit?.sha256===home.exteriorAsset?.sha256 ? apertureAudit : undefined;
  const wallAudit=wallReceipts[auditKey as keyof typeof wallReceipts];
  const checkedWalls=wallAudit?.sha256===home.exteriorAsset?.sha256 ? wallAudit : undefined;
  return <section aria-label="Floor-plan match review">
    <p><strong>Inspiration drawings are not the planner’s floor plan.</strong>{' '}
      {(slug === 'gh01' && Number(home.modelRevision ?? '1') < 5
        ? Number(home.modelRevision ?? '1') === 1
          ? 'Archived Warwick has the original planner alley-facing garage opening.'
          : 'This archived Warwick revision has a separate street-facing garage wing, not the source-inspired forecourt.'
        : slug==='gh02' && Number(home.modelRevision ?? '1')<8
          ? 'This saved revision is the original compact two-level Belmont, not the current three-storey design.'
          : PILOT_NOTES[slug]) ?? 'Compare the original planner layout with the published reference separately.'}</p>
    {hasReferenceSheets(source) ? source.levels.map(level => <p key={level.label}>
      <a href={level.url} target="_blank" rel="noopener noreferrer">{source.status === 'model' ? 'Reference model drawing' : 'Property drawing'} · {level.label}</a>
    </p>) : source.status === 'published' || source.status === 'variant' ? <p>
      <a href={source.plansUrl} target="_blank" rel="noopener noreferrer">Published builder plan · {source.model}</a>
    </p> : <p>No source-matched sheets verified for this home.</p>}
    <p>{source.note}</p>
    {hasMeasuredFloorPlates(home) && <p>
      The placed model has physical floor plates measured independently of the plan takeoff.
    </p>}
    {alignedAudit && <p>
      Exterior mesh spot check found {alignedAudit.seen} of {alignedAudit.openingCount} scheduled window, entry and garage openings.
      {alignedAudit.partial+alignedAudit.review>0 && ' Remaining openings need a closer review.'}
    </p>}
    {checkedWalls && <p>
      Mesh sampling found a surface at {checkedWalls.supported} of {checkedWalls.runCount} scheduled exterior wall runs.
      {' '}This checks wall positions, not finish thickness or interior construction.
      {(checkedWalls.review+checkedWalls.notSampled)>0 && ' Remaining runs need manual review.'}
    </p>}
    {measured && <section aria-label="Measured plan areas">
      <p><strong>{sf(measured.conditionedSf)} conditioned SF</strong>{' · '}
        {sf(measured.totalEnclosedSf)} total enclosed SF{' · '}
        {sf(measured.attachedGarageSf+measured.detachedGarageSf)} garage SF{' · '}
        {sf(measured.outdoorSf)} drawn outdoor floor SF</p>
      {'reportedFinishedSf' in source && source.reportedFinishedSf !== undefined ? <p>
        Reference {'referenceAreaBasis' in source && source.referenceAreaBasis==='builder model' ? 'builder model' : 'listing'} reports {sf(source.reportedFinishedSf)} finished SF.
        {' '}The original model is {Math.abs(source.reportedFinishedSf-measured.conditionedSf)<1 ? 'within 1 SF of that target' :
          `${sf(Math.abs(source.reportedFinishedSf-measured.conditionedSf))} SF ${measured.conditionedSf>source.reportedFinishedSf?'larger':'smaller'}`}.
        {' '}The reference figure does not feed the pro forma.
      </p> : <p>There is no verified source square footage to compare with this concept.</p>}
      <p>Conditioned area from revision {measured.revision} is used in the pro forma. These are schematic measurements, not permit or appraisal dimensions. Garages and open porches and terraces are not counted as conditioned space.</p>
      {measured.footprintDifferenceSf > .5 && <p role="status">
        The floor outline and the model’s ground pad differ by {sf(measured.footprintDifferenceSf)} SF in plan. Review that difference before certifying the footprint.
      </p>}
      {measured.floors.some(f=>f.unregisteredOpenings.length) && <p role="status">
        Some doors or windows still need to be reconciled with the floor-plan walls.
      </p>}
      {measured.floors.map(floor=><details key={floor.label}>
        <summary>{floor.label} · {sf(floor.conditionedSf)} conditioned SF · wall dimensions</summary>
        <table aria-label={`${floor.label} exterior wall dimensions`}>
          <thead><tr><th>Wall</th><th>Offset (ft)</th><th>Run (ft)</th><th>Length (ft)</th></tr></thead>
          <tbody>{floor.walls.map((wall,i)=><tr key={i}>
            <td>{wall.side}</td><td>{wall.at}</td><td>{wall.start}–{wall.end}</td><td>{wall.lengthFt}</td>
          </tr>)}</tbody>
        </table>
        <p>Feet from the model’s origin. The street is at the front. These wall lengths include doors and windows and do not specify wall thickness.</p>
      </details>)}
    </section>}
    <PortfolioRoomEnvelopeReview home={home} />
    {currentStudy && <PortfolioOpeningReview floors={currentStudy.floors} />}
    <PortfolioAccessReview home={home} placement={placement} />
    {currentStudy && <details>
      <summary>Original {home.name} layout study</summary>
      <p>{currentStudy.note}</p>
      <p>Room labels mark uses. Open living, dining and kitchen zones have no partition between them.</p>
      <div className="portfolio-diagrams">
        {currentStudy.floors.map(floor => <figure key={floor.label}>
          <figcaption>{floor.label} · original schematic</figcaption>
          <PortfolioPlanDiagram floor={floor} name={home.name} />
        </figure>)}
      </div>
    </details>}

  </section>;
}
