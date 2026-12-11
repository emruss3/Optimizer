// © 2025 ER Technologies. All rights reserved.
// Proprietary and confidential. Not for distribution.

import React from 'react';
import { useState } from 'react';
import type { Parcel } from './lib/supabase';
import { fetchPlannerParcelRecord } from './lib/publicPlannerDb';
import Header from './components/Header';
import LandingPage from './components/LandingPage';
import StartPage from './components/StartPage';
import ActiveFilters from './components/ActiveFilters';
import SelectionTray from './components/SelectionTray';
import { useAssembly } from './store/assembly';
import { latestOnly } from './lib/latestOnly';
import { hasVisited, markVisited, recordRecent } from './lib/recentWork';
import { openParcel } from './lib/parcelSearch';
import { SAMPLE_PARCEL } from './lib/sampleParcel';
import { ErrorBoundary } from './components/ErrorBoundary';
import { UserOnboarding } from './components/UserOnboarding';
import { LoadingCard, AnalysisLoading, Toast } from './components/LoadingStates';
import { SmartNavigation } from './components/SmartNavigation';
import { MapInteractionEnhancer } from './components/MapInteractionEnhancer';
import { useProject } from './hooks/useProject';
import { useActiveProject } from './store/project';
import LeftNavigation from './components/LeftNavigation';
import RightDrawer from './components/RightDrawer';
import FilterModal from './components/FilterModal'; 
import { useUIStore, useKeyboardShortcuts } from './store/ui';
import CommandPalette from './components/CommandPalette';
import AppGrid from './layout/AppGrid';
import DrawerOverlay from './components/DrawerOverlay';
import RealtimeComments from './components/RealtimeComments';
import MapPanel from './components/MapPanel';
import { openOnNextLoad, takeOpenRequestOnLoad } from './lib/planRecovery';
import { isChunkLoadError, loadChunk } from './lib/staleBuild';

// Shell-first performance (order-5 item 1): the landing page and header
// paint from the light shell; mapbox+deck (~650 KB gz) and every workflow
// island load on demand. The map chunk preloads on idle so entering the
// app stays instant.
const ParcelDrawer = React.lazy(() => loadChunk('parcel drawer', () => import('./components/ParcelDrawer')));
const UnifiedWorkspace = React.lazy(() => import('./components/UnifiedWorkspace').then(m => ({ default: m.UnifiedWorkspace })));
const ProjectWorkflow = React.lazy(() => import('./components/ProjectWorkflow').then(m => ({ default: m.ProjectWorkflow })));
const SimpleProjectManager = React.lazy(() => import('./components/SimpleProjectManager').then(m => ({ default: m.SimpleProjectManager })));
const ConnectedProjectWorkflow = React.lazy(() => import('./components/ConnectedProjectWorkflow').then(m => ({ default: m.ConnectedProjectWorkflow })));
const UnifiedProjectWorkflow = React.lazy(() => import('./components/UnifiedProjectWorkflow').then(m => ({ default: m.UnifiedProjectWorkflow })));
const RealUnderwritingWorkflow = React.lazy(() => import('./components/RealUnderwritingWorkflow').then(m => ({ default: m.RealUnderwritingWorkflow })));
const WorkflowAudit = React.lazy(() => import('./components/WorkflowAudit').then(m => ({ default: m.WorkflowAudit })));
const WorkflowConnectionTest = React.lazy(() => import('./components/WorkflowConnectionTest').then(m => ({ default: m.WorkflowConnectionTest })));

// Skip to content for screen readers
function SkipToContent() {
  return (
    <a
      href="#main-content"
      className="skip-link"
    >
      Skip to main content
    </a>
  );
}

function preloadMapOnIdle() {
  // Lazy map loading handles failures within MapPanel when opened.
  const preloadMap = () => { void import('./components/Map').catch(() => {}); };
  if ('requestIdleCallback' in window) (window as Window & { requestIdleCallback: (cb: () => void) => void }).requestIdleCallback(preloadMap);
  else setTimeout(preloadMap, 1200);
}

function App() {
  const [selectedParcel, setSelectedParcel] = useState<Parcel | null>(null);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  // First visit: the marketing page. After that: straight to work.
  const [showLandingPage, setShowLandingPage] = useState(() => !hasVisited());
  const [showStart, setShowStart] = useState(() => hasVisited());
  // A parcel opened from "Resume last plan" goes straight to its plan.
  const [plannerOnOpen, setPlannerOnOpen] = useState(false);
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [showUnifiedWorkspace, setShowUnifiedWorkspace] = useState(false);
  const [showProjectWorkflow, setShowProjectWorkflow] = useState(false);
  const [showSimpleProjectManager, setShowSimpleProjectManager] = useState(false);
  const [showConnectedProjectWorkflow, setShowConnectedProjectWorkflow] = useState(false);
  const [showUnifiedProjectWorkflow, setShowUnifiedProjectWorkflow] = useState(false);
  const [showRealUnderwritingWorkflow, setShowRealUnderwritingWorkflow] = useState(false);
  const [showWorkflowAudit, setShowWorkflowAudit] = useState(false);
  const [showWorkflowConnectionTest, setShowWorkflowConnectionTest] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [toasts, setToasts] = useState<Array<{id: string, type: 'success' | 'error' | 'warning' | 'info', title: string, message?: string}>>([]);
  const { isMobile, setIsMobile, commandPaletteOpen, setCommandPalette } = useUIStore();
  const { commentsOpen, setCommentsOpen } = useUIStore();
  const { id: activeProjectId } = useActiveProject();
  
  // Initialize keyboard shortcuts
  useKeyboardShortcuts();
  
  const { 
    project, 
    createProject, 
    addParcel, 
    removeParcel, 
    updateSiteplanConfig, 
    calculateMassing,
    clearProject 
  } = useProject();

  // Responsive breakpoint detection
  React.useEffect(() => {
    const checkBreakpoint = () => {
      setIsMobile(window.innerWidth < 1024);
    };
    
    checkBreakpoint();
    window.addEventListener('resize', checkBreakpoint);
    return () => window.removeEventListener('resize', checkBreakpoint);
  }, [setIsMobile]);

  // Cancel on the assembly tray reopens the parcel it started from, at the view from before (map page brief, item 1)
  React.useEffect(() => useAssembly.subscribe((st, prev) => {
    if (!st.restore || st.restore === prev.restore || !st.restore.origin) return;
    document.dispatchEvent(new CustomEvent('openParcelDrawer', { detail: { ...st.restore.origin, keepCamera: true } }));
  }), []);

  // the map outlines the parcel open in the drawer in its own colour (brief, scope 4)
  React.useEffect(() => {
    useUIStore.getState().setSelectedParcel(isDrawerOpen ? (selectedParcel as never) : null);
  }, [selectedParcel, isDrawerOpen]);

  const handleParcelClick = (parcel: Parcel) => {
    // Validate parcel data before setting
    if (!parcel || !parcel.ogc_fid || !parcel.geometry) {
      console.warn('Invalid parcel data received:', parcel);
      return; // Bail out - do not set invalid parcel
    }
    
    // Ensure ogc_fid is a valid string
    const validId = String(parcel.ogc_fid);
    if (validId === 'unknown' || validId.trim() === '') {
      console.warn('Invalid parcel ID:', parcel.ogc_fid);
      return; // Bail out - do not set 'unknown' parcel
    }
    
    // while the assembly tray is collecting, a pick (map or search) adds to it instead of opening the drawer
    if (useAssembly.getState().active) {
      useAssembly.getState().add(parcel as unknown as Record<string, unknown>);
      return;
    }

    // Show parcel details (active projects are handled in Map component)
    recordRecent({ ogcFid: validId, address: parcel.address ?? null, zoning: (parcel as { zoning?: string | null }).zoning ?? null });
    setPlannerOnOpen(false);
    setShowStart(false);
    setShowLandingPage(false);
    setSelectedParcel(parcel);
    setIsDrawerOpen(true);
  };

  // The palette's search hit and the test harness open a parcel through this
  // event. It takes the SAME validated path as a map click (the scope's P0.3,
  // 2026-11-09): no geometry or id, no drawer. The map centres on it too.
  const handleParcelClickRef = React.useRef(handleParcelClick);
  handleParcelClickRef.current = handleParcelClick;
  React.useEffect(() => {
    // search A, then B: only the newest pick may open, however the lookups finish (map page brief, item 1)
    const openGate = latestOnly();
    let openRequest: AbortController | undefined;
    const handleOpenParcelDrawer = async (event: CustomEvent) => {
      const raw = event.detail as (Partial<Parcel> & { openPlanner?: boolean; keepCamera?: boolean }) | null;
      if (!raw || raw.ogc_fid == null) return;
      openRequest?.abort();
      const isCurrent = openGate.next();
      const { openPlanner, keepCamera: _keepCamera, ...detail } = raw;
      const straightToPlan = () => setPlannerOnOpen(!!openPlanner);
      setShowStart(false);
      setShowLandingPage(false);
      if (detail.geometry) {
        handleParcelClickRef.current(detail as Parcel);
        straightToPlan();
        return;
      }
      // An id without geometry (the test harness, a deep link): fetch the
      // row the map click would have, so the same validation applies. If the
      // fetch fails the drawer still opens on the id, as it always has; the
      // workspace loads the parcel itself.
      const controller = new AbortController();
      openRequest = controller;
      try {
        const row = await fetchPlannerParcelRecord(Number(detail.ogc_fid), controller.signal);
        if (!isCurrent()) return;
        if (row?.geometry) {
          handleParcelClickRef.current({ ...row, ...detail, geometry: row.geometry, ogc_fid: String(row.ogc_fid ?? detail.ogc_fid) } as unknown as Parcel);
          straightToPlan();
          return;
        }
      } catch (e) {
        if (controller.signal.aborted) return;
        console.warn('openParcelDrawer: could not fetch the parcel row, opening on the id', e);
      } finally {
        if (openRequest === controller) openRequest = undefined;
      }
      if (!isCurrent()) return;
      // without an outline it cannot join an assembly; the drawer opens on the record instead once the tray is closed
      if (useAssembly.getState().active) return;
      recordRecent({ ogcFid: String(detail.ogc_fid), address: detail.address ?? null });
      setSelectedParcel(detail as Parcel);
      setIsDrawerOpen(true);
      straightToPlan();
    };
    const listener = (event: Event) => { void handleOpenParcelDrawer(event as CustomEvent); };
    document.addEventListener('openParcelDrawer', listener);
    // the tab moved to a new release with a copy of its plan kept: open that plan again at once
    const reopen = takeOpenRequestOnLoad();
    if (reopen) document.dispatchEvent(new CustomEvent('openParcelDrawer', { detail: { ogc_fid: reopen.id, openPlanner: reopen.openPlanner } }));
    return () => {
      openRequest?.abort();
      document.removeEventListener('openParcelDrawer', listener);
    };
  }, []);

  const handleCloseDrawer = () => {
    setIsDrawerOpen(false);
    setSelectedParcel(null);
    // keyboard focus goes back to the map; the map keeps its view (map page brief, item 4)
    window.setTimeout(() => (document.querySelector('.mapboxgl-canvas') as HTMLElement | null)?.focus(), 0);
  };

  const handleAddToProject = async (parcel: Parcel) => {
    const { addParcel: addParcelToActiveProject } = useActiveProject.getState();
    await addParcelToActiveProject(String(parcel.ogc_fid || parcel.id), parcel);
    // attached: the parcel opens in the Site Planner (design-first rule, 12-01), not an underwriting wizard
    document.dispatchEvent(new CustomEvent('openParcelDrawer', { detail: { ...parcel, openPlanner: true } }));
  };

  // One creation per click, and a retry finishes a partial one (brief, scope 3): a repeated click while a creation is
  // running does nothing, and if the project was made but the parcel did not attach, the next try reuses that project
  // instead of making another.
  const creatingRef = React.useRef(false);
  const partialRef = React.useRef<{ projectId: string; projectName: string; parcelId: string } | null>(null);
  const handleCreateProjectFromParcel = async (parcel: Parcel) => {
    if (creatingRef.current) return;
    creatingRef.current = true;
    const pid = String(parcel.ogc_fid || parcel.id);
    try {
      const { set: setActiveProject, addParcel: addParcelToActiveProject } = useActiveProject.getState();
      const partial = partialRef.current?.parcelId === pid ? partialRef.current : null;
      const target = partial ?? (() => {
        const made = createProject(`Project - ${parcel.address || 'New Development'}`);
        return { projectId: made.id, projectName: made.name, parcelId: pid };
      })();
      setActiveProject(target.projectId, target.projectName);
      await addParcelToActiveProject(pid, parcel);
      if (!useActiveProject.getState().selectedParcels.has(pid)) {
        partialRef.current = target;
        showToast('error', 'The parcel was not added to the project', `“${target.projectName}” was created. Try again to add the parcel to it.`);
        return;
      }
      partialRef.current = null;
      // the new project's parcel opens in the Site Planner: design first, then underwriting from the design
      document.dispatchEvent(new CustomEvent('openParcelDrawer', { detail: { ...parcel, openPlanner: true } }));
    } finally {
      creatingRef.current = false;
    }
  };

  /** The demo is a real parcel with a finished plan: open it. */
  const handleViewDemo = () => {
    markVisited();
    setShowLandingPage(false);
    openParcel(SAMPLE_PARCEL, true);
  };

  const showToast = (type: 'success' | 'error' | 'warning' | 'info', title: string, message?: string) => {
    const id = Date.now().toString();
    setToasts(prev => [...prev, { id, type, title, message }]);
  };

  const removeToast = (id: string) => {
    setToasts(prev => prev.filter(toast => toast.id !== id));
  };

  // First visit and every visit after: search and the sample come first. The tour is optional help.
  const handleGetStarted = () => {
    markVisited();
    setShowLandingPage(false);
    setShowStart(true);
  };

  const handleOpenUnifiedWorkspace = () => {
    setShowUnifiedWorkspace(true);
  };

  const handleCloseUnifiedWorkspace = () => {
    setShowUnifiedWorkspace(false);
  };

  const handleOpenProjectWorkflow = () => {
    setShowProjectWorkflow(true);
  };

  const handleCloseProjectWorkflow = () => {
    setShowProjectWorkflow(false);
  };

  const handleOpenSimpleProjectManager = () => {
    setShowSimpleProjectManager(true);
  };

  const handleCloseSimpleProjectManager = () => {
    setShowSimpleProjectManager(false);
  };

  const handleOpenConnectedProjectWorkflow = () => {
    setShowConnectedProjectWorkflow(true);
  };

  const handleCloseConnectedProjectWorkflow = () => {
    setShowConnectedProjectWorkflow(false);
  };

  const handleOpenWorkflowAudit = () => {
    setShowWorkflowAudit(true);
  };

  const handleCloseWorkflowAudit = () => {
    setShowWorkflowAudit(false);
  };

  const handleOpenWorkflowConnectionTest = () => {
    setShowWorkflowConnectionTest(true);
  };

  const handleCloseWorkflowConnectionTest = () => {
    setShowWorkflowConnectionTest(false);
  };


  // New Project starts with parcel search (design-first rule, 12-01): a project begins from a parcel and its planner,
  // never from an underwriting wizard on an assumed program
  const handleOpenUnifiedProjectWorkflow = () => {
    setShowLandingPage(false);
    setIsDrawerOpen(false);
    setShowStart(true);
  };

  const handleCloseUnifiedProjectWorkflow = () => {
    setShowUnifiedProjectWorkflow(false);
  };

  const handleCloseRealUnderwritingWorkflow = () => {
    setShowRealUnderwritingWorkflow(false);
  };


  // Show landing page if no active project and landing page is enabled
  React.useEffect(() => { preloadMapOnIdle(); }, []);

  if (showLandingPage && !activeProjectId) {
    return (
      <LandingPage 
        onGetStarted={handleGetStarted}
        onViewDemo={handleViewDemo}
      />
    );
  }

  if (showStart && !activeProjectId && !isDrawerOpen) {
    return (
      <StartPage
        onBrowseMap={() => setShowStart(false)}
        onAbout={() => { setShowStart(false); setShowLandingPage(true); }}
        onSample={() => openParcel(SAMPLE_PARCEL, true)}
        onTour={() => { setShowStart(false); setShowOnboarding(true); }}
      />
    );
  }

  return (
    <React.Suspense fallback={<div className="h-screen flex items-center justify-center text-sm text-gray-500">Loading workspace…</div>}>
    <ErrorBoundary>
      <div className="min-h-screen h-screen flex flex-col overflow-hidden bg-gray-50">
        <SkipToContent />

        {/* Header is fixed height content */}
        <header className="flex-none">
        <Header
          onOpenUnifiedWorkspace={handleOpenUnifiedWorkspace}
          onOpenProjectWorkflow={handleOpenProjectWorkflow}
          onOpenSimpleProjectManager={handleOpenSimpleProjectManager}
          onOpenConnectedProjectWorkflow={handleOpenConnectedProjectWorkflow}
          onOpenUnifiedProjectWorkflow={handleOpenUnifiedProjectWorkflow}
          onOpenWorkflowAudit={handleOpenWorkflowAudit}
          onOpenWorkflowConnectionTest={handleOpenWorkflowConnectionTest}
        />
        </header>

        {/* Main fills the rest */}
        <div className="flex-1 min-h-0">
          <AppGrid>
            <LeftNavigation />

            <main 
              id="main-content"
              className="relative min-w-0 bg-white flex-1 min-h-0"
              role="main" 
              aria-label="Interactive parcel map"
            >
              <ActiveFilters />
              <SelectionTray />
              <MapPanel onParcelClick={handleParcelClick} />
            </main>

            {/* RightDrawer stays as-is */}
            {window.innerWidth >= 1024 ? (
              <RightDrawer />
            ) : (
              <DrawerOverlay>
                <RightDrawer />
              </DrawerOverlay>
            )}
          </AppGrid>
        </div>
        
      {/* Filter Modal */}
      <FilterModal />
      
      {/* Command Palette */}
      <CommandPalette 
        isOpen={commandPaletteOpen}
        onClose={() => setCommandPalette(false)}
      />
      
      {/* Realtime Comments Drawer */}
      {activeProjectId && commentsOpen && (
        <div className="fixed right-4 bottom-4 z-50">
          <RealtimeComments
            projectId={activeProjectId}
            onClose={() => setCommentsOpen(false)}
          />
        </div>
      )}
      
      {/* Parcel Drawer */}
      {isDrawerOpen && <ErrorBoundary key={String(selectedParcel?.ogc_fid ?? '')} fallback={error => (
        <aside role="alert" className="fixed right-4 top-24 z-[110] w-80 rounded border bg-white p-4 shadow">
          <p className="font-semibold">{isChunkLoadError(error) ? 'The parcel drawer could not load its release files' : 'The parcel drawer could not open'}</p>
          <p className="my-2 text-sm">The map remains available. Reloading keeps the parcel and requested destination if possible.</p>
          <button type="button" className="mr-3 underline" onClick={() => {
            if (selectedParcel?.ogc_fid != null) openOnNextLoad(selectedParcel.ogc_fid, localStorage, { openPlanner: plannerOnOpen });
            window.location.reload();
          }}>Reload this parcel</button>
          <button type="button" className="underline" onClick={handleCloseDrawer}>Back to map</button>
        </aside>
      )}><ParcelDrawer
        parcel={selectedParcel}
        isOpen={isDrawerOpen}
        onClose={handleCloseDrawer}
        openPlanner={plannerOnOpen}
        onAddToProject={handleAddToProject}
        hasActiveProject={!!project}
        onCreateProjectFromParcel={handleCreateProjectFromParcel}
      /></ErrorBoundary>}

      {/* User Onboarding */}
      <UserOnboarding
        isOpen={showOnboarding}
        onClose={() => setShowOnboarding(false)}
        onComplete={() => setShowOnboarding(false)}
      />

      {/* Unified Workspace */}
      <UnifiedWorkspace
        isOpen={showUnifiedWorkspace}
        onClose={handleCloseUnifiedWorkspace}
        selectedParcel={selectedParcel}
        onParcelSelect={setSelectedParcel}
      />

      {/* Project Workflow */}
      <ProjectWorkflow
        isOpen={showProjectWorkflow}
        onClose={handleCloseProjectWorkflow}
        selectedParcel={selectedParcel}
        onParcelSelect={setSelectedParcel}
      />

      {/* Simple Project Manager */}
      <SimpleProjectManager
        isOpen={showSimpleProjectManager}
        onClose={handleCloseSimpleProjectManager}
        selectedParcel={selectedParcel}
        onParcelSelect={setSelectedParcel}
      />

      {/* Connected Project Workflow */}
      <ConnectedProjectWorkflow
        isOpen={showConnectedProjectWorkflow}
        onClose={handleCloseConnectedProjectWorkflow}
        selectedParcel={selectedParcel}
        onParcelSelect={setSelectedParcel}
      />

        {/* Unified Project Workflow */}
        <UnifiedProjectWorkflow
          isOpen={showUnifiedProjectWorkflow}
          onClose={handleCloseUnifiedProjectWorkflow}
          selectedParcel={selectedParcel}
          onParcelSelect={setSelectedParcel}
        />

        {/* Real Underwriting Workflow */}
        <RealUnderwritingWorkflow
          isOpen={showRealUnderwritingWorkflow}
          onClose={handleCloseRealUnderwritingWorkflow}
          selectedParcel={selectedParcel}
          onParcelSelect={setSelectedParcel}
        />

      {/* Map Interaction Enhancer */}
      <MapInteractionEnhancer
        isProjectWorkflowOpen={showConnectedProjectWorkflow}
        selectedParcel={selectedParcel}
        onParcelSelect={setSelectedParcel}
      />

      {/* Workflow Audit */}
      <WorkflowAudit
        isOpen={showWorkflowAudit}
        onClose={handleCloseWorkflowAudit}
      />

      {/* Workflow Connection Test */}
      <WorkflowConnectionTest
        isOpen={showWorkflowConnectionTest}
        onClose={handleCloseWorkflowConnectionTest}
      />

      {/* Toast Notifications */}
      <div className="fixed top-4 right-4 z-50 space-y-2">
        {toasts.map((toast) => (
          <Toast
            key={toast.id}
            type={toast.type}
            title={toast.title}
            message={toast.message}
            onClose={() => removeToast(toast.id)}
          />
        ))}
      </div>
      </div>
    </ErrorBoundary>
    </React.Suspense>
  );
}


export default App;
