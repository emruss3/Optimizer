import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { planChecks } from '../api/planChecks';
import { PlanStatus } from './PlanStatus';

const passing = planChecks({ engine: { tests: [{ id: 'block.length', pass: true }], fails: [] } });
const props = {
  checks: passing,
  blocked: false,
  feasibility: { revision: 'one', fingerprint: 'one', state: 'screened' as const, reasons: [] },
  warnings: [],
  findings: [],
  onChecks: vi.fn(),
  onFlags: vi.fn(),
};

it('blocks an unresolved finding even when all graded tests pass, and retains the review action', () => {
  const onPedestrian = vi.fn();
  render(<PlanStatus {...props} onPedestrian={onPedestrian} findings={[
    { key: 'pedestrian', label: 'Pedestrian grade & frontage', status: 'unresolved', finding: 'Frontage sidewalk gap remains' },
  ]} />);
  expect(passing.failed).toHaveLength(0);
  fireEvent.click(screen.getByRole('button', { name: 'Blocked' }));
  expect(screen.getByTestId('plan-feasibility').textContent).toContain('Frontage sidewalk gap remains');
  fireEvent.click(screen.getByText('Review pedestrian grade'));
  expect(onPedestrian).toHaveBeenCalledOnce();
  expect(screen.queryByTestId('plan-feasibility')).toBeNull();
});

it('keeps pricing, access and the failed check numbers behind a single blocked verdict', () => {
  const onChecks = vi.fn();
  const failedBlock = { id: 'block.length', pass: false, value: 2020, limit: 1600 };
  const checks = planChecks({ engine: {
    tests: [failedBlock], fails: ['block.length'],
  } });
  render(<PlanStatus {...props} checks={checks} onChecks={onChecks} feasibility={{
    ...props.feasibility, state: 'failed', reasons: ['No route to mapped frontage was found.'],
  }} />);
  fireEvent.click(screen.getByRole('button', { name: 'Blocked' }));
  const text = screen.getByTestId('plan-feasibility').textContent;
  expect(text).toContain('Block length: 2,020 ft (limit 1,600 ft)');
  expect(text).toContain('Conditional pricing');
  expect(text).toContain('No route to mapped frontage was found.');
  fireEvent.click(screen.getByText('Open checks'));
  expect(onChecks).toHaveBeenCalledOnce();
});

it('reserves ready for a screened plan, keeping cautions available for review', () => {
  const { rerender } = render(<PlanStatus {...props} />);
  expect(screen.getByRole('button', { name: 'Ready' })).toBeTruthy();
  rerender(<PlanStatus {...props} warnings={['The zoning basis is provisional.']} />);
  fireEvent.click(screen.getByRole('button', { name: 'Review' }));
  expect(screen.getByText('The zoning basis is provisional.')).toBeTruthy();
  fireEvent.click(screen.getByText('Show inspector flags'));
  expect(props.onFlags).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole('button', { name: 'Review' }));
  fireEvent.pointerDown(document.body);
  expect(screen.queryByTestId('plan-feasibility')).toBeNull();
  rerender(<PlanStatus {...props} checks={planChecks({})} />);
  expect(screen.getByRole('button', { name: 'Review' })).toBeTruthy();
});

it('keeps the subdivision check count accessible on the collapsed status and in its menu', () => {
  const checks = planChecks({ engine: {
    tests: Array.from({ length: 18 }, (_, i) => ({ id: 'check.' + i, pass: true })), fails: [],
  } });
  render(<PlanStatus {...props} subdivision checks={checks} />);
  const chip = screen.getByTestId('plan-status');
  const count = screen.getByTestId('kpi-subdivision-verdict');
  expect(chip.getAttribute('aria-describedby')).toBe(count.id);
  expect(count.textContent).toBe('All 18 checks pass');
  expect(chip.title).toBe(count.textContent);
  fireEvent.click(chip);
  expect(screen.getByTestId('plan-feasibility').textContent).toContain(count.textContent);
});
