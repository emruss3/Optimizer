/**
 * UI-1: turn on-sheet title/legend on for one paint, run `capture`, then restore
 * the previous chrome setting so the on-screen plan does not keep them up.
 * Double rAF waits for React commit + canvas paint (lead #592).
 */
export function withSheetChromeForCapture(
  setShowSheetChrome: (value: boolean | ((prev: boolean) => boolean)) => void,
  capture: () => void,
): void {
  let restoreChrome = false;
  setShowSheetChrome(prev => {
    restoreChrome = prev;
    return true;
  });
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      capture();
      setShowSheetChrome(restoreChrome);
    });
  });
}
