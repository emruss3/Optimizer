/**
 * Vertical circulation for an apartment building's floor plates, checked against the plan's own stories (owner,
 * 2026-12-11, 1011 21st Ave N: "You have to have vertical circulation. Is this you or the engine?").
 *
 * The floor plates draw the exit stairs and elevator of the engine's code program (fn_mf_building_code, owner 12-09: "two
 * exit stairs where required, an elevator only where height and homes justify it"). On 1011 21st Ave N the engine's
 * program counted each 6-story bar as 1 story with all 64 homes on it ("one story: exits are doors at grade"), so the
 * plates drew six floors of homes with no stair and no elevator.
 *
 * The plates take the engine's program only where it describes the building the plan draws: the same residential
 * stories and about the same homes a floor, with a stair above the first floor and an elevator at the rulebook's height.
 * Otherwise they work the program out from the interior rulebook for the plan's stories and homes, and the disagreement
 * is kept as a finding for the Checks list and the Building stack, never dropped silently.
 */
import { DEFAULT_INTERIOR_RULES, type InteriorRules } from '../../../components/site-planner/interiorRules';
import type { BuildingCode } from './types';

/** The engine's code program for one building, as the plan element carries it (generateMfPlan engineEntryProps). */
export interface EngineCodeProgram {
  exitStairs: number;
  elevator: boolean;
  elevatorCars: number | null;
  /** residential stories the engine counted (building_code.stories) */
  stories: number | null;
  /** homes a floor the engine counted (building_code.homes_per_floor) */
  homesPerFloor: number | null;
  /** homes in the engine's structure (building_code.homes); the elevator cars serve these */
  homes: number | null;
}

/** IBC 1006.3.3/1006.3.4: one exit serves a story only at three stories or fewer and four homes a story or fewer. */
const SINGLE_EXIT_MAX_STORIES = 3;
const SINGLE_EXIT_MAX_HOMES_PER_STORY = 4;
/** Homes a floor agree when within this many: the engine's figure is a rounded-up average over its structure. */
const HOMES_PER_FLOOR_TOLERANCE = 1;

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** The code program from the interior rulebook for a building of `stories` residential stories and `homes` homes. */
export function rulebookCodeProgram(stories: number, homes: number, rules: InteriorRules = DEFAULT_INTERIOR_RULES): BuildingCode {
  const s = Math.max(1, Math.round(stories));
  const perFloor = Math.ceil(Math.max(0, homes) / s);
  // one story: the exits are doors at grade; up to three stories with four homes a story or fewer: one exit stair
  const exitStairs = s <= 1 ? 0
    : s <= SINGLE_EXIT_MAX_STORIES && perFloor <= SINGLE_EXIT_MAX_HOMES_PER_STORY ? 1
    : Math.max(2, Math.round(rules.stairsPerBuilding));
  const elevator = s >= rules.elevatorMinStories;
  const elevatorCars = elevator ? Math.max(1, Math.ceil(Math.max(0, homes) / rules.dwellingsPerCar)) : 0;
  return { exitStairs, elevator, elevatorCars };
}

export interface GuardedCodeProgram {
  code: BuildingCode;
  /** 'engine': the engine's program describes this building and the plates draw it; 'rulebook': they do not. */
  source: 'engine' | 'rulebook';
  /** Why the engine's program was not taken, in plain words; null when it was. */
  finding: string | null;
}

/**
 * The stairs and elevator the plates draw for an apartment building of `planStories` residential stories and `homes`
 * homes. `engine` null: the plan carries no code program, and the plates keep their own defaults (returns null).
 */
export function guardedCodeProgram(engine: EngineCodeProgram | null, planStories: number, homes: number,
  rules: InteriorRules = DEFAULT_INTERIOR_RULES): GuardedCodeProgram | null {
  if (!engine) return null;
  const stories = Math.max(1, Math.round(planStories));
  const structureHomes = engine.homes != null && engine.homes > 0 ? engine.homes : homes;
  const reasons: string[] = [];
  if (engine.stories != null && Math.round(engine.stories) !== stories)
    reasons.push(`counted ${Math.round(engine.stories)} ${Math.round(engine.stories) === 1 ? 'story' : 'stories'}; the plan draws ${stories}`);
  const planPerFloor = Math.ceil(structureHomes / stories);
  if (!reasons.length && engine.homesPerFloor != null && Math.abs(engine.homesPerFloor - planPerFloor) > HOMES_PER_FLOOR_TOLERANCE)
    reasons.push(`counted ${engine.homesPerFloor} homes a floor; the plan's ${structureHomes} homes on ${stories} stories are ${planPerFloor} a floor`);
  if (!reasons.length && stories > 1 && engine.exitStairs < 1)
    reasons.push(`has no exit stair for floors above the first`);
  if (!reasons.length && stories >= rules.elevatorMinStories && !engine.elevator)
    reasons.push(`has no elevator at ${stories} stories (the rulebook puts one in at ${rules.elevatorMinStories})`);
  if (!reasons.length) {
    return { code: { exitStairs: engine.exitStairs, elevator: engine.elevator, elevatorCars: engine.elevatorCars, source: 'engine' }, source: 'engine', finding: null };
  }
  const code = rulebookCodeProgram(stories, structureHomes, rules);
  const drawn = [
    code.exitStairs ? plural(code.exitStairs, 'exit stair') : 'no stair (one story: the exits are doors at grade)',
    code.elevator ? `an elevator bank of ${plural(code.elevatorCars ?? 1, 'car')}` : 'no elevator',
  ].join(' and ');
  const finding = `The engine's code program ${reasons[0]}. The plates use ${stories} and draw ${drawn} from the interior rulebook.`;
  return { code: { ...code, source: 'rulebook', finding }, source: 'rulebook', finding };
}
