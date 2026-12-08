type PublishedPlan = {
  reportedFinishedSf?: number;
  referenceAreaBasis?: 'builder model' | 'property listing';
  status: 'published' | 'variant';
  model: string;
  plansUrl: string;
  provenanceUrl: string;
  note: string;
};
type MissingPlan = {
  reportedFinishedSf?: number;
  status: 'missing';
  model: string;
  provenanceUrl: string;
  note: string;
};
type SheetPlan = {
  status: 'property' | 'partial' | 'model';
  model: string;
  provenanceUrl: string;
  levels: readonly { label: string; url: string; kind?: 'elevation' }[];
  reportedFinishedSf?: number;
  referenceAreaBasis?: 'builder model' | 'property listing';
  note: string;
};
export type PortfolioPlanSource = PublishedPlan | MissingPlan | SheetPlan;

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
    reportedFinishedSf: 5393,
    note: 'This property’s listing includes both floor-plan drawings. They are listing drawings, not an as-built or construction set.',
  },
  gh02: {
    status: 'missing', model: '4502B Belmont Park Terrace · Unit B',
    provenanceUrl: 'https://www.redfin.com/TN/Nashville/Unknown-37215/home/191874768',
    reportedFinishedSf: 4683,
    note: 'The inspiration photo is from Unit B. The listing describes three indoor/outdoor levels. No matching floor-plan sheets were verified.',
  },
  fr01: {
    status: 'partial', model: 'Sara Ann · 3097 Conar Street, Westhaven',
    provenanceUrl: 'https://www.nashvillesmls.com/listing-realtracs-vow/2289297-3097-conar-street-wh-2208-franklin-tn-37064/',
    levels: [
      { label: 'Main level', url: 'https://ssl.cdn-redfin.com/photo/145/bigphoto/297/2289297_1.jpg' },
      { label: 'Front elevation', url: 'https://ssl.cdn-redfin.com/photo/145/bigphoto/297/2289297_2.jpg', kind: 'elevation' },
    ],
    reportedFinishedSf: 4117,
    note: 'The exact listing has the first floor and front elevation. The exact upper level was not recovered. A two-car Sara Ann variant is not a substitute.',
  },
  fr02: {
    status: 'property', model: '1043 Southbrooke Boulevard · Hazel by Ford Classic Homes',
    reportedFinishedSf: 2847, referenceAreaBasis: 'property listing',
    provenanceUrl: 'https://www.redfin.com/TN/Franklin/1043-Southbrooke-Blvd-37064/home/182774779',
    levels: [
      { label: 'Main level', url: 'https://ssl.cdn-redfin.com/photo/145/bigphoto/968/3545968_52_1.jpg' },
      { label: 'Upper level', url: 'https://ssl.cdn-redfin.com/photo/145/bigphoto/968/3545968_53_1.jpg' },
    ],
    note: 'Both sheets are from the pictured home’s listing and replace the different-lot Hazel brochure. They show the layout, not verified dimensions or construction details.',
  },
  mj01: {
    status: 'model', model: 'Landon · Beazer Homes',
    reportedFinishedSf: 2884, referenceAreaBasis: 'builder model',
    provenanceUrl: 'https://www.newhomeguide.com/plans/landon/33606',
    levels: [
      { label: 'Main level', url: 'https://images.newhomeguide.com/ba89da4a793cb1d1238bd04977664d12.gif' },
      { label: 'Upper level', url: 'https://images.newhomeguide.com/73468a7aaa041d20415dbac2c3ef9af4.gif' },
    ],
    note: 'Both floors came from the same marketing page as the inspiration photo. The sheets show model options, not the configuration of a specific lot.',
  },
  mj02: {
    status: 'property', model: '8531 Turnbull Drive, Lot 33 · Century Communities Calderwood',
    reportedFinishedSf: 2641, referenceAreaBasis: 'property listing',
    provenanceUrl: 'https://www.zillow.com/homedetails/8531-Turnbull-Dr-LOT-33-Pleasant-View-TN-37146/447958502_zpid/',
    levels: [
      { label: 'Main level', url: 'https://photos.zillowstatic.com/fp/8c1d709e3dfdf488db446ff97ac84a69-cc_ft_1536.jpg' },
      { label: 'Upper level', url: 'https://photos.zillowstatic.com/fp/9fa5228ec4f85eb0db0cc7f4a883245f-cc_ft_1536.jpg' },
    ],
    note: 'Both floor plans were published in the exact lot’s listing. They are not verified as-built drawings.',
  },
  ga01: {
    status: 'variant', model: 'Briley · Southeastern Building',
    reportedFinishedSf: 2000, referenceAreaBasis: 'property listing',
    provenanceUrl: 'https://www.redfin.com/TN/Gallatin/1215-Kennesaw-Blvd-37066/home/194247247',
    plansUrl: 'https://southeasternbuilding.net/wp-content/uploads/2021/06/Briley-KF.pdf#page=2',
    note: 'The listing identifies the Briley. These are the builder’s first- and second-floor drawings for elevation A. The option set on Lot 187 is not verified.',
  },
  ga02: {
    status: 'model', model: 'Edmon-MS · D.R. Horton',
    reportedFinishedSf: 1821, referenceAreaBasis: 'builder model',
    provenanceUrl: 'https://www.nexustennessee.com/Nexus-Tennessee-Master-Planned-Community-p2.php?pagename=Homes-and-Builders-DRHorton',
    levels: [{ label: 'Both levels', url: 'https://nexustennessee.com/images/D.R.Horton-Edmon-Floorplan_Nexus-TN.jpg' }],
    note: 'The reference matches the community’s Edmon-MS illustration. The community publishes the main and upper levels together.',
  },
} satisfies Record<string, PortfolioPlanSource>;

export const hasReferenceSheets = (source: PortfolioPlanSource): source is SheetPlan => 'levels' in source;
