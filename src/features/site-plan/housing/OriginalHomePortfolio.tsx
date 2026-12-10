import PortfolioGeneratorReview, { portfolioGeneratorReview } from './PortfolioGeneratorReview';
import { PortfolioElevationReview, PortfolioSourceReview } from './PortfolioModelReview';
import { findHome } from './originalDesigns';
import { portfolioPlacementId, portfolioPlacementRevisionNote } from './portfolioPlacement';
import { useRef, useState } from 'react';
import PortfolioPlanDiagram from './PortfolioPlanDiagram';
import VerifiedWarwickPlans from './VerifiedWarwickPlans';
import { generatorOutputUrl, isVerifiedWarwick } from './warwickVerifiedSource';
import { PORTFOLIO_FLOOR_PLANS } from './portfolioFloorPlans';
import referenceImages from './portfolioReferenceImages.json';
import { hasReferenceSheets, PORTFOLIO_PLAN_SOURCES, type PortfolioPlanSource } from './portfolioPlanSources';

// A current placement link requires a render receipt pinned to that model revision.
const PLACEMENT_STREET_REVISIONS: Readonly<Record<string,string>> = { mj01: '7', gh02: '8' };

type SourceId = keyof typeof PORTFOLIO_PLAN_SOURCES;

const DESIGNS = [
  ['br01','Lockwood Gables','Brentwood'], ['br02','Harpeth Manor','Brentwood'],
  ['gh01','Warwick Tudor','Green Hills'], ['gh02','Belmont Terrace','Green Hills'],
  ['fr01','Conar Corner House','Franklin'], ['fr02','Hardeman Revival','Franklin'],
  ['mj01','Dogwood Craftsman','Mount Juliet'], ['mj02','Gladeview Colonial','Mount Juliet'],
  ['ga01','Paddock Courtyard Villa','Gallatin'], ['ga02','Station Creek Family Home','Gallatin'],
] as const;

export default function OriginalHomePortfolio({ query, onChooseForLot }: { query: string; onChooseForLot?: (designId: string) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [selected, setSelected] = useState<{ id: SourceId; name: string; review?: true; generator?: true } | null>(null);
  const active = selected && PORTFOLIO_FLOOR_PLANS[selected.id];
  const review = selected?.review && findHome(portfolioPlacementId(selected.id));
  const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const designs = DESIGNS.filter(row => tokens.every(q => row.join(' ').toLowerCase().includes(q)));
  if (!designs.length) return null;
  return (
    <section className="published-plans" aria-labelledby="tn-original-portfolio">
      <h3 id="tn-original-portfolio">Middle Tennessee design series</h3>
      <p>Edited reference images show the inspiration for each design. Property and builder floor plans, when available, describe those reference homes. Where “Choose for a lot” is available, the authored exterior can be previewed and placed as a study after checking fit.</p>
      <div className="original-home-grid">
        {designs.map(([id, name, market]) => {
          const designId = portfolioPlacementId(id);
          const placementNote = portfolioPlacementRevisionNote(id);
          const plan = PORTFOLIO_FLOOR_PLANS[id];
          const planSource: PortfolioPlanSource = PORTFOLIO_PLAN_SOURCES[id];
          const base = `${import.meta.env.BASE_URL}home-designs/middle-tennessee`;
          const reference = referenceImages[id];
          const referenceFull = `${base}/edited-reference/full/${id}.webp`;
          const referenceThumb = `${base}/edited-reference/thumb/${id}.webp`;
          const placedRevision = findHome(designId)?.modelRevision ?? '1';
          const verifiedWarwick = isVerifiedWarwick(id,placedRevision);
          const showsPlacedModel = PLACEMENT_STREET_REVISIONS[id] === placedRevision;
          const render = verifiedWarwick ? generatorOutputUrl('gh01','facade')
            : `${base}/4k/${id}.webp${showsPlacedModel ? `?v=${placedRevision}` : ''}`;
          return (
            <article className="published-plan-card" key={id} data-testid={`original-home-${id}`}>
              <a href={verifiedWarwick ? render : referenceFull} target="_blank" rel="noopener noreferrer" aria-label={verifiedWarwick ? `Open verified render for ${name}` : `Open edited reference for ${name}`}>
                <img src={verifiedWarwick ? render : referenceThumb} alt={verifiedWarwick ? `Verified placement render of ${name}` : `Edited inspiration image for ${name}`} loading="lazy" decoding="async" width={verifiedWarwick ? 1200 : reference.width} height={verifiedWarwick ? 894 : reference.height} />
              </a>
              <div className="published-plan-source">{market} · {verifiedWarwick ? 'Verified placement revision' : 'Edited reference'}</div>
              <h4>{name}</h4>
              <div className="portfolio-card-actions">
                <a href={referenceFull} target="_blank" rel="noopener noreferrer" aria-label={`View 4K-width reference for ${name}`}>4K-width reference</a>
                <a href={render} target="_blank" rel="noopener noreferrer" aria-label={`View 3D render for ${name}`}>{verifiedWarwick ? 'Verified placement render' : showsPlacedModel ? '4K placed-model render' : 'Earlier 4K study'}</a>
                <a href={reference.source} target="_blank" rel="noopener noreferrer" aria-label={`Original source for ${name}`}>Source</a>
                {portfolioGeneratorReview(id) && <button type="button" className="home-link" aria-label={`View generator outputs for ${name}`} onClick={() => {
                  setSelected({ id, name, generator: true });
                  dialog.current?.showModal();
                }}>Verified generator outputs</button>}
                {designId && onChooseForLot && (
                  <button type="button" className="home-link" aria-label={`Choose ${name} for a lot`} onClick={() => onChooseForLot(designId)}>Choose for a lot…</button>
                )}
                {designId && <button type="button" className="home-link" aria-label={`Review placed model for ${name}`} onClick={() => {
                  setSelected({ id, name, review: true });
                  dialog.current?.showModal();
                }}>Placed model review</button>}
                {plan && <button type="button" className="home-link" aria-label={`Floor plans for ${name}`} onClick={() => {
                  setSelected({ id, name });
                  dialog.current?.showModal();
                }}>{verifiedWarwick ? 'Verified floor plans' : 'Concept layout'}</button>}
              </div>
              {!designId && <p className="home-exterior-note">Placement not available. The exterior’s fit and access geometry are not ready.</p>}
              {placementNote && <p className="home-exterior-note">{placementNote}</p>}
              <div className="portfolio-plan-source">
                <strong>{planSource.model}</strong>
                {planSource.status === 'missing' ? (
                  <span>Source floor plan not verified</span>
                ) : hasReferenceSheets(planSource) ? (
                  <div className="portfolio-card-actions" aria-label={planSource.status === 'model' ? 'Reference model floor plans' : 'Property drawings'}>
                    {planSource.levels.map(level => (
                      <a key={level.label} href={level.url} target="_blank" rel="noopener noreferrer">{level.label}{level.kind === 'elevation' ? ' drawing' : ' plan'}</a>
                    ))}
                  </div>
                ) : (
                  <a href={planSource.plansUrl} target="_blank" rel="noopener noreferrer">
                    {planSource.status === 'variant' ? 'Builder plans for a different lot' : 'Published builder floor plans'}
                  </a>
                )}
                <span>{planSource.note}</span>
                {planSource.provenanceUrl !== reference.source && (
                  <a href={planSource.provenanceUrl} target="_blank" rel="noopener noreferrer">Match source</a>
                )}
              </div>
              {id === 'ga02' && <a className="home-link" href={`${import.meta.env.BASE_URL}home-designs/reference-studies/station-creek/model.glb`} download>Download the study model</a>}
            </article>
          );
        })}
      </div>
      <dialog className="portfolio-floor-dialog" ref={dialog} aria-labelledby="portfolio-floor-heading">
        {selected?.generator ? <>
          <header>
            <h3 id="portfolio-floor-heading">{selected.name} · verified generator outputs</h3>
            <button type="button" className="home-link" onClick={() => dialog.current?.close()}>Close</button>
          </header>
          <PortfolioGeneratorReview slug={selected.id} name={selected.name} />
        </> : selected && review ? <>
          <header>
            <h3 id="portfolio-floor-heading">{selected.name} · placed model review</h3>
            <button type="button" className="home-link" onClick={() => dialog.current?.close()}>Close</button>
          </header>
          <PortfolioElevationReview home={review} />
          <PortfolioSourceReview home={review} />
        </> : selected && active && <>
          <header>
            <div>
              <div className="published-plan-source">Schematic study · Revision {active.revision}</div>
              <h3 id="portfolio-floor-heading">{selected.name} floor plans</h3>
            </div>
            <button type="button" className="home-link" onClick={() => dialog.current?.close()}>Close</button>
          </header>
          <p>{active.note}</p>
          <p className="portfolio-plan-status">{PORTFOLIO_PLAN_SOURCES[selected.id].note}</p>
          {isVerifiedWarwick(selected.id,String(active.revision)) ? <VerifiedWarwickPlans /> : <>
          <div className="portfolio-diagrams">
            {active.floors.map(floor => <figure key={floor.label}>
              <figcaption>{floor.label}</figcaption>
              <PortfolioPlanDiagram name={selected.name} floor={floor} />
            </figure>)}
          </div>
          <p className="portfolio-plan-status">Room labels mark uses, not walls. Dimensions follow the study geometry, not field measurements. Interiors are original concepts, not verified architectural drawings. Not for construction or lot placement.</p>
          </>}
        </>}
      </dialog>
    </section>
  );
}
