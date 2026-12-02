// Verify a complete scratch catalog against the current approved design IDs.
// Fingerprints are reported, not overwritten. A reviewer must approve geometry
// differences and every image before publication.
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const roots = process.argv.slice(2);
if (!roots.length) throw new Error('Pass one or more candidate output directories.');
const baseline = JSON.parse(await readFile('src/features/site-plan/housing/modelPreviewManifest.json', 'utf8')).models;
const seen = new Map();
for (const root of roots) {
  const receipt = JSON.parse(await readFile(resolve(root, 'manifest.json'), 'utf8'));
  if (receipt.schemaVersion !== 1) throw new Error('Unrecognized capture manifest ' + root);
  for (const [id, entry] of Object.entries(receipt.models)) {
    const original = baseline[id];
    if (!original || seen.has(id)) throw new Error('Unknown or duplicate design ' + id);
    if (entry.revision !== original.revision || !entry.fingerprint || entry.width !== 1920 || entry.height !== 1080)
      throw new Error('Design evidence or capture resolution changed without approval ' + id);
    for (const view of ['front', 'rear']) {
      const f = await readFile(resolve(root, `${id}-${view}.webp`));
      if (f.length !== entry.views[view].bytes || f.toString('ascii', 0, 4) !== 'RIFF' ||
          f.toString('ascii', 8, 12) !== 'WEBP' || createHash('sha256').update(f).digest('hex') !== entry.views[view].sha256)
        throw new Error('Invalid capture ' + id + ' ' + view);
    }
    seen.set(id, entry.fingerprint !== original.fingerprint);
  }
}
const missing = Object.keys(baseline).filter(id => !seen.has(id));
if (missing.length) throw new Error('Missing catalog candidates: ' + missing.join(', '));
console.log(JSON.stringify({ models: seen.size, views: seen.size * 2, compilerChanges: [...seen].filter(([, changed]) => changed).map(([id]) => id) }, null, 2));
