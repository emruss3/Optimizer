import { describe, it, expect, vi } from 'vitest';
import { buildOrRelease, disposeChain } from './composerLifecycle';

const res = (log: string[], name: string) => ({ dispose: vi.fn(() => { log.push(name); }) });

describe('post-process chain lifecycle (audit 22f25e7, P1)', () => {
  it('disposes every pass, then the chain, and keeps going past a pass that throws', () => {
    const log: string[] = [];
    const bad = { dispose: () => { log.push('ao'); throw new Error('lost context'); } };
    disposeChain({ passes: [res(log, 'render'), bad, res(log, 'output'), res(log, 'grade')], dispose: () => log.push('composer') });
    expect(log).toEqual(['render', 'ao', 'output', 'grade', 'composer']);
    expect(() => disposeChain(null)).not.toThrow();
  });
  it('a failure part way frees what was built, last first, and returns null', () => {
    const log: string[] = [];
    const onError = vi.fn();
    const out = buildOrRelease(own => {
      own(res(log, 'target'));
      own(res(log, 'composer'));
      own(res(log, 'render'));
      throw new Error('GTAOPass: half-float targets unsupported');
    }, onError);
    expect(out).toBeNull();
    expect(log).toEqual(['render', 'composer', 'target']);
    expect(onError).toHaveBeenCalledOnce();
  });
  it('a full build keeps everything it made', () => {
    const log: string[] = [];
    const out = buildOrRelease(own => ({ t: own(res(log, 'target')) }), () => {});
    expect(out).not.toBeNull();
    expect(log).toEqual([]);
  });
});
