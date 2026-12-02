import type { SceneIdentity } from '../scene/types';

type StillIdentity = Pick<SceneIdentity, 'key' | 'planRevision' | 'appearanceRevision'> & { style?: string };
export type RenderStill = { identity: StillIdentity; src: string };
export const stillIdentity = ({ key, planRevision, appearanceRevision, style }: StillIdentity) => JSON.stringify([key, planRevision, appearanceRevision, style]);

export function fallbackStill(scene: StillIdentity | undefined, still?: RenderStill | null) {
  if (!scene || !still || still.identity.key !== scene.key) return null;
  return { src: still.src, current: stillIdentity(scene) === stillIdentity(still.identity) };
}

export function RenderUnavailable({ noWebgl, scene, still, onBack, onRetry }: {
  noWebgl: boolean;
  scene: StillIdentity | undefined;
  still?: RenderStill | null | undefined;
  onBack?: (() => void) | undefined;
  onRetry?: (() => void) | undefined;
}) {
  const preview = fallbackStill(scene, still);
  return <div className="flex h-full min-h-0 items-center justify-center overflow-auto bg-slate-50 p-5 text-center text-slate-700" role="status" data-testid={noWebgl ? 'massing-no-webgl' : 'massing-unavailable'}>
    <div className="flex max-w-xl flex-col items-center gap-3">
      <h3 className="font-semibold text-slate-900">{noWebgl ? '3D graphics unavailable in this browser' : 'Interactive 3D was interrupted'}</h3>
      <p className="text-sm">Your plan, selection and edits are unchanged.</p>
      {preview && <figure className="w-full">
        <img src={preview.src} alt="Illustrated still of the site plan" className="mx-auto max-h-56 rounded border object-contain" />
        <figcaption className="mt-1 text-xs">{preview.current ? 'Illustrated still of this revision. Not interactive.' : 'Illustrated still from a previous revision. It may not match the current plan.'}</figcaption>
      </figure>}
      <div className="flex flex-wrap justify-center gap-2">
        {onBack && <button type="button" className="rounded border bg-white px-3 py-1.5 text-sm font-medium" onClick={onBack}>Back to 2D Plan</button>}
        {!noWebgl && onRetry && <button type="button" className="rounded border bg-white px-3 py-1.5 text-sm font-medium" onClick={onRetry}>Retry 3D</button>}
      </div>
    </div>
  </div>;
}
