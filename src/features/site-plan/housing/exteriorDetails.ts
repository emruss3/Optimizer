import { OAKVIEW_ID } from './guidedSmallLotDesigns';
import type { Finish, HomeDesign } from './originalDesigns';

export type PorchDetail = 'square' | 'timber' | 'masonry';
export interface ExteriorDetail {
  /** Larger weathered shingle field and all-elevation opening details. */
  envelopeFinish?: true;
  /** Actual shadow lines and beam profiles, with the original envelope unchanged. */
  depthFinish?: true;
  /** Finished eave and rake undersides without increasing the roof extent. */
  roofJoinery?: true;
  /** Oakview: split eaves, lined shared gutter, and rebuilt entry doors. */
  oakviewJoinery?: true;
  /** Physically scaled relief and clear daylight glazing on original non-Lanes plans. */
  materialRelief?: true;
  /** Version-gated work orders; never applied to pinned older meshes. */
  pilot?: 'row' | 'cottage' | 'lantern' | 'court';
  /** Index-aligned with the modeled porches. Changes the support and soffit, not the footprint. */
  porches?: PorchDetail[];
  masonry?: 'ashlar';
  joinery?: 'craft' | 'quiet';
  frontageFinish?: 'painted' | 'stone' | 'timber' | 'iron';
  gableCladding?: { color: string; finish: Finish };
  /** Street cornice for flat-roof attached homes. No projection through a party wall. */
  cornice?: boolean;
  garage?: 'dark' | 'wood' | 'painted';
  /** Per-volume slope-edge overhangs, in feet. Defaults to the existing overhang. */
  overhangFt?: number[];
}

/** Appearance-only revisions. Floor polygons, threshold anchors and the parking rules remain unchanged. */
const details: Readonly<Record<string, ExteriorDetail>> = {
  'tn-cedar-run-cottage-v1': { porches: ['timber'], overhangFt: [1.3] },
  'tn-marrow-glen-v1': { porches: ['masonry'], garage: 'painted', overhangFt: [1.25, .8, 1.05] },
  'tn-alder-mews-v1': { porches: ['square'], garage: 'dark', overhangFt: [1.05, 1, 1.05] },
  'tn-stonegate-two-story-v1': { porches: ['masonry', 'timber'], gableCladding: { color: '#c9c0ad', finish: 'board' }, garage: 'dark', overhangFt: [1.15, 1.3] },
  'tn-willowbend-ranch-v1': { porches: ['timber', 'timber'], gableCladding: { color: '#c3bfae', finish: 'board' }, garage: 'wood', overhangFt: [1.6, 1.5] },
  'tn-alley-row-v1': { porches: ['masonry'], cornice: true, garage: 'dark' },
  'tn-motor-court-v1': { porches: ['masonry'], masonry: 'ashlar', garage: 'wood', overhangFt: [1.15, 1.4, 1, 1.15] },
  'tn-garden-infill-v1': { porches: ['timber', 'timber'], garage: 'painted', overhangFt: [1.2, 1.05, 1.05] },
  'tn-lantern-narrow-v1': { garage: 'dark' },
  'tn-corner-porch-v1': { porches: ['square', 'square'], garage: 'painted', overhangFt: [1.25, 1.4] },
  'tn-crossfield-v1': { porches: ['masonry'], garage: 'dark', overhangFt: [1.2, 1.4] },
  'tn-waverly-lane-v1': { porches: ['square'], garage: 'wood', overhangFt: [1.05, 1.15] },
  'tn-harpeth-ranch-v1': { porches: ['masonry'], garage: 'wood', overhangFt: [1.55] },
  'tn-meadow-ranch-v1': { porches: ['timber'], garage: 'painted', overhangFt: [1.35, 1.5] },
  'tn-lockeland-cottage-v1': { porches: ['timber'], overhangFt: [1.25] },
  'tn-pocket-cottage-v1': { porches: ['square'], overhangFt: [1.05] },
  'tn-court-cottage-v1': { porches: ['masonry'], overhangFt: [1.4] },
};

export function detailCatalogHome(home: HomeDesign): HomeDesign {
  const exteriorDetail = details[home.id];
  return exteriorDetail ? { ...home, modelRevision: '2', exteriorDetail } : home;
}

const frontageJoinery: Readonly<Record<string,'craft'|'quiet'>> = {
  'tn-stonegate-two-story-v1': 'quiet',
  'tn-willowbend-ranch-v1': 'craft',
  'tn-waverly-lane-v1': 'craft',
  'tn-harpeth-ranch-v1': 'quiet',
  'tn-lockeland-cottage-v1': 'craft',
};

const frontageFinishes: Readonly<Record<string, [NonNullable<ExteriorDetail['joinery']>, NonNullable<ExteriorDetail['frontageFinish']>]>> = {
  'tn-cedar-run-cottage-v1': ['craft', 'timber'],
  'tn-marrow-glen-v1': ['quiet', 'stone'],
  'tn-alder-mews-v1': ['quiet', 'iron'],
  'tn-alley-row-v1': ['quiet', 'iron'],
  'tn-motor-court-v1': ['craft', 'stone'],
  'tn-garden-infill-v1': ['craft', 'timber'],
  'tn-lantern-narrow-v1': ['quiet', 'iron'],
  'tn-corner-porch-v1': ['craft', 'painted'],
  'tn-crossfield-v1': ['quiet', 'stone'],
  'tn-meadow-ranch-v1': ['craft', 'timber'],
  'tn-pocket-cottage-v1': ['quiet', 'painted'],
  'tn-court-cottage-v1': ['quiet', 'stone'],
};

export function detailFrontageJoinery(home: HomeDesign): HomeDesign {
  const finish = frontageFinishes[home.id];
  if (finish && home.exteriorDetail)
    return { ...home, modelRevision: '3', exteriorDetail: { ...home.exteriorDetail, joinery: finish[0], frontageFinish: finish[1] } };
  const joinery = frontageJoinery[home.id];
  return joinery && home.exteriorDetail
    ? { ...home, modelRevision: '3', exteriorDetail: { ...home.exteriorDetail, joinery } }
    : home;
}

const pilotDetails: Readonly<Record<string, NonNullable<ExteriorDetail['pilot']>>> = {
  'tn-alley-row-v1': 'row',
  'tn-court-cottage-v1': 'cottage',
  'tn-lantern-narrow-v1': 'lantern',
  'tn-motor-court-v1': 'court',
};

export function detailExteriorPilot(home: HomeDesign): HomeDesign {
  const pilot = pilotDetails[home.id];
  return pilot && home.exteriorDetail
    ? { ...home, modelRevision: '4', exteriorDetail: { ...home.exteriorDetail, pilot } }
    : home;
}

/** The catalog's non-Lanes family only. Keep both earlier generations reopenable. */
export function detailEnvelopeFinish(home: HomeDesign): HomeDesign {
  return home.exteriorDetail ? {
    ...home, modelRevision: home.exteriorDetail.pilot ? '5' : '4',
    exteriorDetail: { ...home.exteriorDetail, envelopeFinish: true },
  } : home;
}

export function detailDepthFinish(home: HomeDesign): HomeDesign {
  return home.exteriorDetail?.envelopeFinish ? {
    ...home, modelRevision: home.exteriorDetail.pilot ? '6' : '5',
    exteriorDetail: { ...home.exteriorDetail, depthFinish: true },
  } : home;
}

const roofJoineryPilot = new Set([
  'tn-stonegate-two-story-v1', 'tn-willowbend-ranch-v1', 'tn-harpeth-ranch-v1', 'tn-motor-court-v1',
]);

export function detailRoofJoinery(home: HomeDesign): HomeDesign {
  return roofJoineryPilot.has(home.id) && home.exteriorDetail?.depthFinish ? {
    ...home, modelRevision: String(Number(home.modelRevision) + 1),
    exteriorDetail: { ...home.exteriorDetail, roofJoinery: true },
  } : home;
}

export function detailMaterialRelief(home: HomeDesign): HomeDesign {
  return home.exteriorDetail?.depthFinish ? {
    ...home, modelRevision: String(Number(home.modelRevision) + 1),
    exteriorDetail: { ...home.exteriorDetail, materialRelief: true },
  } : home;
}

export function detailOakviewJoinery(home: HomeDesign): HomeDesign {
  if (home.id !== OAKVIEW_ID || !home.exteriorDetail) return home;
  return { ...home, modelRevision: '7', exteriorDetail: { ...home.exteriorDetail, roofJoinery: true, oakviewJoinery: true } };
}
