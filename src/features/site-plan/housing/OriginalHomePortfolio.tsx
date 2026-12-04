import { useRef, useState } from 'react';
import PortfolioPlanDiagram from './PortfolioPlanDiagram';
import { PORTFOLIO_FLOOR_PLANS } from './portfolioFloorPlans';

const DESIGNS = [
  ['br01','Lockwood Gables','Brentwood'], ['br02','Harpeth Manor','Brentwood'],
  ['gh01','Warwick Tudor','Green Hills'], ['gh02','Belmont Terrace','Green Hills'],
  ['fr01','Conar Corner House','Franklin'], ['fr02','Hardeman Revival','Franklin'],
  ['mj01','Dogwood Craftsman','Mount Juliet'], ['mj02','Gladeview Colonial','Mount Juliet'],
  ['ga01','Paddock Courtyard Villa','Gallatin'], ['ga02','Station Creek Family Home','Gallatin'],
] as const;

export default function OriginalHomePortfolio({ query }: { query: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [selected, setSelected] = useState<{ id: string; name: string } | null>(null);
  const active = selected && PORTFOLIO_FLOOR_PLANS[selected.id];
  const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const designs = DESIGNS.filter(row => tokens.every(q => row.join(' ').toLowerCase().includes(q)));
  if (!designs.length) return null;
  return (
    <section className="published-plans" aria-labelledby="tn-original-portfolio">
      <h3 id="tn-original-portfolio">Middle Tennessee design series</h3>
      <p>Original exterior studies with native 4K street renders. Selected homes also have schematic floor plans drawn to their exterior envelopes. These studies are not available for lot placement.</p>
      <div className="original-home-grid">
        {designs.map(([id, name, market]) => {
          const plan = PORTFOLIO_FLOOR_PLANS[id];
          const full = `${import.meta.env.BASE_URL}home-designs/middle-tennessee/4k/${id}.webp`;
          const image = `${import.meta.env.BASE_URL}home-designs/middle-tennessee/${id}.webp`;
          return (
            <article className="published-plan-card" key={id} data-testid={`original-home-${id}`}>
              <a href={full} target="_blank" rel="noopener noreferrer" aria-label={`Open ${name} in 4K`}>
                <img src={image} alt={`${name} exterior study`} loading="lazy" decoding="async" width="768" height="432" />
              </a>
              <div className="published-plan-source">{market} · Exterior study</div>
              <h4>{name}</h4>
              <div className="portfolio-card-actions">
                <a href={full} target="_blank" rel="noopener noreferrer">View 4K</a>
                {plan && <button type="button" className="home-link" aria-label={`Floor plans for ${name}`} onClick={() => {
                  setSelected({ id, name });
                  dialog.current?.showModal();
                }}>Floor plans</button>}
              </div>
              {id === 'ga02' && <a className="home-link" href={`${import.meta.env.BASE_URL}home-designs/reference-studies/station-creek/model.glb`} download>Download the study model</a>}
            </article>
          );
        })}
      </div>
      <dialog className="portfolio-floor-dialog" ref={dialog} aria-labelledby="portfolio-floor-heading">
        {selected && active && <>
          <header>
            <div>
              <div className="published-plan-source">Schematic study · Revision {active.revision}</div>
              <h3 id="portfolio-floor-heading">{selected.name} floor plans</h3>
            </div>
            <button type="button" className="home-link" onClick={() => dialog.current?.close()}>Close</button>
          </header>
          <p>{active.note}</p>
          <div className="portfolio-diagrams">
            {active.floors.map(floor => <figure key={floor.label}>
              <figcaption>{floor.label}</figcaption>
              <PortfolioPlanDiagram name={selected.name} floor={floor} />
            </figure>)}
          </div>
          <p className="portfolio-plan-status">Dimensions follow the study geometry, not field measurements. Interiors are original concepts, not verified architectural drawings. Not for construction or lot placement.</p>
        </>}
      </dialog>
    </section>
  );
}
