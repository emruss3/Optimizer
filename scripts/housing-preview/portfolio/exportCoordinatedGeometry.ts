import { writeFileSync } from 'node:fs';
import { coordinatedGeometry } from './coordinatedGeometry';

const output=process.argv.slice(2).find(arg=>arg.endsWith('.json'));
if (!output) throw Error('Usage: vite-node scripts/housing-preview/portfolio/exportCoordinatedGeometry.ts OUTPUT.json');
writeFileSync(output,JSON.stringify({gh01:coordinatedGeometry('gh01'),gh02:coordinatedGeometry('gh02'),mj01:coordinatedGeometry('mj01')},null,2));
