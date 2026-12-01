import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import ParametersPanel from './ParametersPanel';
import type { PlannerConfig } from '../../../engine/types';
import type { SelectedParcel } from '../../../types/parcel';

const parcel = { ogc_fid: 469303, address: '535 Main St', acres: 1.2 } as SelectedParcel;
const config = {
  designParameters: {
    buildingTypology: 'bar',
    targetFAR: 1.5,
    targetCoveragePct: 50,
    parking: { targetRatio: 1.5 },
  },
} as PlannerConfig;

const baseProps = {
  parcel,
  config,
  onConfigChange: () => {},
  status: 'ready' as const,
  isGenerating: false,
  onGenerate: () => {},
  onGenerateAlternatives: () => {},
  alternatives: [],
  selectedSolveIndex: null,
  onSelectSolve: () => {},
  savedPlans: [],
  savedPlansLoading: false,
  savedPlansError: null,
  onSavePlan: () => {},
  onLoadPlan: () => {},
  onDeletePlan: () => {},
  onToggleFavorite: () => {},
  currentElements: [],
  currentMetrics: null,
  currentViolations: [],
  currentInvestment: null,
};

describe('ParametersPanel — static plan + garage readout', () => {
  it('drops legacy typology and local-engine sliders on server multifamily plans', () => {
    render(
      <ParametersPanel
        {...baseProps}
        staticPlan
      />,
    );
    expect(screen.queryByTestId('legacy-typology')).toBeNull();
    expect(screen.queryByLabelText(/Target FAR/i)).toBeNull();
    expect(screen.queryByText('Target FAR')).toBeNull();
    expect(screen.queryByText('Coverage')).toBeNull();
    expect(screen.queryByText('Parking ratio')).toBeNull();
    expect(screen.queryByText('Buildings')).toBeNull();
    expect(screen.getByText(/generated from the compiled context/i)).toBeTruthy();
  });

  it('shows garage drawn/recommended text without override buttons', () => {
    render(
      <ParametersPanel
        {...baseProps}
        staticPlan
        garageProduct={{
          drawn: 'podium',
          recommended: 'wrap',
          blockedReason: 'Server path does not yet accept a garage-product override; drawn product follows the generator.',
        }}
      />,
    );
    expect(screen.queryByTestId('garage-product-podium')).toBeNull();
    expect(screen.queryByTestId('garage-product-wrap')).toBeNull();
    expect(screen.queryByTestId('garage-product-recommended')).toBeNull();
    expect(screen.getByTestId('garage-product-drawn').textContent).toMatch(/Drawn: podium/);
    expect(screen.getByTestId('garage-product-drawn').textContent).toMatch(/recommends wrap/);
    expect(screen.getByTestId('garage-product-blocked').textContent).toMatch(/does not yet accept/i);
  });

  it('keeps local-engine FAR / Buildings when not a static plan', () => {
    render(<ParametersPanel {...baseProps} staticPlan={false} />);
    expect(screen.getByText('Target FAR')).toBeTruthy();
    expect(screen.getByText('Buildings')).toBeTruthy();
    expect(screen.queryByTestId('legacy-typology')).toBeNull();
  });
});
