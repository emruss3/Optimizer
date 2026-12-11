import { describe, expect, it } from 'vitest';
import { stageSiteBuild } from './stageSiteBuild';

describe('stageSiteBuild', () => {
  it('yields between grading and the model build', async () => {
    const order: string[] = [];
    const gates: Array<() => void> = [];
    const pending = stageSiteBuild({
      active: () => true,
      yieldFrame: () => {
        order.push('yield');
        return new Promise(resolve => { gates.push(resolve); });
      },
      grade: () => { order.push('grade'); },
      build: () => { order.push('build'); return 'model'; },
      onPhase: phase => { order.push(phase); },
    });
    await Promise.resolve();
    expect(order).toEqual(['grading', 'yield']);
    gates[0]!();
    await Promise.resolve();
    expect(order).toEqual(['grading', 'yield', 'grade', 'building', 'yield']);
    gates[1]!();
    await expect(pending).resolves.toBe('model');
    expect(order).toEqual(['grading', 'yield', 'grade', 'building', 'yield', 'build']);
  });

  it('does not grade or build after the view has gone', async () => {
    const order: string[] = [];
    let active = true;
    let open: () => void = () => {};
    const pending = stageSiteBuild({
      active: () => active,
      yieldFrame: () => new Promise(resolve => { open = resolve; }),
      grade: () => { order.push('grade'); },
      build: () => { order.push('build'); return 'model'; },
      onPhase: phase => { order.push(phase); },
    });
    active = false;
    open();
    await expect(pending).resolves.toBeNull();
    expect(order).toEqual(['grading']);
  });
});
