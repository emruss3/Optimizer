/**
 * The engine's plan basis as a person reads it. The engine writes it for a log: "plan feedback: {} Achieved 111127
 * GSF (100.0%) with 2 building(s), 6 stories, 110/108 stalls; clamp parking_land; access connected." (1011 21st Ave N,
 * 2026-12-11, audit item 4: raw JSON in text people read). This drops JSON objects and arrays, puts thousands
 * separators in whole numbers of five digits or more, and turns snake_case words into words. It never changes a figure
 * outside a JSON value, and removes no word but a JSON value's label.
 */
export function readablePlanBasis(raw: string | null | undefined): string | null {
  if (raw == null) return null;
  let s = String(raw);
  // a labelled JSON value goes with its label, and only its label: at the start of the text or of a sentence the label
  // may be up to three words ("plan feedback: {}"); inside a sentence it is the one word before the colon ("Achieved
  // more homes with steer: {} 2 buildings" keeps "Achieved more homes with 2 buildings"). A bare one goes on its own.
  const json = String.raw`(?:\{[^{}]*\}|\[[^[\]]*\])`;
  s = s.replace(new RegExp(String.raw`(^|[.;]\s+)[A-Za-z][\w-]*(?: [A-Za-z][\w-]*){0,2}:\s*${json}\s*`, 'g'), '$1');
  s = s.replace(new RegExp(String.raw`\b[A-Za-z][\w-]*:\s*${json}\s*`, 'g'), '');
  s = s.replace(/(\{[^{}]*\}|\[[^[\]]*\])/g, '');
  s = s.replace(/\b\d{5,}\b/g, d => Number(d).toLocaleString('en-US'));
  s = s.replace(/\b([a-z]+(?:_[a-z]+)+)\b/g, w => w.replace(/_/g, ' '));
  s = s.replace(/\s{2,}/g, ' ').replace(/\s+([.;,])/g, '$1').trim();
  return s || null;
}
