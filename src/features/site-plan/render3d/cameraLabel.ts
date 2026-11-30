// The label of a camera moved by hand: "Custom view · from <preset> · <how>" (navigation audit 11-27).

/**
 * The preset a hand-moved view started from. It is kept by name once the view leaves its preset; reading it back
 * out of the label added another "from" on every move (live, 11-30: "from from from … Three-quarter aerial").
 */
export function customFrom(was: { basis: string; leftPreset?: string | undefined }, manual: boolean): string {
  if (was.leftPreset) return was.leftPreset;
  if (manual) return was.basis.replace(/^Custom view · /, '').replace(/^(from )+/, '').replace(/ · .*$/, '');
  return was.basis.split(/[,;(]/)[0]!.trim();
}
