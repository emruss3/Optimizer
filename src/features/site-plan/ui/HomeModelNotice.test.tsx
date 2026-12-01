import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { HomeModelNotice } from './HomeModelNotice';

it('puts a visible schematic warning and reason on the 3D canvas for the selected house', () => {
  const issues = [{ id: 'first', reason: 'No authored 3D geometry is available.' }, { id: 'second', reason: 'The selected authored model revision is unavailable.' }];
  const { rerender } = render(<HomeModelNotice issues={issues} selectedId="second" />);
  expect(screen.getByRole('status').textContent).toBe('Selected home shown as schematic massing. The selected authored model revision is unavailable.');
  rerender(<HomeModelNotice issues={issues} />);
  expect(screen.getByRole('status').textContent).toContain('2 assigned homes are shown as schematic massing');
  rerender(<HomeModelNotice issues={[]} />);
  expect(screen.queryByRole('status')).toBeNull();
});
