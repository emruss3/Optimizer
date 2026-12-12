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

it('uses the base-plan empty count for both looks and names previewed lots once (NEW-1)', () => {
  const issues = [
    { id: 'a', kind: 'unassigned' as const, reason: 'No catalog design is assigned to this pad.' },
    { id: 'b', kind: 'unassigned' as const, reason: 'No catalog design is assigned to this pad.' },
  ];
  const { rerender } = render(
    <HomeModelNotice issues={issues} lotNotice={{ emptyLots: 5, totalLots: 43 }} />,
  );
  expect(screen.getByRole('status').textContent).toBe('5 lots are empty and show their building pad only.');
  rerender(
    <HomeModelNotice issues={[{ id: 'a', kind: 'unassigned', reason: 'pad' }]} lotNotice={{ emptyLots: 5, totalLots: 43, previewedLots: 38 }} />,
  );
  expect(screen.getByRole('status').textContent).toBe('5 of 43 lots are empty. 38 show catalog homes for preview only.');
  rerender(
    <HomeModelNotice issues={issues} lotNotice={{ emptyLots: 43, totalLots: 43, screeningPending: true }} />,
  );
  expect(screen.getByRole('status').textContent).toBe('Choosing homes for 43 lots…');
});
