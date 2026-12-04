/** Reference studies intentionally are not HomeDesigns and cannot be placed on lots. */
const stationCreekAssets = `${import.meta.env.BASE_URL}home-designs/reference-studies/station-creek`;

interface Props {
  query: string;
  access: string;
  beds: string;
}

export default function HousingReferenceStudies({ query, access, beds }: Props) {
  const matches = query.trim().toLowerCase().split(/\s+/).every(
    token => 'station creek edmon gallatin nexus north suburban reference study'.includes(token),
  );
  if (!matches || !['all', 'front'].includes(access) || !['all', '4+'].includes(beds)) return null;

  return (
    <section aria-labelledby="housing-reference-studies" className="home-fit-hint">
      <h3 id="housing-reference-studies">Reference studies</h3>
      <article aria-labelledby="station-creek-title">
        <h4 id="station-creek-title">Station Creek</h4>
        <p>Edmon-based exterior and layout study · 4 bedrooms upstairs · Front two-car garage</p>
        <p><strong>Concept only.</strong> Lot fit is unverified. This study cannot be placed in the lot designer.</p>
        <details>
          <summary>Review Station Creek</summary>
          <figure>
            <img src={`${stationCreekAssets}/street.webp`} alt="Station Creek street view with its stepped gable, recessed left entry and garage" width={1200} loading="lazy" decoding="async" style={{ width: '100%', maxWidth: 760, height: 'auto' }} />
            <figcaption>Rendering from the study model. Site context is illustrative.</figcaption>
          </figure>
          <ul>
            <li><a href={`${stationCreekAssets}/detail.webp`} target="_blank" rel="noopener noreferrer">View the façade close-up</a></li>
            <li><a href={`${stationCreekAssets}/model.glb`} download="Station_Creek_Edmon_Study.glb">Download the building-only 3D model</a></li>
            <li><a href="https://www.nexustennessee.com/images/D.R.Horton-Edmon-Floorplan_Nexus-TN.jpg" target="_blank" rel="noopener noreferrer">View the source Edmon floor plan</a></li>
          </ul>
        </details>
      </article>
    </section>
  );
}
