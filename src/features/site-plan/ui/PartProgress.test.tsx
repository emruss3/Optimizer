import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import React from 'react';
import { PartProgress } from './ProjectPages';

describe('the renderings box shows how far along the pictures are (owner, 12-04)', () => {
  it('fills by views taken, and moves while the count is not known yet', () => {
    const { rerender } = render(<PartProgress done={3} total={12} label="Taking views" />);
    expect(screen.getByTestId('documents-part-progress').textContent).toContain('3 of 12');
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('25');
    rerender(<PartProgress done={0} total={0} label="Rendering the still" />);
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBeNull();
    expect(screen.getByTestId('documents-part-progress').textContent).toContain('Rendering the still');
  });
});
