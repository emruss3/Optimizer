import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { HomeModelNotice } from './HomeModelNotice';

it('shows a model availability warning and the reason for the selected house', () => {
  const issues = [
    { id: 'first', reason: 'No authored 3D geometry is available.', designId: 'missing-a' },
    { id: 'second', reason: 'The selected authored model revision is unavailable.', designId: 'rev-b' },
  ];
  const { rerender } = render(<HomeModelNotice issues={issues} selectedId="second" />);
  expect(screen.getByRole('status').textContent).toMatch(/Selected home has no eligible catalog model to show\. Design rev-b\./);
  expect(screen.getByRole('status').textContent).toMatch(/No substitute house is shown/);
  rerender(<HomeModelNotice issues={issues} />);
  expect(screen.getByRole('status').textContent).toContain('2 assigned homes have no eligible catalog model to show');
  expect(screen.getByRole('status').textContent).toMatch(/No substitute house is shown/);
  rerender(<HomeModelNotice issues={[]} />);
  expect(screen.queryByRole('status')).toBeNull();
});

it('labels a lot with no home as Empty with its pad, not as a generic home or a missing asset', () => {
  render(<HomeModelNotice issues={[{ id: 'a', kind: 'unassigned', reason: 'No catalog design is assigned to this pad.' }]} />);
  expect(screen.getByRole('status').textContent).toBe('1 lot is empty and shows its building pad only.');
});
