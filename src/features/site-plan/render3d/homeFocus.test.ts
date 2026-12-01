import { describe, expect, it } from 'vitest';
import { pendingHomeFocus } from './homeFocus';

const authored = ['first', 'selected'];
const subjects = authored.map(id => ({ id }));
describe('preview in 3D focus', () => {
  it('targets the requested non-first house after that exact model is in the scene', () => {
    expect(pendingHomeFocus({ id: 'selected', token: 10, framedToken: 9, authored, subjects })).toEqual({ id: 'selected', token: 10 });
  });
  it('does not consume a stale, missing or schematic subject request', () => {
    expect(pendingHomeFocus({ id: 'selected', token: 10, framedToken: 10, authored, subjects })).toBeNull();
    expect(pendingHomeFocus({ id: 'selected', token: 10, framedToken: 9, authored, subjects: [{ id: 'first' }] })).toBeNull();
    expect(pendingHomeFocus({ id: 'selected', token: 10, framedToken: 9, authored: ['first'], subjects })).toBeNull();
  });
});
