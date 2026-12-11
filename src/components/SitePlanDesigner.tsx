import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import type { SelectedParcel } from '../types/parcel';
import { SiteWorkspace } from '../features/site-plan';
import { BUILD_STAMP } from '../lib/buildInfo';
import type { ProjectTab } from '../features/site-plan/projectTabs';

interface SitePlanDesignerProps {
  parcel: SelectedParcel;
  /** Called when the user leaves the planner (the X, Back to map, or Escape with nothing open). */
  onClose?: () => void;
  /** the tab the action that opened the planner asked for; it wins over a tab an older address carried */
  initialTab?: ProjectTab;
}

/**
 * Full-screen site planner. Mounting this component IS the navigation — no
 * extra "expand" click. It portals to <body> (the drawer applies a CSS
 * transform, which would otherwise trap a fixed overlay) and takes the whole
 * viewport. Escape is the workspace's key (ui/plannerEscape.ts): it closes the
 * top open panel or dialog only, and leaving with a draft on the sheet asks
 * first (audit 12-10: Escape here dropped the whole planner, draft and all).
 */
const SitePlanDesigner: React.FC<SitePlanDesignerProps> = ({ parcel, onClose, initialTab }) => {
  useEffect(() => {
    console.info(`[planner] build ${BUILD_STAMP}`);
  }, []);

  return createPortal(
    <div className="fixed inset-0 z-50 bg-gray-100 flex flex-col" data-testid="siteplan-fullscreen">
      <div className="flex-1 min-h-0">
        <SiteWorkspace parcel={parcel} onClose={onClose} initialTab={initialTab} />
      </div>
    </div>,
    document.body
  );
};

export default SitePlanDesigner;
