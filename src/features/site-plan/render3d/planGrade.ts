/**
 * SPD-5 / NUM-11 / GP-8 step 1: one grade per plan revision inside the workspace.
 *
 * The takeoff, Grading and Utilities views, designed-street profiles and section
 * ground all grade the same sheet model. Concurrent callers used to race past
 * terrain's WeakMap and each run gradeMassingSiteOnce. This reader shares one
 * in-flight promise keyed on the MassingData object and the plan revision.
 *
 * Step 2 (pass this grade into the 3D build) waits on ground-mesh step 7.
 * Do not change terrain.ts, siteScene.ts or RenderView's model key here.
 */
import type { MassingData } from '../ui/massingData';
import type { Grade } from './terrain';

export type PlanGrade = { data: MassingData; grade: Grade | null };

export type PlanGradeReader = () => Promise<PlanGrade>;

export function createPlanGradeReader(opts: {
  readData: () => Promise<MassingData>;
  revision: () => string | null;
  /** Injected in tests. Defaults to terrain.gradeMassingSite. */
  grade?: (data: MassingData) => Grade | null | Promise<Grade | null>;
}): PlanGradeReader {
  let pending: Promise<PlanGrade> | null = null;
  let heldData: MassingData | null = null;
  let heldRevision: string | null | undefined = undefined;

  return async function readPlanGrade(): Promise<PlanGrade> {
    const data = await opts.readData();
    const revision = opts.revision();
    if (pending && heldData === data && heldRevision === revision) return pending;
    heldData = data;
    heldRevision = revision;
    const run = (async (): Promise<PlanGrade> => {
      const gradeFn = opts.grade ?? (await import('./terrain')).gradeMassingSite;
      return { data, grade: await gradeFn(data) };
    })();
    pending = run;
    void run.catch(() => {
      if (pending === run) {
        pending = null;
        heldData = null;
        heldRevision = undefined;
      }
    });
    return run;
  };
}
