import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { Element } from '../engine/types';
import EnterpriseSitePlannerShell from './EnterpriseSitePlannerShell';

vi.mock('./site-planner/SitePlanCanvas', () => ({ SitePlanCanvas: () => null }));

const garage: Element = {
  id: 'mfgen-garage', type: 'parking', name: 'Garage', properties: { structured: true },
  geometry: { type: 'Polygon', coordinates: [[[0, 0], [10, 0], [10, 10], [0, 0]]] },
  metadata: { source: 'ai-generated', createdAt: '', updatedAt: '' },
};
const pin: Element = { ...garage, id: 'mfgen-pin-0', type: 'building', properties: { pinned: true } };

function openWithSelection(planElements: Element[]) {
  const onDeleteParking = vi.fn(), onDeleteBuildings = vi.fn();
  render(<EnterpriseSitePlannerShell parcel={{ ogc_fid: 553602 } as never}
    editing staticPlan planElements={planElements} initialSelectedIds={planElements.map(e => e.id)}
    onDeleteParking={onDeleteParking} onDeleteBuildings={onDeleteBuildings} />);
  return { onDeleteParking, onDeleteBuildings };
}

it.each(['Delete', 'toolbar'])('sends a garage deletion from %s to the workspace', source => {
  const { onDeleteParking, onDeleteBuildings } = openWithSelection([garage]);
  if (source === 'Delete') fireEvent.keyDown(window, { key: 'Delete' });
  else fireEvent.click(screen.getByTitle('Delete (Del)'));
  expect(onDeleteParking).toHaveBeenCalledWith(['mfgen-garage']);
  expect(onDeleteBuildings).not.toHaveBeenCalled();
});

it('rejects a mixed pin release and parking deletion on the keyboard too', () => {
  const { onDeleteParking, onDeleteBuildings } = openWithSelection([garage, pin]);
  expect(screen.getByTitle('Delete (Del)').hasAttribute('disabled')).toBe(true);
  fireEvent.keyDown(window, { key: 'Backspace' });
  expect(onDeleteParking).not.toHaveBeenCalled();
  expect(onDeleteBuildings).not.toHaveBeenCalled();
});

it('blocks local deletion of generated plan features without a workspace edit path', () => {
  const drive: Element = { ...garage, id: 'mfgen-drive-1', type: 'circulation', properties: {} };
  const { onDeleteParking, onDeleteBuildings } = openWithSelection([drive]);
  expect(screen.getByTitle('Delete (Del)').hasAttribute('disabled')).toBe(true);
  fireEvent.keyDown(window, { key: 'Delete' });
  expect(onDeleteParking).not.toHaveBeenCalled();
  expect(onDeleteBuildings).not.toHaveBeenCalled();
});

it('still permits local deletion in the standalone editor', () => {
  render(<EnterpriseSitePlannerShell parcel={{ ogc_fid: 553602 } as never}
    editing planElements={[garage]} initialSelectedIds={[garage.id]} />);
  const button = screen.getByTitle('Delete (Del)');
  expect(button.hasAttribute('disabled')).toBe(false);
  fireEvent.click(button);
  expect(button.hasAttribute('disabled')).toBe(true);
});
