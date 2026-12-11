import { generatorOutputUrl, WARWICK_SOURCE } from './warwickVerifiedSource';

export default function VerifiedWarwickPlans() {
  return <section aria-label="Warwick verified placement floor plans">
    <p>{WARWICK_SOURCE.note}</p>
    <div className="portfolio-diagrams">
      {(['mainPlan','upperPlan'] as const).map((role,i) => {
        const url = generatorOutputUrl('gh01',role);
        const level = i ? 'Upper level' : 'Main level';
        return <figure key={role}>
          <figcaption>{level} · verified generator plan</figcaption>
          <a href={url} target="_blank" rel="noopener noreferrer">
            <img src={url} alt={`Warwick Tudor · ${level.toLowerCase()} verified placement floor plan`} />
          </a>
        </figure>;
      })}
    </div>
    <a href={generatorOutputUrl('gh01','bim')} download>Download the matching Warwick BIM (IFC)</a>
  </section>;
}
