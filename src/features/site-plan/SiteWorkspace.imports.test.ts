/**
 * Vite + @vitejs/plugin-react (Babel) reject duplicate named bindings from the
 * same module. That blanked ParcelDrawer → Site Planner for the visual battery
 * (fixture-gate TimeoutError on getByText('Site Planner')). esbuild/build can
 * still succeed — guard the source so CI cannot regress that split.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('SiteWorkspace import hygiene', () => {
  it('does not redeclare named imports from the same module', () => {
    const src = readFileSync(join(process.cwd(), 'src/features/site-plan/SiteWorkspace.tsx'), 'utf8');
    const imports = [...src.matchAll(/^import\s+(?:type\s+)?\{([^}]+)\}\s+from\s+['"]([^'"]+)['"]/gm)];
    const seen = new Map<string, Set<string>>();
    for (const m of imports) {
      const from = m[2]!;
      const names = m[1]!
        .split(',')
        .map((s) => s.trim().replace(/^type\s+/, '').split(/\s+as\s+/)[0]!.trim())
        .filter(Boolean);
      const set = seen.get(from) ?? new Set<string>();
      for (const n of names) {
        expect(set.has(n), `duplicate import \`${n}\` from '${from}'`).toBe(false);
        set.add(n);
      }
      seen.set(from, set);
    }
    expect(seen.get('./housing/theLanesRoute')?.has('isLanesParcel')).toBe(true);
  });
});
