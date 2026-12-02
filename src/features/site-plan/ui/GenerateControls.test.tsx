import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import GenerateControls from './GenerateControls';

describe('GenerateControls', () => {
  it('shows a specific invalid reason instead of generic parcel copy', () => {
    render(
      <GenerateControls
        status="invalid"
        isGenerating={false}
        onGenerate={vi.fn()}
        onGenerateAlternatives={vi.fn()}
        onGenerateLots={vi.fn()}
        invalidReason="Specific Plan ordinance BL2012-306 is not loaded — verified placement and by-right generation stay disabled until it is."
      />,
    );
    expect(screen.getByTestId('generate-status').textContent).toMatch(/Specific Plan ordinance BL2012-306/);
    expect(screen.queryByText('Invalid parcel data')).toBeNull();
    expect(screen.getByTestId('lot-fit-blocked').textContent).toMatch(/Lot fit stays disabled/);
    expect(screen.getByRole('button', { name: 'Generate Lot Fit (SF)' })).toBeDisabled();
  });

  it('keeps Lot Fit clickable while the envelope is still loading', () => {
    const onGenerateLots = vi.fn();
    render(
      <GenerateControls
        status="loading"
        isGenerating={false}
        onGenerate={vi.fn()}
        onGenerateAlternatives={vi.fn()}
        onGenerateLots={onGenerateLots}
      />,
    );
    const lotFit = screen.getByRole('button', { name: 'Generate Lot Fit (SF)' });
    expect(lotFit).not.toBeDisabled();
    expect(screen.queryByTestId('lot-fit-blocked')).toBeNull();
    fireEvent.click(lotFit);
    expect(onGenerateLots).toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Generate' })).toBeDisabled();
  });

  it('falls back to generic invalid copy when no reason is provided', () => {
    render(
      <GenerateControls
        status="invalid"
        isGenerating={false}
        onGenerate={vi.fn()}
        onGenerateAlternatives={vi.fn()}
      />,
    );
    expect(screen.getByTestId('generate-status').textContent).toBe('Invalid parcel data');
  });

  it('keeps generate enabled when ready', () => {
    const onGenerate = vi.fn();
    render(
      <GenerateControls
        status="ready"
        isGenerating={false}
        onGenerate={onGenerate}
        onGenerateAlternatives={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Generate' }));
    expect(onGenerate).toHaveBeenCalled();
  });
});
