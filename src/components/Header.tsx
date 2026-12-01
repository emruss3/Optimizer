// © 2025 ER Technologies. All rights reserved.
// Proprietary and confidential. Not for distribution.

import React from 'react';
import { Map, Filter, Building2, Calculator, ArrowLeftRight, Share, Command } from 'lucide-react';
import { useUIStore } from '../store/ui';
import { useParcelSelection } from '../hooks/useParcelSelection';
import { useActiveProject } from '../store/project';
import Guard from './Guard';
import ShareInviteDialog from './ShareInviteDialog';
import AuthChip from './AuthChip';
import ParcelSearchBox from './ParcelSearchBox';
import { openParcel } from '../lib/parcelSearch';
import { supabase } from '../lib/supabase';

interface HeaderProps {
  onOpenUnifiedWorkspace?: () => void;
  onOpenProjectWorkflow?: () => void;
  onOpenSimpleProjectManager?: () => void;
  onOpenConnectedProjectWorkflow?: () => void;
  onOpenUnifiedProjectWorkflow?: () => void;
  onOpenRealUnderwritingWorkflow?: () => void;
  onOpenWorkflowAudit?: () => void;
  onOpenWorkflowConnectionTest?: () => void;
  onOpenParcelAnalysisDemo?: () => void;
}

export default function Header({ onOpenUnifiedWorkspace, onOpenProjectWorkflow, onOpenSimpleProjectManager, onOpenConnectedProjectWorkflow, onOpenUnifiedProjectWorkflow, onOpenRealUnderwritingWorkflow, onOpenWorkflowAudit, onOpenWorkflowConnectionTest, onOpenParcelAnalysisDemo }: HeaderProps) {
  const { setDrawer, setFilterModal, openDrawer } = useUIStore();
  const { activeProjectId, activeProjectName } = useParcelSelection();
  const { set: setActiveProject, clear: clearActiveProject } = useActiveProject();
  const [showShareDialog, setShowShareDialog] = React.useState(false);
  // The menu lists the projects the signed-in user can open (map-to-underwriting brief, scope 4). No active project and
  // no saved projects are different states, and each says so.
  const [showProjectMenu, setShowProjectMenu] = React.useState(false);
  const saved = useSavedProjects(showProjectMenu);
  const openProjects: Array<{ id: string; name: string }> = saved.kind === 'list' ? saved.projects : [];

  const handleProjectSelect = (project: { id: string; name: string }) => {
    if (activeProjectId === project.id) {
      // Deactivate current project
      clearActiveProject();
    } else {
      // Activate new project
      setActiveProject(project.id, project.name);
    }
    setShowProjectMenu(false);
  };

  // the parcel drawer sits below the header; it reads the header's real height from this variable
  const headerRef = React.useRef<HTMLElement | null>(null);
  React.useEffect(() => {
    const el = headerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const set = () => document.documentElement.style.setProperty('--app-header-h', `${Math.round(el.getBoundingClientRect().bottom)}px`);
    set();
    const ro = new ResizeObserver(set);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  return (
    <header ref={headerRef} className="bg-white border-b border-gray-200 px-4 md:px-6 py-2.5 flex-shrink-0">
      <div className="flex items-center justify-between gap-3">
        {/* Brand — one calm line; the tagline belongs on the landing page */}
        <div className="flex items-center space-x-2.5 min-w-0 flex-shrink-0">
          <div className="bg-blue-600 p-1.5 rounded-lg">
            <Map className="w-5 h-5 text-white" />
          </div>
          <h1 className="hidden sm:block text-lg font-semibold text-gray-900 whitespace-nowrap">Parcel Intelligence</h1>
        </div>

        {/* Search Bar */}
        <div className="flex-1 min-w-[240px] max-w-md mx-4 md:mx-6 hidden lg:block" data-testid="desktop-search">
          {/* the same search as the start page: results open under the field */}
          <ParcelSearchBox idPrefix="header" floating placeholder="Search by address or parcel ID" onPick={h => openParcel(h, false)} />
        </div>

        {/* Actions */}
        <div className="flex items-center space-x-1 md:space-x-2 xl:space-x-3 min-w-0 whitespace-nowrap kpi-bar" data-testid="header-actions">
          {/* KPI Bar with flex-wrap for responsive behavior */}
          <span className="hidden min-[1400px]:inline text-sm text-gray-500 whitespace-nowrap" data-testid="location-indicator">
            {activeProjectId ? `Active: ${activeProjectName}` : 'Nashville Metro'}
          </span>
          <div className="hidden min-[1400px]:block w-px h-6 bg-gray-200 mx-1"></div>
          
          {/* Project dropdown */}
          <div className="relative">
            <button 
              onClick={() => setShowProjectMenu(!showProjectMenu)}
              className={`flex items-center space-x-2 px-3 py-2 rounded-lg transition-colors font-medium ${
                activeProjectId 
                  ? 'bg-green-100 text-green-700 border border-green-200' 
                  : 'text-gray-600 hover:text-gray-900 hover:bg-gray-100'
              }`}
              data-testid="project-dropdown"
            >
              <Building2 className="w-4 h-4" />
              <span className="text-sm hidden md:inline" data-testid="active-project-name">
                {activeProjectId ? activeProjectName : 'Project'}
              </span>
              <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
              </svg>
            </button>
            
            {/* Project dropdown menu */}
            {showProjectMenu && (
              <div className="absolute right-0 mt-2 w-64 bg-white border border-gray-200 rounded-lg shadow-lg z-50" data-testid="project-menu">
                <div className="p-2 max-h-[70vh] overflow-y-auto">
                  <p className="px-3 pt-1 text-xs text-gray-600" data-testid="project-menu-active">
                    {activeProjectId ? <>Open: <span className="font-medium text-gray-900">{activeProjectName}</span></> : 'No project is open.'}
                  </p>
                  <div className="text-xs font-medium text-gray-500 px-3 py-2 uppercase tracking-wider">
                    Your projects
                  </div>
                  {saved.kind === 'loading' && <p className="px-3 pb-2 text-sm text-gray-500" data-testid="projects-loading">Loading your projects…</p>}
                  {saved.kind === 'signed-out' && (
                    <p className="px-3 pb-2 text-sm text-gray-600" data-testid="projects-signed-out">Sign in to see your saved projects.</p>
                  )}
                  {saved.kind === 'error' && (
                    <p className="px-3 pb-2 text-sm text-red-700" role="alert" data-testid="projects-error">
                      Your projects did not load: {saved.message}{' '}
                      <button type="button" onClick={saved.retry} className="underline">Retry</button>
                    </p>
                  )}
                  {saved.kind === 'list' && saved.projects.length === 0 && (
                    <p className="px-3 pb-2 text-sm text-gray-600" data-testid="no-projects">
                      You have no saved projects yet.
                    </p>
                  )}
                  {openProjects.map((project) => (
                    <button
                      key={project.id}
                      onClick={() => handleProjectSelect(project)}
                      className={`w-full text-left px-3 py-2 text-sm rounded-md transition-colors ${
                        activeProjectId === project.id
                          ? 'bg-green-100 text-green-700 font-medium'
                          : 'text-gray-700 hover:bg-gray-100'
                      }`}
                      data-testid={`project-${project.id}`}
                    >
                      {project.name}
                    </button>
                  ))}
                  <hr className="my-2" />
                  <button
                    onClick={() => { setShowProjectMenu(false); onOpenUnifiedProjectWorkflow?.(); }}
                    className="w-full text-left px-3 py-2 text-sm rounded-md text-blue-700 hover:bg-blue-50"
                    data-testid="project-menu-new"
                  >
                    New project…
                  </button>
                  {activeProjectId && (
                    <>
                      <button
                        onClick={() => {
                          clearActiveProject();
                          setShowProjectMenu(false);
                        }}
                        className="w-full text-left px-3 py-2 text-sm rounded-md text-gray-500 hover:bg-gray-100"
                        data-testid="no-active-project"
                      >
                        Close project
                      </button>
                    </>
                  )}
                </div>
              </div>
            )}
          </div>
          
        {/* Unified Project Workflow button */}
        <button
          onClick={onOpenUnifiedProjectWorkflow}
          className="flex items-center space-x-2 px-3 py-2 rounded-lg transition-colors font-medium bg-blue-600 text-white hover:bg-blue-700"
          data-testid="unified-project-workflow-button"
          title="Start a new project"
          aria-label="New project"
        >
          <Building2 className="w-4 h-4" />
          <span className="text-sm hidden xl:inline">New Project</span>
        </button>

        {/* Real Underwriting Workflow button */}
        <button
          onClick={onOpenRealUnderwritingWorkflow}
          className="flex items-center space-x-2 px-3 py-2 rounded-lg transition-colors font-medium text-gray-600 hover:text-gray-900 hover:bg-gray-100"
          data-testid="real-underwriting-workflow-button"
          title="Underwrite a deal"
          aria-label="Underwriting"
        >
          <Calculator className="w-4 h-4" />
          <span className="text-sm hidden min-[1400px]:inline">Underwriting</span>
        </button>

          {/* Debug: workflow connection test — dev builds only, never chrome
              a customer sees */}
          {import.meta.env.DEV && (
            <button
              onClick={onOpenWorkflowConnectionTest}
              className="flex items-center space-x-2 px-3 py-2 rounded-lg transition-colors font-medium text-gray-400 hover:text-gray-700 hover:bg-gray-100"
              data-testid="workflow-connection-test-button"
              title="Test workflow connections (dev)"
              aria-label="Test workflow connections"
            >
              <Command className="w-4 h-4" />
              <span className="text-sm hidden xl:inline">Test</span>
            </button>
          )}

          {/* Underwriting button */}
          <button 
            onClick={() => setDrawer(openDrawer === 'UNDERWRITING' ? null : 'UNDERWRITING')}
            className={`flex items-center space-x-2 px-3 py-2 rounded-lg transition-colors font-medium ${
              openDrawer === 'UNDERWRITING' 
                ? 'bg-blue-100 text-blue-700' 
                : 'text-gray-600 hover:text-gray-900 hover:bg-gray-100'
            }`}
            data-testid="analysis-button"
            title="Financial analysis and underwriting"
            aria-label="Open financial analysis"
          >
            <Calculator className="w-4 h-4" />
            <span className="text-sm hidden min-[1400px]:inline">Analysis</span>
          </button>
          
          {/* Scenario Compare button - Show when project has multiple parcels */}
          {activeProjectId && (
            <button 
              onClick={() => setDrawer(openDrawer === 'SCENARIO_COMPARE' ? null : 'SCENARIO_COMPARE')}
              className={`flex items-center space-x-2 px-3 py-2 rounded-lg transition-colors font-medium ${
                openDrawer === 'SCENARIO_COMPARE' 
                  ? 'bg-purple-100 text-purple-700' 
                  : 'text-gray-600 hover:text-gray-900 hover:bg-gray-100'
              }`}
              data-testid="scenario-compare-button"
              title="Compare the scenarios saved to this project"
              aria-label="Compare saved scenarios"
            >
              <ArrowLeftRight className="w-4 h-4" />
              <span className="text-sm hidden min-[1400px]:inline">Compare</span>
            </button>
          )}
          
          
          {/* Share button */}
          {activeProjectId && (
            <Guard roles={['manager']}>
              <button 
                onClick={() => setShowShareDialog(true)}
                className="flex items-center space-x-2 px-3 py-2 rounded-lg transition-colors font-medium text-gray-600 hover:text-gray-900 hover:bg-gray-100"
                data-testid="share-button"
                aria-label="Share project"
              >
                <Share className="w-4 h-4" />
                <span className="text-sm hidden min-[1400px]:inline">Share</span>
              </button>
            </Guard>
          )}
          
          <button
            onClick={() => setFilterModal(true)}
            className="flex items-center space-x-2 px-3 py-2 text-gray-600 hover:text-gray-900 hover:bg-gray-100 rounded-lg transition-colors"
            data-testid="filters-button"
            aria-label="Filters"
            title="Filter the map by zoning district"
          >
            <Filter className="w-4 h-4" />
            <span className="text-sm font-medium hidden min-[1400px]:inline">Filters</span>
          </button>
          
          {/* Settings is gone until there are working settings (it had no handler) */}
          <AuthChip />
          
        </div>
      </div>
      
      {/* Share/Invite Dialog */}
      {activeProjectId && (
        <ShareInviteDialog
          isOpen={showShareDialog}
          onClose={() => setShowShareDialog(false)}
          projectId={activeProjectId}
          projectName={activeProjectName || 'Untitled Project'}
        />
      )}
    </header>
  );
}

type SavedProjects =
  | { kind: 'idle' | 'loading' | 'signed-out' }
  | { kind: 'error'; message: string; retry: () => void }
  | { kind: 'list'; projects: Array<{ id: string; name: string }> };

/** The signed-in user's projects, newest first, loaded each time the menu opens */
function useSavedProjects(open: boolean): SavedProjects {
  const [state, setState] = React.useState<SavedProjects>({ kind: 'idle' });
  const [tick, setTick] = React.useState(0);
  React.useEffect(() => {
    if (!open) return;
    let live = true;
    void (async () => {
      if (!supabase) { setState({ kind: 'signed-out' }); return; }
      setState(s => (s.kind === 'list' ? s : { kind: 'loading' }));
      const { data: sess } = await supabase.auth.getSession();
      if (!live) return;
      if (!sess.session) { setState({ kind: 'signed-out' }); return; }
      const { data, error } = await supabase.from('projects').select('id, name').order('updated_at', { ascending: false }).limit(20);
      if (!live) return;
      if (error) { setState({ kind: 'error', message: error.message, retry: () => setTick(t => t + 1) }); return; }
      setState({ kind: 'list', projects: ((data ?? []) as Array<{ id: string; name: string | null }>).map(p => ({ id: p.id, name: p.name ?? 'Untitled project' })) });
    })();
    return () => { live = false; };
  }, [open, tick]);
  return state;
}
