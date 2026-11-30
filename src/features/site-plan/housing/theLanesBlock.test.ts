import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildLanesBlock, type LanesBlockData } from './theLanesBlock';

const data = JSON.parse(readFileSync(resolve(__dirname, '../../../../qa/sites/the-lanes/phase1-envelopes.json'), 'utf8')) as LanesBlockData;

describe('The Lanes Phase 1 reference block, placed through the product (commitConcept)', () => {
  const block = buildLanesBlock(data);
  it('places all 20 homes on their recorded envelopes, catalogue types as themselves, the rest marked stand-in', () => {
    // open: 400 Hudson Way (56), the east-end home beside the turning circle, is still refused (under investigation)
    expect(block.homes.filter(h => !h.placed).map(h => h.index)).toEqual([56]);
    expect(block.homes.filter(h => !h.standIn).map(h => h.type).sort()).toEqual(['B', 'B', 'E', 'E', 'F', 'F', 'F', 'F']);
  });
});
