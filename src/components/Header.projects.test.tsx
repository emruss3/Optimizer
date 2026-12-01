import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const db = vi.hoisted(() => ({ session: null as unknown, rows: [] as Array<{ id: string; name: string | null }>, error: null as unknown }));
vi.mock('../lib/supabase', () => ({
  supabase: {
    auth: { getSession: async () => ({ data: { session: db.session } }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
    from: () => ({ select: () => ({ order: () => ({ limit: async () => ({ data: db.rows, error: db.error }) }) }) }),
  },
}));
vi.mock('./AuthChip', () => ({ default: () => null }));
vi.mock('./ParcelSearchBox', () => ({ default: () => null }));
import Header from './Header';

describe('the header Projects menu (map-to-underwriting brief, scope 4)', () => {
  beforeEach(() => { db.session = null; db.rows = []; db.error = null; });

  it('has no Settings control', () => {
    render(<Header />);
    expect(screen.queryByTestId('header-settings')).toBeNull();
    expect(screen.queryByLabelText('Settings')).toBeNull();
  });

  it('lists the signed-in user\'s saved projects, apart from which one is open', async () => {
    db.session = { user: { id: 'u1' } };
    db.rows = [{ id: 'p1', name: 'Vantage' }, { id: 'p2', name: null }];
    render(<Header />);
    fireEvent.click(screen.getByTestId('project-dropdown'));
    expect(screen.getByTestId('project-menu-active').textContent).toBe('No project is open.');
    await waitFor(() => expect(screen.getByTestId('project-p1').textContent).toBe('Vantage'));
    expect(screen.getByTestId('project-p2').textContent).toBe('Untitled project');
    expect(screen.queryByTestId('no-projects')).toBeNull();
  });

  it('says when the user has no saved projects, and when they are signed out', async () => {
    db.session = { user: { id: 'u1' } };
    const { unmount } = render(<Header />);
    fireEvent.click(screen.getByTestId('project-dropdown'));
    await waitFor(() => expect(screen.getByTestId('no-projects').textContent).toBe('You have no saved projects yet.'));
    unmount();
    db.session = null;
    render(<Header />);
    fireEvent.click(screen.getByTestId('project-dropdown'));
    await waitFor(() => expect(screen.getByTestId('projects-signed-out')).toBeTruthy());
  });

  it('offers blank project creation from the menu', () => {
    const onNew = vi.fn();
    render(<Header onOpenUnifiedProjectWorkflow={onNew} />);
    fireEvent.click(screen.getByTestId('project-dropdown'));
    fireEvent.click(screen.getByTestId('project-menu-new'));
    expect(onNew).toHaveBeenCalledOnce();
  });
});
