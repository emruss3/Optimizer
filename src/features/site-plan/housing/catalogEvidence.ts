import { authoredHomeModelFingerprint, authoredHomeRevision } from '../scene/homeRenderIdentity';
import { findHome, type HomeDesign } from './originalDesigns';
import { WEST_HEIMAN_IDS, WEST_HEIMAN_TYPE_IDS } from './westHeimanDesigns';

export interface ExactPlanReceipt {
  /** Immutable architect or original designer source revision, with digitized geometry. */
  sourceRevision: string;
  sourceDigest: string;
  geometryDigest: string;
  modelRevision: string;
  modelFingerprint: string;
  /** Approval to display the derived plan and corresponding 3D model in the product. */
  rightsReceipt: string;
  matchedModelReceipt: string;
}

/**
 * No approved source-to-model/rights receipts are checked in. A render file, a listing
 * citation and a plan compiler that can draw the concept are not equivalent to a receipt.
 */
const EXACT_PLAN_RECEIPTS: ReadonlyMap<string, ExactPlanReceipt> = new Map();
const ARCHITECT_SHEET_STUDIES: ReadonlySet<string> = new Set(WEST_HEIMAN_IDS);
const PRESENTATION_PROXIES: ReadonlySet<string> = new Set(Object.values(WEST_HEIMAN_TYPE_IDS));

export interface CatalogEvidence {
  kind: 'unknown' | 'authored-schematic' | 'architect-sheet-schematic' | 'presentation-proxy' | 'photo-front-study' | 'source-verified';
  label: string;
  citation: string | null;
  detail: string;
}

/** Whether any plan is source-verified at all. While none is, the verified list is empty on every lot, so the home
 *  panel and the mixed-batch editor open on the homes that fit and do not offer the verified list. */
export const hasVerifiedPlans = (): boolean => EXACT_PLAN_RECEIPTS.size > 0;

export function exactReceiptMatchesModel(model: HomeDesign, receipt: ExactPlanReceipt): boolean {
  const sha256 = /^[a-f\d]{64}$/i;
  return Boolean(receipt.sourceRevision.trim() && sha256.test(receipt.sourceDigest) &&
    sha256.test(receipt.geometryDigest) && receipt.rightsReceipt.trim() && receipt.matchedModelReceipt.trim() &&
    receipt.modelRevision === authoredHomeRevision(model) &&
    receipt.modelFingerprint === authoredHomeModelFingerprint(model));
}

export function isAuthoredDesignExactReady(designId: string): boolean {
  const design = findHome(designId);
  const receipt = EXACT_PLAN_RECEIPTS.get(designId);
  return Boolean(design && receipt && exactReceiptMatchesModel(design, receipt));
}

export function catalogEvidenceFor(designId: string): CatalogEvidence {
  const design = findHome(designId);
  if (!design) {
    return {
      kind: 'unknown', label: 'Design source unavailable', citation: null,
      detail: 'No authored concept or verified model is linked to this ID.',
    };
  }
  const exactReceipt = EXACT_PLAN_RECEIPTS.get(designId);
  if (exactReceipt && isAuthoredDesignExactReady(designId)) {
    return {
      kind: 'source-verified', label: 'Source-verified plan model', citation: exactReceipt.sourceRevision,
      detail: 'The dimensioned model and imagery have a source and publication rights receipt. Lot fit is checked separately.',
    };
  }
  const citation = design.rearLoadPrecedent?.source ?? null;
  if (design.lanesPhotoFacade === 'F') {
    return {
      kind: 'photo-front-study', label: 'Built front · schematic architect plan', citation,
      detail: 'The owner confirmed F and F2 share the built street façade. The model uses that photo for the front and the drawing-based F2 study for the room zones and screening envelope. Neither the full exterior nor the plan is independently verified.',
    };
  }
  if (design.lanesPhotoFacade) {
    return {
      kind: 'photo-front-study', label: 'Photo-based front · schematic plan', citation,
      detail: 'The street façade is based on an owner-provided built photo. Room positions and the screening envelope use proxy geometry. The model is not a verified floor plan, roof survey, or rear elevation.',
    };
  }
  if (PRESENTATION_PROXIES.has(designId)) {
    return {
      kind: 'presentation-proxy', label: 'Presentation-derived · proxy geometry', citation,
      detail: 'Room program and finish cues come from the presentation set. Floor drawings and 3D reuse another type’s geometry and do not prove this home’s exact layout or exterior.',
    };
  }
  if (ARCHITECT_SHEET_STUDIES.has(designId)) {
    return {
      kind: 'architect-sheet-schematic', label: 'Architect-sheet study · schematic', citation,
      detail: 'Approximate room zones and exterior model informed by architect sheets. Dimensioned source checks and publication rights are not verified.',
    };
  }
  return {
    kind: 'authored-schematic', label: 'Authored concept · schematic', citation,
    detail: 'Original feasibility geometry. Dimensions and the 3D view describe the concept, not a source-verified house.',
  };
}
