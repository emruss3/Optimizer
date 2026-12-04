const DESIGNS = [
  ['br01','Lockwood Gables','Brentwood'], ['br02','Harpeth Manor','Brentwood'],
  ['gh01','Warwick Tudor','Green Hills'], ['gh02','Belmont Terrace','Green Hills'],
  ['fr01','Conar Corner House','Franklin'], ['fr02','Hardeman Revival','Franklin'],
  ['mj01','Dogwood Craftsman','Mount Juliet'], ['mj02','Gladeview Colonial','Mount Juliet'],
  ['ga01','Paddock Courtyard Villa','Gallatin'], ['ga02','Station Creek Family Home','Gallatin'],
] as const;

export default function OriginalHomePortfolio({ query }: { query: string }) {
  const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const designs = DESIGNS.filter(row => tokens.every(q => row.join(' ').toLowerCase().includes(q)));
  if (!designs.length) return null;
  return (
    <section className="published-plans" aria-labelledby="tn-original-portfolio">
      <h3 id="tn-original-portfolio">Middle Tennessee design series</h3>
      <p>Original exterior studies, with street renders from their own 3D geometry. These ten designs are for review, not lot placement.</p>
      <div className="original-home-grid">
        {designs.map(([id, name, market]) => {
          const image = `${import.meta.env.BASE_URL}home-designs/middle-tennessee/${id}.webp`;
          return (
            <article className="published-plan-card" key={id} data-testid={`original-home-${id}`}>
              <a href={image} target="_blank" rel="noopener noreferrer" aria-label={`Open ${name} street rendering`}>
                <img src={image} alt={`${name} exterior study`} loading="lazy" decoding="async" />
              </a>
              <div className="published-plan-source">{market} · Exterior study</div>
              <h4>{name}</h4>
              {id === 'ga02' && <a className="home-link" href={`${import.meta.env.BASE_URL}home-designs/reference-studies/station-creek/model.glb`} download>Download the study model</a>}
            </article>
          );
        })}
      </div>
    </section>
  );
}
