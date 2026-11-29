// Post-process chains own GPU memory beyond what EffectComposer.dispose() frees (audit 22f25e7, P1: "review disposal of
// passes, including partial construction failure"). three's composer disposes its two render targets and its copy pass,
// never the passes added to it: GTAOPass alone holds three render targets, two noise textures and four materials.

interface Disposable { dispose(): void }
interface Chain { passes: Disposable[]; dispose(): void }

/** Dispose every pass in a chain, then the chain. Each step is guarded so one failure does not strand the rest. */
export function disposeChain(chain: Chain | null | undefined): void {
  if (!chain) return;
  for (const p of chain.passes) { try { p.dispose(); } catch { /* keep going */ } }
  try { chain.dispose(); } catch { /* keep going */ }
}

/**
 * Build GPU resources so that a failure part way leaves nothing behind: everything handed to `own` is disposed, last first,
 * if `build` throws. Returns the build's result, or null after a failure (the error goes to `onError`).
 */
export function buildOrRelease<T>(build: (own: <D extends Disposable>(d: D) => D) => T, onError: (err: unknown) => void): T | null {
  const owned: Disposable[] = [];
  const own = <D extends Disposable>(d: D): D => { owned.push(d); return d; };
  try {
    return build(own);
  } catch (err) {
    for (const d of owned.reverse()) { try { d.dispose(); } catch { /* keep going */ } }
    onError(err);
    return null;
  }
}
