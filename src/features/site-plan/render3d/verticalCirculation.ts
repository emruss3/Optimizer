/**
 * Vertical circulation on the apartment floor plates, read from what the plates draw (owner, 2026-12-11, 1011 21st Ave
 * N: "You have to have vertical circulation. Is this you or the engine?"). Every floor above the first is reached by an
 * exit stair, and a building at the rulebook's elevator height has an elevator bank. This reads the typical plate (the
 * plate of every floor above the first), so a plan whose plates draw six floors of homes and no core fails here.
 */
import { DEFAULT_INTERIOR_RULES } from '../../../components/site-planner/interiorRules';
import type { DrawingScene } from '../scene/types';
import { makeUnitStudy, residentialStoryCount } from './unitStudy';

export interface BuildingCirculation {
  buildingId: string;
  building: string;
  stories: number;
  /** exit stairs the floors above the first draw */
  stairs: number;
  /** elevator banks they draw */
  elevatorBanks: number;
  needsStair: boolean;
  needsElevator: boolean;
  ok: boolean;
  /** the engine's code program did not describe this building; the plates drew the rulebook's (scene/buildingCodeGuard) */
  codeFinding: string | null;
}

export function verticalCirculation(scene: DrawingScene | null | undefined): BuildingCirculation[] {
  if (!scene) return [];
  return scene.buildings.filter(b => b.use === 'apartments').flatMap(b => {
    const plate = makeUnitStudy(b);
    if (!plate) return [];
    const stories = residentialStoryCount(b);
    const rules = b.apartmentBrief?.rules ?? DEFAULT_INTERIOR_RULES;
    const stairs = plate.coreKinds.filter(k => k === 'stair').length;
    const elevatorBanks = plate.coreKinds.filter(k => k === 'elevator-bank').length;
    const needsStair = stories > 1;
    const needsElevator = stories >= rules.elevatorMinStories;
    return [{
      buildingId: b.id, building: b.tag, stories, stairs, elevatorBanks, needsStair, needsElevator,
      ok: (!needsStair || stairs > 0) && (!needsElevator || elevatorBanks > 0),
      codeFinding: b.buildingCode?.source === 'rulebook' ? b.buildingCode.finding ?? null : null,
    }];
  });
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** What a building's plates draw for circulation, in a few words: "2 exit stairs and an elevator bank". */
export function circulationDrawn(c: Pick<BuildingCirculation, 'stairs' | 'elevatorBanks'>): string {
  const parts = [c.stairs ? plural(c.stairs, 'exit stair') : 'no stair', c.elevatorBanks ? (c.elevatorBanks === 1 ? 'an elevator bank' : plural(c.elevatorBanks, 'elevator bank')) : 'no elevator'];
  return parts.join(' and ');
}
