import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import MtViewStreetEntryStudy from './MtViewStreetEntryStudy';
import { gradeMassingSite } from '../render3d/terrain';

vi.mock('../render3d/RenderView', () => ({
  RenderView: ({ studyData, scene, onFail }: import('../render3d/RenderView').RenderViewProps) => (
    <div data-testid="study-renderer" data-scene={scene.identity.key}
      data-routes={studyData ? gradeMassingSite(studyData)?.entries?.filter(e => e.state === 'connected').length : null}>
      <button type="button" onClick={() => onFail(new Error('WebGL is unavailable'))}>Interrupt renderer</button>
    </div>
  ),
}));

it('uses the draft geometry for both sections and 3D and keeps the section usable after a renderer failure', async () => {
  const close = vi.fn();
  render(<MtViewStreetEntryStudy onClose={close} />);
  const dialog = within(screen.getByTestId('mt-view-draft-dialog'));
  const sections = () => dialog.getAllByTestId('mt-view-draft-entry-section');
  expect(dialog.getByTestId('mt-view-draft-count')).toHaveTextContent('2 of 2 entrances');
  expect(sections()[0]).toHaveTextContent('Threshold 603.89 ft → frontage 603.70 ft');
  expect(sections()[1]).toHaveTextContent('Threshold 605.21 ft → frontage 604.76 ft');
  expect(dialog.getByText(/Existing public sidewalk and driveway crossing are unverified/)).toBeInTheDocument();
  expect(dialog.getByText(/The draft shows a proposed frontage walk, not an off-site connection/)).toBeInTheDocument();
  expect(dialog.getByText('Metro sidewalk inventory', { selector: 'a' })).toHaveAttribute('href', expect.stringContaining('/Sidewalks_View/FeatureServer/0'));
  fireEvent.click(dialog.getByTestId('mt-view-draft-3d'));
  const renderer = await dialog.findByTestId('study-renderer');
  expect(renderer).toHaveAttribute('data-scene', '660125|street-entry-study:8108ff30');
  expect(renderer).toHaveAttribute('data-routes', '2');
  fireEvent.click(dialog.getByText('Interrupt renderer'));
  expect(dialog.getByTestId('mt-view-draft-no-3d')).toHaveTextContent('3D graphics are unavailable');
  fireEvent.click(dialog.getByText('Back to plan & sections'));
  expect(sections()).toHaveLength(2);
  fireEvent.click(dialog.getByTestId('mt-view-draft-close'));
  expect(close).toHaveBeenCalledOnce();
}, 15_000);
