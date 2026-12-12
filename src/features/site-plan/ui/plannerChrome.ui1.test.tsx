import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import PlannerStatusRail, { type PlannerStatusItem } from './PlannerStatusRail';

/**
 * UI-1 layout contract: above the canvas the planner keeps a toolbar row and
 * one expandable status line for notices — not a stack of amber strips.
 * Title block / legend stay off until the Title & legend toggle is pressed.
 */
function PlannerChromeFixture({ notices }: { notices: PlannerStatusItem[] }) {
  const [showSheetChrome, setShowSheetChrome] = useState(false);
  return (
    <div data-testid="site-workspace" className="flex h-[800px] flex-col">
      <div data-testid="project-header" className="flex-shrink-0">Header</div>
      <div data-testid="project-tabs" className="flex-shrink-0">Tabs</div>
      <div data-testid="project-context" className="flex-shrink-0">Context</div>
      <PlannerStatusRail items={notices} />
      <div data-testid="planner-toolbar" className="flex-shrink-0">
        <button
          type="button"
          data-testid="sheet-chrome-toggle"
          aria-pressed={showSheetChrome}
          onClick={() => setShowSheetChrome(v => !v)}
        >
          Title &amp; legend
        </button>
      </div>
      <div
        data-testid="plan-canvas"
        data-sheet-chrome={showSheetChrome ? 'on' : 'off'}
        className="min-h-0 flex-1"
      >
        Canvas
      </div>
    </div>
  );
}

describe('planner chrome (UI-1)', () => {
  it('keeps notices in one status line and title/legend off by default', () => {
    render(
      <PlannerChromeFixture
        notices={[
          { id: 'a', summary: 'No street access on record', body: <p>Access detail</p> },
          { id: 'b', summary: 'Height needs review', tone: 'amber', body: <p>Feasibility</p> },
          { id: 'c', summary: 'First layout comparing', tone: 'amber', body: <p>Layout</p> },
        ]}
      />,
    );
    const workspace = screen.getByTestId('site-workspace');
    const chromeAboveCanvas = [
      screen.getByTestId('project-header'),
      screen.getByTestId('project-tabs'),
      screen.getByTestId('project-context'),
      screen.getByTestId('planner-status-rail'),
      screen.getByTestId('planner-toolbar'),
    ];
    for (const row of chromeAboveCanvas) {
      expect(workspace.contains(row)).toBe(true);
    }
    // Notices collapse to one rail — not three separate strips above the toolbar.
    expect(screen.getByTestId('planner-status-rail')).toHaveAttribute('data-count', '3');
    expect(screen.queryByTestId('option-replay-status')).not.toBeInTheDocument();
    expect(screen.getByTestId('plan-canvas')).toHaveAttribute('data-sheet-chrome', 'off');
    expect(screen.getByTestId('sheet-chrome-toggle')).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(screen.getByTestId('sheet-chrome-toggle'));
    expect(screen.getByTestId('plan-canvas')).toHaveAttribute('data-sheet-chrome', 'on');
  });
});
