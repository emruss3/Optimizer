import type ExcelJS from 'exceljs';
import type { ModelValues } from './devModel';

// Keep the usual precision unless it makes a different value look like 0% or 100%.
// The editor compares its text to this display value when deciding whether to commit a repair.
export function inputPercent(value: number, digits: number): number {
  const percent = value * 100;
  const rounded = Number(percent.toFixed(digits));
  if (rounded !== 0 && rounded !== 100) return rounded;
  const precise = Number(percent.toPrecision(15));
  return precise === rounded ? percent : precise;
}

// Validate the effective case, including restored edits. A tax exemption, a
// zero-cost building or a credit within a nonnegative budget can be valid.
const positive = { positive: true, share: false };
const nonnegative = { positive: false, share: false };
const share = { positive: false, share: true };

export interface InputLimit { positive: boolean; share: boolean; message: string }

export const SHARE_LIMITS = {
  gp_coinvest_pct: { ...share, message: 'Enter a GP co-invest share from 0% to 100%' },
  // Tier 2 divides by the investor share. The existing calculation uses a 1% floor.
  tier2_lp_share: { ...share, positive: true, message: 'Enter a Tier 2 investor share above 0% and up to 100%' },
  tier3_lp_share: { ...share, message: 'Enter a Tier 3 investor share from 0% to 100%' },
};
const RENTAL_LIMITS = {
  exit_cap: { ...positive, message: 'Enter an exit cap above 0%' },
  absorption_units_per_month: { ...positive, message: 'Enter a lease-up rate above zero units per month' },
  ...SHARE_LIMITS,
  tax_rate_per_100: { ...nonnegative, message: 'Enter a property tax rate of $0 or more per $100' },
  assessment_ratio: { ...nonnegative, message: 'Enter an assessment ratio of 0% or more' },
  tax_appraisal_share_of_cost: { ...nonnegative, message: 'Enter a tax appraisal of 0% of cost or more' },
  hard_cost_psf: { ...nonnegative, message: 'Enter a building cost of $0 or more per gross sq ft' },
} satisfies Partial<Record<keyof ModelValues, InputLimit>>;
type Key = keyof typeof RENTAL_LIMITS;

export function rentalLimit(key: string | undefined): InputLimit | undefined {
  return key && Object.prototype.hasOwnProperty.call(RENTAL_LIMITS, key) ? RENTAL_LIMITS[key as Key] : undefined;
}

function issue<K extends keyof ModelValues>(v: Pick<ModelValues, K>, limits: Record<K, InputLimit>) {
  for (const key of Object.keys(limits) as K[]) {
    const { positive, share, message } = limits[key];
    const value = v[key];
    if (!Number.isFinite(value) || (positive ? value <= 0 : value < 0) || (share && value > 1)) return { key, message };
  }
  return null;
}

export const partnerShareIssue = (v: Pick<ModelValues, keyof typeof SHARE_LIMITS>) => issue<keyof typeof SHARE_LIMITS>(v, SHARE_LIMITS);
export const rentalLimitIssue = (v: ModelValues) => issue<Key>(v, RENTAL_LIMITS);

function validLimit(ref: string, limit: InputLimit) {
  return `AND(ISNUMBER(${ref}),${ref}${limit.positive ? '>' : '>='}0${limit.share ? `,${ref}<=1` : ''})`;
}

export function validateLimit(cell: ExcelJS.Cell, limit: InputLimit) {
  cell.dataValidation = {
    type: 'custom', formulae: [validLimit(cell.address, limit)], allowBlank: false,
    showErrorMessage: true, errorStyle: 'stop', errorTitle: 'Invalid assumption', error: limit.message,
  };
}

// Paste bypasses Excel's input checks. Use the same bounds in the consuming formulas.
export const checkedLimit = (ref: string, limit: InputLimit) => `IF(${validLimit(ref, limit)},${ref},NA())`;
