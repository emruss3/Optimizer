/**
 * What the Financials pages say when Export Excel does not produce a workbook. The writer is fetched on the first
 * export, so a tab left open across a release asks for files the server no longer has; the browser's own words for
 * that ("Failed to fetch dynamically imported module …") say neither what happened nor what to do, and a notice that
 * fades in a few seconds is easy to miss. This one stays until the next export and offers the refresh.
 */
import { isChunkLoadError, replacedByNewerRelease } from '../../../lib/staleBuild';

export interface WorkbookFailure {
  text: string;
  /** the tab runs a release whose files are gone: only a refresh can fix it */
  stale: boolean;
}

export const STALE_WORKBOOK = 'The app was updated after this tab was opened, so the files that write the workbook are no longer on the server. Save your scenario if you changed any inputs, then refresh the page and export again.';
export const UNFETCHED_WORKBOOK = 'The files that write the workbook could not be fetched. Check the connection and export again.';

export async function workbookFailure(e: unknown, replaced: (e: unknown) => Promise<boolean | null> = replacedByNewerRelease): Promise<WorkbookFailure> {
  if (!isChunkLoadError(e)) return { text: `The workbook did not build: ${e instanceof Error ? e.message : String(e)}`, stale: false };
  const stale = (await replaced(e).catch(() => null)) === true;
  return { text: stale ? STALE_WORKBOOK : UNFETCHED_WORKBOOK, stale };
}
