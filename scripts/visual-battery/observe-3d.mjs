/** Serialized into the browser by Playwright. No imports or closure state. */
export function read3dReadiness() {
  if (document.querySelector('[data-testid="massing-no-webgl"]')) return 'no-webgl';
  if (document.querySelector('[data-testid="massing-unavailable"]')) return 'interrupted';
  const view = document.querySelector('[data-testid="massing-3d"]');
  if (view?.getAttribute('data-rendered') === 'pbr') return view.getAttribute('data-ready') === 'true' ? 'ready' : false;
  if (view?.getAttribute('data-rendered') === 'true') return 'classic';
  return /Generate a plan to see the 3D massing/.test(document.body.innerText ?? '') ? 'no plan' : false;
}

export function describe3dFailure(state, elapsedMs) {
  if (state === 'no-webgl') return 'The 3D view reported that WebGL is unavailable on the test device';
  if (state === 'interrupted') return 'The 3D view was interrupted before the first usable frame';
  if (state == null) return `The 3D view was not ready ${Math.round(elapsedMs / 1000)} s after it was opened`;
  return null;
}
