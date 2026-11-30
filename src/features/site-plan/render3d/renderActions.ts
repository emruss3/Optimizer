/** Export asks the 3D view for one of its outputs: an AI impression of the view, or the 4K panel. */
export const RENDER_ACTION_EVENT = 'pp:render-action';
export type RenderAction = 'impression' | '4k';
/** A render service is connected: the 4K entry renders an image instead of packing the scene. */
export const RENDER_SERVICE_CONFIGURED = Boolean((import.meta.env.VITE_RENDER_SERVICE_URL as string | undefined)?.trim());
