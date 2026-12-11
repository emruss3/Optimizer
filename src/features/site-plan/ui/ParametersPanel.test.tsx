import React from 'react';
import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import ParametersPanel from './ParametersPanel';
import { SIGN_IN_REQUIRED_MSG, type SavedSitePlan } from '../../../lib/sitePlanStorage';

type Props = React.ComponentProps<typeof ParametersPanel>;

const base: Props = {
  parcel: { ogc_fid: 550510, address: '2400 W HEIMAN ST', deeded_acres: 13.18, zoning: 'R6' } as unknown as Props['parcel'],
  config: {} as Props['config'],
  onConfigChange: () => undefined,
  status: 'ready',
  isGenerating: false,
  onGenerate: () => undefined,
  onGenerateAlternatives: () => undefined,
  alternatives: [],
  selectedSolveIndex: null,
  onSelectSolve: () => undefined,
  savedPlans: [],
  savedPlansLoading: false,
  savedPlansError: null,
  onLoadPlan: () => undefined,
  onDeletePlan: () => undefined,
  onToggleFavorite: () => undefined,
  // a plan from the engine: the local sliders are not shown
  staticPlan: true,
  currentElements: [],
  currentMetrics: null,
  currentViolations: [],
  currentInvestment: null,
};

const openSavedPlans = () => fireEvent.click(screen.getByRole('button', { name: /Saved Plans/ }));

describe('ParametersPanel saved plans for a visitor who is not signed in (audit 12-10: a red 401 beside "No saved plans yet")', () => {
  it('offers sign-in in grey, with no red error, no "No saved plans yet" and no count of 0', () => {
    render(<ParametersPanel {...base} savedPlansNeedSignIn savedPlansError={SIGN_IN_REQUIRED_MSG} signIn={<button>Sign in</button>} />);
    expect(screen.getByRole('button', { name: /Saved Plans/ }).textContent).toBe('Saved Plans');
    openSavedPlans();
    const line = screen.getByTestId('saved-plans-sign-in');
    expect(line.textContent).toMatch(/Sign in to see saved plans/);
    expect(line.className).toContain('text-gray-500');
    expect(line.className).not.toMatch(/red/);
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeTruthy();
    expect(screen.queryByText('No saved plans yet')).toBeNull();
    expect(screen.queryByText(SIGN_IN_REQUIRED_MSG)).toBeNull();
    expect(document.querySelector('.text-red-600')).toBeNull();
  });
});

describe('ParametersPanel saved plans for a signed-in member', () => {
  it('says there are none yet when the list is empty', () => {
    render(<ParametersPanel {...base} />);
    expect(screen.getByRole('button', { name: /Saved Plans/ }).textContent).toBe('Saved Plans (0)');
    openSavedPlans();
    expect(screen.getByText('No saved plans yet')).toBeTruthy();
    expect(screen.queryByTestId('saved-plans-sign-in')).toBeNull();
  });

  it('lists the saved plans, and still shows a real failure in red', () => {
    const plan = { id: 'p1', parcel_id: '550510', name: '43 lots', is_favorite: false, created_at: '2026-12-10T12:00:00Z', metrics: null } as unknown as SavedSitePlan;
    render(<ParametersPanel {...base} savedPlans={[plan]} savedPlansError="canceling statement due to statement timeout" />);
    expect(screen.getByRole('button', { name: /Saved Plans/ }).textContent).toBe('Saved Plans (1)');
    openSavedPlans();
    expect(screen.getByText('43 lots')).toBeTruthy();
    expect(screen.getByText('canceling statement due to statement timeout').className).toContain('text-red-600');
  });
});
