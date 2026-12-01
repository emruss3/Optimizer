import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

// the planner itself is not under test: record what the drawer asks it to open
const opened: Array<{ tab: unknown; fid: unknown }> = [];
vi.mock('./SitePlanDesigner', () => ({ default: (p: { initialTab?: unknown; parcel: { ogc_fid: unknown } }) => { opened.push({ tab: p.initialTab, fid: p.parcel.ogc_fid }); return <div data-testid="planner-open" data-tab={String(p.initialTab)} />; } }));
import ParcelDrawer from './ParcelDrawer';

const parcel = (fid: string) => ({ ogc_fid: fid, address: `${fid} Main St`, zoning: 'MUG', deeded_acres: 10.9, geometry: { type: 'Polygon', coordinates: [] } }) as never;

describe('explicit destinations (map-to-underwriting brief, scope 2)', () => {
  it('opens the planner on Site Planner and Financials on Underwrite, whatever tab the address carried', () => {
    window.history.replaceState(null, '', '/?projectTab=financials');
    const { unmount } = render(<ParcelDrawer parcel={parcel('101')} isOpen onClose={() => undefined} />);
    fireEvent.click(screen.getByTestId('parcel-open-planner'));
    expect(screen.getByTestId('planner-open').getAttribute('data-tab')).toBe('planner');
    unmount();
    render(<ParcelDrawer parcel={parcel('102')} isOpen onClose={() => undefined} />);
    fireEvent.click(screen.getByTestId('parcel-open-underwrite'));
    expect(screen.getByTestId('planner-open').getAttribute('data-tab')).toBe('financials');
    expect(opened.at(-1)).toEqual({ tab: 'financials', fid: '102' });
  });
});
