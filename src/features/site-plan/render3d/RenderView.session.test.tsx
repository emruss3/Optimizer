import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { PerspectiveCamera } from 'three';
import type { Element } from '../../../engine/types';
import { forgetViews } from '../../../lib/viewMemory';
import { buildDrawingScene } from '../scene/buildScene';
import { RenderView } from './RenderView';

// Exercise RenderView's real OrbitControls, unmount and deferred rebuild without a GPU.
const draw = vi.hoisted(() => vi.fn<(camera: PerspectiveCamera) => void>());
vi.mock('./quality', () => ({ webGL2Available: () => true, renderQuality: () => 'light' }));
vi.mock('./stage', () => ({
  createStage: () => ({
    scene: {}, ready: Promise.resolve(), render: draw, setSun() {}, invalidateShadows() {}, settling: () => false, dispose() {},
  }),
}));
vi.mock('./siteScene', () => ({
  groundMeshSwitch: () => false, loadTreeKit: () => false,
  buildSiteModel: () => ({
    focus: { x: 0, y: 0, radius: 30 }, built: { x: 4, y: 5, radius: 15 },
    ground: { subjects: [], approaches: [] }, groundAt: () => 0, extent: 100, pick: [],
    ready: Promise.resolve(), portfolioReady: Promise.resolve(), portfolioMeshFailures: [],
    hasDetailedVegetation: () => false, releaseGpu() {}, dispose() {},
  }),
}));

const elements: Element[] = [{
  id: 'house', type: 'building', name: 'Home',
  geometry: { type: 'Polygon', coordinates: [[[0, 0], [10, 0], [10, 15], [0, 15], [0, 0]]] },
  properties: { floors: 2 },
  metadata: { createdAt: '', updatedAt: '', source: 'ai-generated' },
}];
const plan = (parcelId = 550510, units = 1) =>
  buildDrawingScene({ parcelId, schemeId: 'example', elements, schedule: { units } })!;
const shot = () => JSON.parse(screen.getByTestId('massing-3d').dataset.shot!);
const camera = () => draw.mock.calls[draw.mock.calls.length - 1]![0];
const ready = () => waitFor(() => expect(screen.getByTestId('massing-3d').dataset.ready).toBe('true'));
async function open(scene = plan()) {
  const view = render(<RenderView scene={scene} elements={elements} onFail={error => { throw error; }} />);
  await ready();
  return view;
}

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.spyOn(window.Element.prototype, 'clientWidth', 'get').mockReturnValue(1200);
  vi.spyOn(window.Element.prototype, 'clientHeight', 'get').mockReturnValue(800);
  forgetViews();
  draw.mockClear();
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it('returns to Illustrated and the same orbit after Financials unmounts the model', async () => {
  const scene = plan();
  const view = await open(scene);
  fireEvent.click(screen.getByTestId('render-display-rendering'));
  await ready();
  fireEvent.click(screen.getByTestId('render-views'));
  fireEvent.click(screen.getByTestId('camera-turn-right'));
  const previous = shot();
  const position = camera().position.clone();
  expect(previous.shot).toBe('custom');
  view.unmount();

  await open(scene);
  expect(screen.getByTestId('massing-3d').dataset.look).toBe('rendering');
  expect(camera().position.distanceTo(position)).toBeLessThan(1e-6);
  expect(shot()).toMatchObject(previous);
  expect(screen.getByTestId('camera-label').textContent).toContain('turned right');
});

it('keeps views separate across parcels and plan revisions with identical geometry', async () => {
  const view = await open();
  fireEvent.click(screen.getByTestId('render-display-rendering'));
  await ready();
  fireEvent.click(screen.getByTestId('render-views'));
  fireEvent.click(screen.getByTestId('camera-top'));
  view.unmount();

  for (const scene of [plan(550510, 2), plan(680719)]) {
    const other = await open(scene);
    expect(screen.getByTestId('massing-3d').dataset.look).toBe('review');
    expect(shot().shot).toBe('iso');
    other.unmount();
  }
  await open();
  expect(shot().shot).toBe('top');
});

it('keeps the selected look when returning from Present mode', async () => {
  const view = await open();
  fireEvent.click(screen.getByTestId('render-present'));
  await ready();
  expect(screen.getByTestId('massing-3d').dataset.look).toBe('rendering');
  view.unmount();
  await open();
  expect(screen.getByTestId('massing-3d').dataset.look).toBe('review');
});

it('remembers a look selected immediately before unmount, while its build is still pending', async () => {
  const view = await open();
  fireEvent.click(screen.getByTestId('render-views'));
  fireEvent.click(screen.getByTestId('camera-top'));
  fireEvent.click(screen.getByTestId('render-display-rendering'));
  view.unmount();

  await open();
  expect(screen.getByTestId('massing-3d').dataset.look).toBe('rendering');
  expect(shot().shot).toBe('top');
});

it('returns to the orbit from before Street view instead of restoring a walker without walk controls', async () => {
  const view = await open();
  fireEvent.click(screen.getByTestId('render-views'));
  fireEvent.click(screen.getByTestId('camera-turn-right'));
  const orbit = shot();
  const canvas = screen.getByLabelText('Rendering of the site plan');
  vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 1200, 800));
  camera().updateMatrixWorld();
  fireEvent.click(screen.getByTestId('camera-walk'));
  fireEvent(canvas, Object.assign(new Event('drop', { bubbles: true }), { clientX: 600, clientY: 400 }));
  expect(shot().shot).toBe('walk');
  view.unmount();

  await open();
  expect(screen.getByTestId('massing-3d').dataset.walk).toBe('off');
  expect(shot()).toMatchObject(orbit);
});
