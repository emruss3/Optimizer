import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import PlannerStatusRail, { sortPlannerStatusItems } from './PlannerStatusRail';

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

  it('sorts red/alert first, tints the rail red, and opens so Retry stays visible', () => {
    render(
      <PlannerStatusRail
        items={[
          { id: 'feasibility', summary: 'Height needs review', tone: 'amber', body: <p>Feasibility</p> },
          { id: 'server-plan-error', summary: 'Server plan failed', tone: 'red', body: <p data-testid="body-error">The massing service did not respond<button type="button">Retry</button></p> },
        ]}
      />,
    );
    const rail = screen.getByTestId('planner-status-rail');
    expect(rail).toHaveAttribute('data-tone', 'red');
    expect(rail).toHaveAttribute('data-alert', 'true');
    expect(rail).toHaveAttribute('open');
    expect(screen.getByTestId('planner-status-summary')).toHaveTextContent('Server plan failed');
    expect(screen.getByTestId('body-error')).toBeInTheDocument();
    expect(sortPlannerStatusItems([
      { id: 'a', summary: 'amber', tone: 'amber', body: null },
      { id: 'r', summary: 'red', tone: 'red', body: null },
      { id: 'e', summary: 'ok', tone: 'emerald', body: null },
    ]).map(i => i.id)).toEqual(['r', 'a', 'e']);
  });

  it('treats home-assignment-error (role=alert) as red so it leads over amber notices', () => {
    render(
      <PlannerStatusRail
        items={[
          { id: 'feasibility', summary: 'Height needs review', tone: 'amber', body: <p>Feasibility</p> },
          {
            id: 'home-assignment-error',
            summary: 'No house lot is on this sheet yet',
            tone: 'red',
            body: <div role="alert" data-testid="home-assignment-error">No house lot is on this sheet yet<button type="button">Dismiss</button></div>,
          },
        ]}
      />,
    );
    const rail = screen.getByTestId('planner-status-rail');
    expect(rail).toHaveAttribute('data-tone', 'red');
    expect(rail).toHaveAttribute('open');
    expect(screen.getByTestId('planner-status-summary')).toHaveTextContent('No house lot is on this sheet yet');
    expect(screen.getByTestId('home-assignment-error')).toBeInTheDocument();
  });

  it('renders nothing when there are no notices', () => {
    const { container } = render(<PlannerStatusRail items={[]} />);
    expect(container).toBeEmptyDOMElement();
  });
});
