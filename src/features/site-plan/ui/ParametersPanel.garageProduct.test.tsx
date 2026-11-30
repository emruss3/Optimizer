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
  rpcMetrics: null,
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

describe('ParametersPanel — legacy typology + garage product (P0)', () => {
  it('marks legacy typology unsupported on multifamily server plans', () => {
    render(
      <ParametersPanel
        {...baseProps}
        staticPlan
        resolvedTypology="multifamily"
      />,
    );
    const select = screen.getByTestId('legacy-typology').querySelector('select');
    expect(select).toBeTruthy();
    expect(select).toBeDisabled();
    expect(screen.getByTestId('legacy-typology-note').textContent).toMatch(/Not supported on the server plan/i);
  });

  it('shows Podium / Texas Wrap / Recommended with a blocked reason when override is unavailable', () => {
    render(
      <ParametersPanel
        {...baseProps}
        staticPlan
        resolvedTypology="multifamily"
        garageProduct={{
          drawn: 'podium',
          recommended: 'wrap',
          overrideAllowed: false,
          blockedReason: 'Server path does not yet accept a garage-product override; drawn product follows the generator.',
        }}
      />,
    );
    expect(screen.getByTestId('garage-product-podium')).toBeDisabled();
    expect(screen.getByTestId('garage-product-wrap')).toBeDisabled();
    expect(screen.getByTestId('garage-product-recommended')).toBeDisabled();
    expect(screen.getByTestId('garage-product-drawn').textContent).toMatch(/Drawn: podium/);
    expect(screen.getByTestId('garage-product-drawn').textContent).toMatch(/recommends wrap/);
    expect(screen.getByTestId('garage-product-blocked').textContent).toMatch(/does not yet accept/i);
  });
});
