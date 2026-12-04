import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { STALE_WORKBOOK, UNFETCHED_WORKBOOK, workbookFailure } from './exportFailure';
import { WorkbookFailureNotice } from './WorkbookFailureNotice';

afterEach(cleanup);

const importError = new TypeError('Failed to fetch dynamically imported module: https://app.example/assets/excelExport-old.js');

describe('Export Excel on a tab left open across a release', () => {
  it('says the app was updated and to refresh, not the browser\'s import error', async () => {
    const f = await workbookFailure(importError, async () => true);
    expect(f).toEqual({ text: STALE_WORKBOOK, stale: true });
    expect(f.text).not.toMatch(/dynamically imported|assets\//);
    expect(f.text).toMatch(/refresh the page and export again/);
  });

  it('calls a failed fetch on the current release a connection problem, with no refresh', async () => {
    expect(await workbookFailure(importError, async () => false)).toEqual({ text: UNFETCHED_WORKBOOK, stale: false });
    expect(await workbookFailure(importError, async () => null)).toEqual({ text: UNFETCHED_WORKBOOK, stale: false });
    expect(await workbookFailure(importError, async () => { throw new Error('offline'); })).toEqual({ text: UNFETCHED_WORKBOOK, stale: false });
  });

  it('keeps the reason when the workbook itself failed to build', async () => {
    const asked = vi.fn(async () => true);
    expect(await workbookFailure(new Error('Sheet name is too long'), asked)).toEqual({ text: 'The workbook did not build: Sheet name is too long', stale: false });
    expect(asked).not.toHaveBeenCalled();
  });

  it('offers the refresh only when the release is gone', () => {
    const onRefresh = vi.fn();
    const { rerender } = render(<WorkbookFailureNotice failure={{ text: STALE_WORKBOOK, stale: true }} onRefresh={onRefresh} testId="x" />);
    expect(screen.getByRole('alert').textContent).toContain('no longer on the server');
    fireEvent.click(screen.getByTestId('x-refresh'));
    expect(onRefresh).toHaveBeenCalledTimes(1);
    rerender(<WorkbookFailureNotice failure={{ text: UNFETCHED_WORKBOOK, stale: false }} onRefresh={onRefresh} testId="x" />);
    expect(screen.queryByTestId('x-refresh')).toBeNull();
  });
});
