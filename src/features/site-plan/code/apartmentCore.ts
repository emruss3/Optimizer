/** Schematic R-2 rule screen. Neither a successful screen nor an exit count is
 * an approval of a path, a stair, equipment, or a permit. Unknown stays unknown. */
export interface R2CodeProfile {
  id: string;
  adopted: string;
  amendment: string | null;
  standard: { maximumStory: number; maximumDwellingsPerFloor: number; travelFt: number };
  local: { maximumStory: number; maximumDwellingsPerFloor: number; travelFt: number; doorToStairFt: number } | null;
  stretcherStories: number;
}
export const nashvilleApartmentCode = {
  id: 'metro-nashville-ibc2024-bl2025-898',
  adopted: 'https://www.nashville.gov/departments/codes/codes-administration/adopted-codes-list',
  amendment: 'https://nashville.legistar.com/LegislationDetail.aspx?FullText=1&GUID=B8491A2F-6B1C-4507-A310-2058064BA422&ID=7433986',
  standard: { maximumStory: 3, maximumDwellingsPerFloor: 4, travelFt: 125 },
  local: { maximumStory: 6, maximumDwellingsPerFloor: 4, travelFt: 125, doorToStairFt: 20 },
  stretcherStories: 4,
} as const satisfies R2CodeProfile;

type Evidence = true | false | null;
export interface R2Story {
  /** Above-grade ordinal, or 0 for a basement being screened. */
  gradeStory: number;
  dwellings: number;
  occupantLoad: number | null;
  proposedIndependentExits: number | null;
  farthestExitTravelFt: number | null;
  farthestUnitDoorToStairFt: number | null;
}
export interface ApartmentCoreInput {
  /** The authority must be resolved from the parcel and permit basis, never guessed from an address. */
  profile: R2CodeProfile | null;
  storiesAboveGrade: number | null;
  storiesBelowGrade: number | null;
  /** Floors served by this exit arrangement. Does not include an unmodeled roof or mixed occupancy. */
  stories: readonly R2Story[];
  sprinkler: '13' | '13R' | 'other' | null;
  rescueOpenings: Evidence;
  localException: {
    insideUzo: Evidence;
    onlySingleStairBuildingOnParcel: Evidence;
    notBoardingHouse: Evidence;
    /** Rated enclosure and separation, applicable pressurization, corridor and door ratings,
     *  stair clear width, level count including accessory uses, and discharge all checked. */
    protectionAndDischargeVerified: Evidence;
  };
  /** A classification input from the accessible-route analysis, not a consequence of the story count. */
  verticalAccessibleRouteRequired: Evidence;
  coveredFha: Evidence;
  /** Evidence of a continuous accessible path, whether by elevator, ramp or another permitted means. */
  verticalAccessibleRouteVerified: Evidence;
  /** Scope for this candidate's shared passenger elevators, not necessarily all private residential areas. */
  adaApplies: Evidence;
  proposedCars: readonly {
    accessible: Evidence;
    stretcherCapableAndEmergencyAccessToAllFloors: Evidence;
  }[];
}

const all = (items: Evidence[]): Evidence =>
  items.includes(false) ? false : items.includes(null) ? null : true;

const measuredAtMost = (a: number | null, max: number): Evidence => a == null ? null : a <= max;
const minByOccupants = (n: number | null) => n == null ? null : n > 1000 ? 4 : n > 500 ? 3 : 2;

export function screenApartmentCore(input: ApartmentCoreInput) {
  const p = input.profile, l = input.localException;
  const stories = input.stories.map(s => {
    const ordinary = minByOccupants(s.occupantLoad);
    const standard = !p ? null : all([
      s.gradeStory <= p.standard.maximumStory, s.dwellings <= p.standard.maximumDwellingsPerFloor,
      measuredAtMost(s.farthestExitTravelFt, p.standard.travelFt),
      input.sprinkler == null ? null : input.sprinkler === '13' || input.sprinkler === '13R',
      input.rescueOpenings,
    ]);
    const localRule = p?.local;
    const local = !p ? null : !localRule ? false : all([
      measuredAtMost(input.storiesAboveGrade, localRule.maximumStory),
      s.gradeStory <= localRule.maximumStory,
      // The local exception limits every floor of the proposed building, not the average.
      input.stories.every(f => f.dwellings <= localRule.maximumDwellingsPerFloor),
      l.insideUzo, l.onlySingleStairBuildingOnParcel, l.notBoardingHouse, l.protectionAndDischargeVerified,
      input.sprinkler == null ? null : input.sprinkler === '13',
      measuredAtMost(s.farthestExitTravelFt, localRule.travelFt),
      measuredAtMost(s.farthestUnitDoorToStairFt, localRule.doorToStairFt),
    ]);
    const singleExit = standard === true || local === true ? true
      : standard === false && local === false ? false : null;
    // A favorable story calculation does not by itself establish a continuous
    // one-stair building, exit remoteness, capacity or discharge.
    const minimumExits = !p ? null : singleExit === true ? 1 : ordinary;
    return { gradeStory: s.gradeStory, singleExit, minimumExits,
      status: !p || s.proposedIndependentExits == null ? 'review' as const
        : s.proposedIndependentExits === 1 && singleExit == null ? 'review' as const
        : minimumExits == null ? 'review' as const
        : s.proposedIndependentExits < minimumExits ? 'reject' as const : 'screened' as const };
  });
  const cars = input.proposedCars;
  const multiLevelCovered = input.coveredFha === true && cars.length > 0;
  // Require the shared passenger cars in the model to be accessible. ADA
  // applies where scoped; FHA and IBC/A117.1 are distinct determinations.
  const needsAccessibleCars = cars.length > 0 &&
    (input.adaApplies === true || input.verticalAccessibleRouteRequired === true || multiLevelCovered);
  const accessibleCars = needsAccessibleCars ? all(cars.map(c => c.accessible)) : null;
  const four = p?.stretcherStories;
  const stretcherRequired = !four || !cars.length ? (p ? false : null)
    : (input.storiesAboveGrade ?? 0) >= four || (input.storiesBelowGrade ?? 0) >= four ? true
    : input.storiesAboveGrade == null || input.storiesBelowGrade == null ? null : false;
  const stretcher = stretcherRequired === true ? cars.some(c => c.stretcherCapableAndEmergencyAccessToAllFloors === true) ? true
    : cars.some(c => c.stretcherCapableAndEmergencyAccessToAllFloors == null) ? null : false : null;
  return { stories, coveredElevatorBuilding: multiLevelCovered, singleStairEligible: stories.length ? all(stories.map(s => s.singleExit)) : null,
    verticalAccessibleRouteRequired: input.verticalAccessibleRouteRequired,
    needsAccessibleCars, accessibleCars, stretcherRequired, stretcher,
    // A required accessible vertical route might also be provided by a compliant ramp.
    // Not choosing an elevator is therefore unresolved, not an automatic code violation.
    elevatorStatus: accessibleCars === false || stretcher === false ||
      (input.verticalAccessibleRouteRequired === true && input.verticalAccessibleRouteVerified === false) ? 'reject' as const
      : !p || input.verticalAccessibleRouteRequired == null ||
        (input.verticalAccessibleRouteRequired === true && input.verticalAccessibleRouteVerified !== true) ||
        (cars.length>0 && (!needsAccessibleCars || accessibleCars == null ||
          (stretcherRequired !== false && stretcher !== true))) ? 'review' as const : 'screened' as const };
}
