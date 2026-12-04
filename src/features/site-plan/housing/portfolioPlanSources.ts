type PublishedPlan = {
  status: 'published' | 'variant';
  model: string;
  plansUrl: string;
  provenanceUrl: string;
  note: string;
};
type MissingPlan = {
  status: 'missing';
  model: string;
  provenanceUrl: string;
  note: string;
};
type PropertyPlan = {
  status: 'property';
  model: string;
  provenanceUrl: string;
  levels: readonly { label: string; url: string }[];
  note: string;
};
export type PortfolioPlanSource = PublishedPlan | MissingPlan | PropertyPlan;

// Published drawings describe the third-party reference, never the modeled catalog study.
export const PORTFOLIO_PLAN_SOURCES = {
  br01: {
    status: 'missing', model: 'Witherspoon by Ford Classic Homes',
    provenanceUrl: 'https://www.newhomesource.com/basiccommunity/community-202618/witherspoon-brentwood-tn-37027',
    note: 'The photo matches the Witherspoon gallery. Its homesite and drawing set are not verified.',
  },
  br02: {
    status: 'missing', model: '2022 Rosebrooke Parade of Homes',
    provenanceUrl: 'https://issuu.com/hbamt/docs/planbook-october-23-2022',
    note: 'The official 2022 event planbook is available. The illustration has not been matched to a specific planbook entry.',
  },
  gh01: {
    status: 'property', model: '1715 Warfield Drive · P. Shea Design',
    provenanceUrl: 'https://www.nashvillesmls.com/listing/3642336-1715-warfield-dr-nashville-tn-37215/',
    levels: [
      { label: 'Main level', url: 'https://feed-images.rewhosting.com/realtracs/jpeg/Property/RTC3642336/67fdc3ce92e6f3120b3f65c1d140fbb2-o.jpg' },
      { label: 'Upper level', url: 'https://feed-images.rewhosting.com/realtracs/jpeg/Property/RTC3642336/5df5d641a04d083eb8497bd001c7f2fe-o.jpg' },
    ],
    note: 'This property’s listing includes both floor-plan drawings. They are listing drawings, not an as-built or construction set.',
  },
  gh02: {
    status: 'missing', model: '4502 Belmont Park Terrace, Unit A',
    provenanceUrl: 'https://www.redfin.com/TN/Nashville/4502-Belmont-Park-Ter-37215/unit-A/home/189661987',
    note: 'The reference is linked to the Unit A listing. No matching floor-plan sheets were verified.',
  },
  fr01: {
    status: 'missing', model: 'Sara Ann · 3097 Conar Street, Westhaven',
    provenanceUrl: 'https://www.nashvillesmls.com/listing-realtracs-vow/2289297-3097-conar-street-wh-2208-franklin-tn-37064/',
    note: 'The exact listing names the plan and describes two bedrooms on the main level and a rear three-car garage. Actual sheets were not verified.',
  },
  fr02: {
    status: 'property', model: '1043 Southbrooke Boulevard · Hazel by Ford Classic Homes',
    provenanceUrl: 'https://www.redfin.com/TN/Franklin/1043-Southbrooke-Blvd-37064/home/182774779',
    levels: [
      { label: 'Main level', url: 'https://ssl.cdn-redfin.com/photo/145/bigphoto/968/3545968_52_1.jpg' },
      { label: 'Upper level', url: 'https://ssl.cdn-redfin.com/photo/145/bigphoto/968/3545968_53_1.jpg' },
    ],
    note: 'Both sheets are from the pictured home’s listing and replace the different-lot Hazel brochure. They show the layout, not verified dimensions or construction details.',
  },
  mj01: {
    status: 'published', model: 'Landon · Beazer Homes',
    provenanceUrl: 'https://www.newhomeguide.com/plans/landon/33606',
    plansUrl: 'https://www.beazer.com/nashville-TN/mt.-juliet/waterford-park/landon',
    note: 'The source names the Landon model. Both builder-published levels are available. Options and garage configurations can vary.',
  },
  mj02: {
    status: 'published', model: 'Calderwood · Century Communities',
    provenanceUrl: 'https://www.zillow.com/homedetails/8531-Turnbull-Dr-LOT-33-Pleasant-View-TN-37146/447958502_zpid/',
    plansUrl: 'https://www.centurycommunities.com/contentassets/41e9582d5513429499d4d58a7b84c85e/calderwood_brochure.pdf#page=2',
    note: 'The reference photo matches 8531 Turnbull Drive. This is the builder’s two-bay Calderwood brochure, not a record of the exact options built on that lot.',
  },
  ga01: {
    status: 'published', model: 'Briley · Southeastern Building',
    provenanceUrl: 'https://www.coldwellbanker.com/tn/gallatin/1215-kennesaw-blvd-lot-187/lid-P00800000GwLvUDioWYhzq0xfblSudhvUvoVuML5',
    plansUrl: 'https://southeasternbuilding.net/wp-content/uploads/2021/06/Briley-KF.pdf#page=2',
    note: 'The listing identifies the Briley. These are the builder’s first- and second-floor drawings for elevation A. Other elevations may differ.',
  },
  ga02: {
    status: 'published', model: 'Edmon · D.R. Horton',
    provenanceUrl: 'https://www.nexustennessee.com/Nexus-Tennessee-Master-Planned-Community-p2.php?pagename=Homes-and-Builders-DRHorton',
    plansUrl: 'https://www.nexustennessee.com/images/D.R.Horton-Edmon-Floorplan_Nexus-TN.jpg',
    note: 'The reference matches the community’s Edmon-MS illustration. The community publishes the main and upper levels together.',
  },
} satisfies Record<string, PortfolioPlanSource>;
