import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { HomeModelNotice } from './HomeModelNotice';

it('puts a visible schematic warning and reason on the 3D canvas for the selected house', () => {
  const issues = [
    { id: 'first', reason: 'No authored 3D geometry is available.', designId: 'missing-a' },
    { id: 'second', reason: 'The selected authored model revision is unavailable.', designId: 'rev-b' },
  ];
  const { rerender } = render(<HomeModelNotice issues={issues} selectedId="second" />);
  expect(screen.getByRole('status').textContent).toMatch(/Selected home shown as schematic massing\. Design rev-b\./);
  expect(screen.getByRole('status').textContent).toMatch(/will not substitute quietly/);
  rerender(<HomeModelNotice issues={issues} />);
  expect(screen.getByRole('status').textContent).toContain('2 assigned homes are shown as schematic massing');
  expect(screen.getByRole('status').textContent).toMatch(/No silent substitution/);
  rerender(<HomeModelNotice issues={[]} />);
  expect(screen.queryByRole('status')).toBeNull();
});
