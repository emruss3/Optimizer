import { PortfolioRoomEnvelopeReview } from './PortfolioRoomEnvelopeReview';
import { PortfolioElevationReview, PortfolioOpeningReview, PortfolioSourceReview } from './PortfolioModelReview';
import { findHome } from './originalDesigns';
import { portfolioPlacementId, portfolioPlacementRevisionNote } from './portfolioPlacement';
import { useRef, useState } from 'react';
import PortfolioPlanDiagram from './PortfolioPlanDiagram';
import { portfolioPlanForRevision } from './portfolioFloorPlans';
import { portfolioMeasurement } from './portfolioMeasurement';
import referenceImages from './portfolioReferenceImages.json';
import streetRenders from './portfolioStreetRenderReceipts.json';
import { hasReferenceSheets, PORTFOLIO_PLAN_SOURCES, type PortfolioPlanSource } from './portfolioPlanSources';

// A current placement link requires a render receipt pinned to that model revision.
const STREET_RENDER_RECEIPTS: Readonly<Record<string,{revision:string;meshSha256:string}>> = streetRenders;

type SourceId = keyof typeof PORTFOLIO_PLAN_SOURCES;

const DESIGNS = [
  ['br01','Lockwood Gables','Brentwood'], ['br02','Harpeth Manor','Brentwood'],
  ['gh01','Warwick Tudor','Green Hills'], ['gh02','Belmont Terrace','Green Hills'],
  ['fr01','Conar Corner House','Franklin'], ['fr02','Hardeman Revival','Franklin'],
  ['mj01','Dogwood Craftsman','Mount Juliet'], ['mj02','Gladeview Colonial','Mount Juliet'],
  ['ga01','Paddock Courtyard Villa','Gallatin'], ['ga02','Station Creek Family Home','Gallatin'],
] as const;

function ReferencePlanLinks({ source }: { source: PortfolioPlanSource }) {
  if (source.status === 'missing') return <span>Source floor plan not verified</span>;
  if (hasReferenceSheets(source)) return (
    <div className="portfolio-card-actions" aria-label={source.status === 'model' ? 'Reference model floor plans' : 'Property drawings'}>
      {source.levels.map(level => (
        <a key={level.label} href={level.url} target="_blank" rel="noopener noreferrer">{level.label}{level.kind === 'elevation' ? ' drawing' : ' plan'}</a>
      ))}
    </div>
  );
  return <a href={source.plansUrl} target="_blank" rel="noopener noreferrer">
    {source.status === 'variant' ? 'Builder plans for a different lot' : 'Published builder floor plans'}
  </a>;
}

const portfolioImagesBase = `${import.meta.env.BASE_URL}home-designs/middle-tennessee`;
const referenceFor = (id:SourceId) => ({
  ...referenceImages[id],
  thumb:`${portfolioImagesBase}/edited-reference/thumb/${id}.webp`,
  full:`${portfolioImagesBase}/edited-reference/full/${id}.webp`,
});
const conditionedArea = (n:number) => n.toLocaleString('en-US', { maximumFractionDigits:2 });

export default function OriginalHomePortfolio({ query, onChooseForLot }: { query: string; onChooseForLot?: (designId: string) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [selected, setSelected] = useState<{ id: SourceId; name: string; review?: true } | null>(null);
  const selectedHome = selected && findHome(portfolioPlacementId(selected.id));
  const active = selected && selectedHome && portfolioPlanForRevision(selected.id, selectedHome.modelRevision ?? '1');
  const measured = active && selectedHome && portfolioMeasurement(selectedHome);
  const review = selected?.review && selectedHome;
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
          const planSource: PortfolioPlanSource = PORTFOLIO_PLAN_SOURCES[id];
          const reference = referenceFor(id);
          const referenceFull = reference.full;
          const referenceThumb = reference.thumb;
          const placed = findHome(designId);
          const placedRevision = placed?.modelRevision ?? '1';
          const plan = designId && portfolioPlanForRevision(id, placedRevision);
          const receipt = STREET_RENDER_RECEIPTS[id];
          const showsPlacedModel = !!receipt && receipt.revision === placedRevision && receipt.meshSha256 === placed?.exteriorAsset?.sha256;
          const render = `${portfolioImagesBase}/4k/${id}.webp${showsPlacedModel ? `?v=${placedRevision}` : ''}`;
          return (
            <article className="published-plan-card" key={id} data-testid={`original-home-${id}`}>
              <a href={referenceFull} target="_blank" rel="noopener noreferrer" aria-label={`Open edited reference for ${name}`}>
                <img src={referenceThumb} alt={`Edited inspiration image for ${name}`} loading="lazy" decoding="async" width={reference.width} height={reference.height} />
              </a>
              <div className="published-plan-source">{market} · Edited reference</div>
              <h4>{name}</h4>
              <div className="portfolio-card-actions">
                <a href={referenceFull} target="_blank" rel="noopener noreferrer" aria-label={`View 4K-width reference for ${name}`}>4K-width reference</a>
                <a href={render} target="_blank" rel="noopener noreferrer" aria-label={`View 3D render for ${name}`}>{showsPlacedModel ? '4K placed-model render' : 'Earlier 4K study'}</a>
                <a href={reference.source} target="_blank" rel="noopener noreferrer" aria-label={`Original source for ${name}`}>Source</a>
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
                }}>Floor plans</button>}
              </div>
              {!designId && <p className="home-exterior-note">Placement not available. The exterior’s fit and access geometry are not ready.</p>}
              {placementNote && <p className="home-exterior-note">{placementNote}</p>}
              <div className="portfolio-plan-source">
                <strong>{planSource.model}</strong>
                <ReferencePlanLinks source={planSource} />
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
        {selected && review ? <>
          <header>
            <h3 id="portfolio-floor-heading">{selected.name} · placed model review</h3>
            <button type="button" className="home-link" onClick={() => dialog.current?.close()}>Close</button>
          </header>
          <PortfolioElevationReview home={review} reference={referenceFor(selected.id)} />
          <PortfolioSourceReview home={review} />
        </> : selected && active && <>
          <header>
            <div>
              <div className="published-plan-source">Schematic study · Revision {active.revision}</div>
              <h3 id="portfolio-floor-heading">{selected.name} floor plans</h3>
            </div>
            <button type="button" className="home-link" onClick={() => dialog.current?.close()}>Close</button>
          </header>
          <section aria-label="Modeled floor plans">
            <p>{active.note}</p>
            {measured && <p><strong>{conditionedArea(measured.conditionedSf)} conditioned SF</strong>{' '}
              used by the pro forma for revision {measured.revision}. Garage and outdoor areas are measured separately.</p>}
            <div className="portfolio-diagrams">
              {active.floors.map((floor, index) => <figure key={floor.label}>
                <figcaption>{floor.label}{measured && ` · ${conditionedArea(measured.floors[index]!.conditionedSf)} conditioned SF`}</figcaption>
                <PortfolioPlanDiagram name={selected.name} floor={floor} />
              </figure>)}
            </div>
          </section>
          {selectedHome && <PortfolioRoomEnvelopeReview home={selectedHome} />}
          <PortfolioOpeningReview floors={active.floors} />
          <section aria-label="Reference drawings" className="portfolio-plan-source">
            <strong>Reference drawings · {PORTFOLIO_PLAN_SOURCES[selected.id].model}</strong>
            <ReferencePlanLinks source={PORTFOLIO_PLAN_SOURCES[selected.id]} />
            <span>{PORTFOLIO_PLAN_SOURCES[selected.id].note}</span>
            <a href={PORTFOLIO_PLAN_SOURCES[selected.id].provenanceUrl} target="_blank" rel="noopener noreferrer">Reference source</a>
          </section>
          <p className="portfolio-plan-status">Room labels mark uses, not walls. Dimensions follow the study geometry, not field measurements. Interiors are original concepts, not verified architectural drawings. Not for construction or lot placement.</p>
        </>}
      </dialog>
    </section>
  );
}
