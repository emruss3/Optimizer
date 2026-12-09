import type { Workbook } from 'exceljs';

const STEPS = 64;

/** Match the model's monthly root bracket instead of relying on Excel's IRR guess.
 * In a loss case Newton iteration can report no solution for a valid negative
 * root. The worksheet stays live after edits in Excel and LibreOffice. */
export function createWorkbookIrr(wb: Workbook) {
  const sheet = wb.addWorksheet('IRR Calculation', { state: 'hidden' });
  const sources = new Map<string, string>();
  const resultRow = STEPS + 5;
  return (label: string, range: string): string => {
    const key = sources.get(range);
    if (key) return key;
    const first = sources.size * 4 + 1;
    const put = (row: number, offset: number, formula: string) => {
      sheet.getCell(row, first + offset).value = { formula };
    };
    const addr = (row: number, offset: number) => sheet.getCell(row, first + offset).address;
    sheet.getCell(1, first).value = label;
    sheet.getCell(2, first).value = -0.99;
    sheet.getCell(2, first + 1).value = 1;
    // For negative rates multiply the NPV by a positive common factor so
    // the sign is unchanged and no power can overflow a long horizon.
    const j = `(COLUMN(${range})-COLUMN(INDEX(${range},1,1)))`;
    const n = `(COLUMNS(${range})-1)`;
    const npv = (rate: string) => `SUMPRODUCT(${range},(1+${rate})^IF(${rate}<0,${n}-${j},-${j}))`;
    put(2, 2, npv(addr(2, 0)));
    put(2, 3, npv(addr(2, 1)));
    for (let i = 3; i < STEPS + 3; i++) {
      const lo = addr(i - 1, 0), hi = addr(i - 1, 1), middle = `((${lo}+${hi})/2)`;
      put(i, 2, npv(middle));
      put(i, 0, `IF(${addr(i, 2)}>0,${middle},${lo})`);
      put(i, 1, `IF(${addr(i, 2)}>0,${hi},${middle})`);
    }
    put(resultRow, 0, `IFERROR(IF(AND(MAX(${range})>0,MIN(${range})<0,SIGN(${addr(2, 2)})*SIGN(${addr(2, 3)})<=0),(1+AVERAGE(${addr(STEPS + 2, 0)}:${addr(STEPS + 2, 1)}))^12-1,"n/a"),"n/a")`);
    const ref = `'IRR Calculation'!${addr(resultRow, 0)}`;
    sources.set(range, ref);
    return ref;
  };
}
