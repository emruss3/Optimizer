import { writeFileSync } from 'node:fs';
import { coordinatedGeometry } from './coordinatedGeometry';

const specs = {
  br01: {prior:5,next:6},
  br02: {prior:6,next:7},
  gh01: {prior:8,next:9,planFingerprint:coordinatedGeometry('gh01','9').planFingerprint},
  gh02: {prior:8,next:9,planFingerprint:coordinatedGeometry('gh02','9').planFingerprint},
  fr01: {prior:5,next:6},
};
if (!process.argv[2]) throw new Error('Provide JSON output path');
writeFileSync(process.argv[2],JSON.stringify(specs,null,2));
