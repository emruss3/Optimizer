import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import PlannerStatusRail from './PlannerStatusRail';

describe('PlannerStatusRail (UI-1)', () => {
  it('collapses many notices into one status line and keeps every body when opened', () => {
    render(
      <PlannerStatusRail
        items={[
          { id: 'access', summary: 'No street access on record', body: <p data-testid="body-access">Full access note</p> },
          { id: 'feasibility', summary: 'Height needs review', tone: 'amber', body: <p data-testid="body-feas">Feasibility detail</p> },
          { id: 'layout', summary: 'First layout comparing', tone: 'amber', body: <p data-testid="body-layout">Layout note</p> },
        ]}
      />,
    );
    const rail = screen.getByTestId('planner-status-rail');
    expect(rail).toHaveAttribute('data-count', '3');
    expect(screen.getByTestId('planner-status-summary')).toHaveTextContent('No street access on record');
    expect(screen.getByTestId('planner-status-more')).toHaveTextContent('+2 more notices');
    expect(rail).not.toHaveAttribute('open');
    fireEvent.click(screen.getByTestId('planner-status-summary'));
    expect(rail).toHaveAttribute('open');
    expect(screen.getByTestId('body-access')).toBeInTheDocument();
    expect(screen.getByTestId('body-feas')).toBeInTheDocument();
    expect(screen.getByTestId('body-layout')).toBeInTheDocument();
  });

  it('renders nothing when there are no notices', () => {
    const { container } = render(<PlannerStatusRail items={[]} />);
    expect(container).toBeEmptyDOMElement();
  });
});
