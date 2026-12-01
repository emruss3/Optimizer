import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import type { SelectedParcel } from '../types/parcel';
import { SiteWorkspace } from '../features/site-plan';
import { BUILD_STAMP } from '../lib/buildInfo';
import type { ProjectTab } from '../features/site-plan/projectTabs';

interface SitePlanDesignerProps {
  parcel: SelectedParcel;
  /** Called when the user leaves the planner (X button or Esc). */
  onClose?: () => void;
  /** the tab the action that opened the planner asked for; it wins over a tab an older address carried */
  initialTab?: ProjectTab;
}

/**
 * Full-screen site planner. Mounting this component IS the navigation — no
 * extra "expand" click. It portals to <body> (the drawer applies a CSS
 * transform, which would otherwise trap a fixed overlay) and takes the whole
 * viewport; Esc or the X returns to the map.
 */
const SitePlanDesigner: React.FC<SitePlanDesignerProps> = ({ parcel, onClose, initialTab }) => {
  useEffect(() => {
    console.info(`[planner] build ${BUILD_STAMP}`);
  }, []);

  useEffect(() => {
    if (!onClose) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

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
