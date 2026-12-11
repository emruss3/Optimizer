/** The two parts of opening the 3D view, named so the page can say which one is running. */
export type BuildPhase = 'grading' | 'building';

/**
 * Yield a frame so "Grading the site" can paint, grade, yield again so "Building the model" can paint,
 * then build. Grading and the model stay two turns. A call that is no longer active returns null and
 * does not build.
 */
export async function stageSiteBuild<T>(opts: {
  active: () => boolean;
  yieldFrame: () => Promise<void>;
  grade: () => void;
  build: () => T;
  onPhase: (phase: BuildPhase) => void;
}): Promise<T | null> {
  opts.onPhase('grading');
  await opts.yieldFrame();
  if (!opts.active()) return null;
  opts.grade();
  if (!opts.active()) return null;
  opts.onPhase('building');
  await opts.yieldFrame();
  if (!opts.active()) return null;
  return opts.build();
}
