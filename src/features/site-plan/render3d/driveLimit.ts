/**
 * The one driveway grade limit (site audit 12-10, GRD-10: the planner screen held driveways to 12% and the Grading tab's
 * lot schedule to 12.5%, "two limits for one rule"). It is the plan's standard, STREET_STANDARDS.driveMaxGrade, read
 * here by the Grading tab's check and lot schedule and by the planner screen's driveway notice.
 */
import { STREET_STANDARDS } from './streetDesign';

/** The steepest driveway the plan allows, percent. */
export const DRIVE_LIMIT_PCT = Math.round(STREET_STANDARDS.driveMaxGrade * 1000) / 10;

/** Whether a driveway grade, in percent to one decimal as the report measures it, is over the limit. */
export const driveOverLimit = (gradePct: number): boolean => gradePct > DRIVE_LIMIT_PCT + 0.05;
