import { describe, expect, it } from 'vitest';
import { catalogEvidenceFor, exactReceiptMatchesModel, isAuthoredDesignExactReady } from './catalogEvidence';
import { authoredHomeModelFingerprint, authoredHomeRevision } from '../scene/homeRenderIdentity';
import { HOUSING_CATALOGUE } from './catalogue';
import { HOME_DESIGNS } from './originalDesigns';
import { WEST_HEIMAN_IDS, WEST_HEIMAN_TYPE_IDS } from './westHeimanDesigns';

describe('authored catalog evidence', () => {
  it('distinguishes original, architect study, and presentation proxy records', () => {
    expect(catalogEvidenceFor('tn-court-cottage-v1')).toMatchObject({
      kind: 'authored-schematic', citation: null,
    });
    expect(catalogEvidenceFor('tn-waverly-lane-v1')).toMatchObject({
      kind: 'authored-schematic', citation: expect.stringContaining('Parcel Proforma'),
    });
    for (const id of WEST_HEIMAN_IDS.slice(0, 2)) {
      expect(catalogEvidenceFor(id)).toMatchObject({
        kind: 'architect-sheet-schematic', citation: expect.stringContaining('Revision 14'),
      });
    }
    for (const id of Object.values(WEST_HEIMAN_TYPE_IDS)) {
      if (['tn-west-heiman-c-presentation-v1', 'tn-west-heiman-d-presentation-v1', 'tn-west-heiman-h-presentation-v1'].includes(id)) {
        expect(catalogEvidenceFor(id)).toMatchObject({
          kind: 'photo-front-study', citation: expect.stringContaining('06/17/2025'),
          detail: expect.stringContaining('owner-provided built photo'),
        });
        continue;
      }
      expect(catalogEvidenceFor(id)).toMatchObject({
        kind: 'presentation-proxy', citation: expect.stringContaining('06/17/2025'),
        detail: expect.stringContaining('reuse another type'),
      });
    }
  });

  it('attributes the shared built front to F2 without promoting the schematic plan', () => {
    expect(catalogEvidenceFor('tn-west-heiman-f2-study-v1')).toMatchObject({
      kind: 'photo-front-study', detail: expect.stringContaining('F and F2 share'),
    });
  });

  it('requires a source/model/rights receipt and does not conflate stock records with authored plans', () => {
    for (const design of HOME_DESIGNS) expect(isAuthoredDesignExactReady(design.id)).toBe(false);
    for (const design of HOUSING_CATALOGUE) {
      expect(catalogEvidenceFor(design.id).kind).toBe('unknown');
      expect(isAuthoredDesignExactReady(design.id)).toBe(false);
    }
  });
});

it('invalidates a reviewed model receipt on geometry or revision change', () => {
  const home = HOME_DESIGNS[0]!;
  const receipt = {
    sourceRevision: 'test source',
    sourceDigest: 'a'.repeat(64),
    geometryDigest: 'b'.repeat(64),
    modelRevision: authoredHomeRevision(home),
    modelFingerprint: authoredHomeModelFingerprint(home),
    rightsReceipt: 'test rights record',
    matchedModelReceipt: 'test drawing-to-model check',
  };
  expect(exactReceiptMatchesModel(home, receipt)).toBe(true);
  expect(exactReceiptMatchesModel(home, { ...receipt, rightsReceipt: '  ' })).toBe(false);
  expect(exactReceiptMatchesModel(home, { ...receipt, modelRevision: '255' })).toBe(false);
  expect(exactReceiptMatchesModel({ ...home, heights: home.heights.map(h => h + 1) }, receipt)).toBe(false);
});
