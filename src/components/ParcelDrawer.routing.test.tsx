import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

// the planner itself is not under test: record what the drawer asks it to open
const opened: Array<{ tab: unknown; fid: unknown }> = [];
vi.mock('./SitePlanDesigner', () => ({ default: (p: { initialTab?: unknown; parcel: { ogc_fid: unknown } }) => { opened.push({ tab: p.initialTab, fid: p.parcel.ogc_fid }); return <div data-testid="planner-open" data-tab={String(p.initialTab)} />; } }));
import ParcelDrawer from './ParcelDrawer';

const parcel = (fid: string) => ({ ogc_fid: fid, address: `${fid} Main St`, zoning: 'MUG', deeded_acres: 10.9, geometry: { type: 'Polygon', coordinates: [] } }) as never;

describe('the parcel drawer is design-first (owner, 12-01)', () => {
  it('opens the planner on Site Planner, whatever tab the address carried', () => {
    window.history.replaceState(null, '', '/?projectTab=financials');
    render(<ParcelDrawer parcel={parcel('101')} isOpen onClose={() => undefined} />);
    fireEvent.click(screen.getByTestId('parcel-open-planner'));
    expect(screen.getByTestId('planner-open').getAttribute('data-tab')).toBe('planner');
    expect(opened.at(-1)).toEqual({ tab: 'planner', fid: '101' });
  });

  it('shows no underwriting tab, no quick screen and no dollar or return figure before a design', () => {
    const { container } = render(<ParcelDrawer parcel={parcel('103')} isOpen onClose={() => undefined} />);
    expect(screen.queryByText('Underwriting')).toBeNull();
    expect(screen.queryByTestId('parcel-open-underwrite')).toBeNull();
    expect(screen.queryByTestId('uw-area')).toBeNull();
    expect(container.textContent ?? '').not.toMatch(/\$\s?\d|IRR|yield on cost|development cost/i);
    expect(screen.getByTestId('parcel-design-first').textContent).toContain('Site Planner');
  });
});
