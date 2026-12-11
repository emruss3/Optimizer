/**
 * The engine's plan basis as a person reads it. The engine writes it for a log: "plan feedback: {} Achieved 111127
 * GSF (100.0%) with 2 building(s), 6 stories, 110/108 stalls; clamp parking_land; access connected." (1011 21st Ave N,
 * 2026-12-11, audit item 4: raw JSON in text people read). This drops JSON objects and arrays, puts thousands
 * separators in whole numbers of five digits or more, and turns snake_case words into words. It never changes a figure.
 */
export function readablePlanBasis(raw: string | null | undefined): string | null {
  if (raw == null) return null;
  let s = String(raw);
  // a labelled JSON value ("plan feedback: {}", "steer: {"a":1}") goes with its label; a bare one on its own
  s = s.replace(/[A-Za-z][A-Za-z _-]*:\s*(\{[^{}]*\}|\[[^[\]]*\])\s*/g, '');
  s = s.replace(/(\{[^{}]*\}|\[[^[\]]*\])/g, '');
  s = s.replace(/\b\d{5,}\b/g, d => Number(d).toLocaleString('en-US'));
  s = s.replace(/\b([a-z]+(?:_[a-z]+)+)\b/g, w => w.replace(/_/g, ' '));
  s = s.replace(/\s{2,}/g, ' ').replace(/\s+([.;,])/g, '$1').trim();
  return s || null;
}
