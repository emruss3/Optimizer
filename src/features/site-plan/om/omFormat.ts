/** Figures as the institutional deck writes them. A missing figure is an em dash, never $0. */

const ok = (n: number | null | undefined): n is number => n != null && Number.isFinite(n);

/** 1,234 */
export const num = (n: number | null | undefined, digits = 0): string =>
  ok(n) ? n.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits }) : '—';

/** $1,234,567; negatives in parentheses. */
export const usd = (n: number | null | undefined): string =>
  !ok(n) ? '—' : n < 0 ? `($${Math.round(Math.abs(n)).toLocaleString('en-US')})` : `$${Math.round(n).toLocaleString('en-US')}`;

/** $8.65M, $556K, $360: the compact form tables and tiles use. */
export function usdM(n: number | null | undefined, digits = 2): string {
  if (!ok(n)) return '—';
  const a = Math.abs(n);
  const body = a >= 1_000_000 ? `$${(a / 1_000_000).toFixed(a >= 100_000_000 ? Math.min(1, digits) : digits)}M`
    : a >= 10_000 ? `$${Math.round(a / 1000).toLocaleString('en-US')}K`
    : `$${Math.round(a).toLocaleString('en-US')}`;
  return n < 0 ? `(${body})` : body;
}

/** $247K: per-unit figures set large. */
export function usdK(n: number | null | undefined): string {
  if (!ok(n)) return '—';
  if (Math.abs(n) >= 1000) return `$${Math.round(n / 1000).toLocaleString('en-US')}K`;
  return usd(n);
}

/** $8.65 million: figures in running prose. */
export function usdWords(n: number | null | undefined): string {
  if (!ok(n)) return '—';
  if (Math.abs(n) >= 1_000_000) return `$${(n / 1_000_000).toFixed(2)} million`;
  return usd(n);
}

export const pct = (n: number | null | undefined, digits = 1): string =>
  ok(n) ? `${(n * 100).toFixed(digits)}%` : '—';

/** 2.19x */
export const mult = (n: number | null | undefined): string => (ok(n) ? `${n.toFixed(2)}x` : '—');

/** Sum the known amounts; null when every input is missing (never coerced to $0). */
export function sumKnown(...vals: Array<number | null | undefined>): number | null {
  let sum = 0, any = false;
  for (const v of vals) {
    if (!ok(v)) continue;
    sum += v;
    any = true;
  }
  return any ? sum : null;
}

/** "1 unit", "35 units". */
export const plural = (n: number, one: string, many = `${one}s`): string => `${num(n)} ${n === 1 ? one : many}`;

/** A model field name as a reader's phrase: soft_pct -> Soft cost allowance. */
const FIELD_WORDS: Record<string, string> = {
  soft_pct: 'Soft cost allowance',
  dev_fee_pct: 'Developer fee',
  efficiency: 'Building efficiency',
  exit_cap: 'Exit cap rate',
  rent_growth: 'Rent growth',
  expense_growth: 'Expense growth',
  vacancy: 'Vacancy allowance',
  construction_months: 'Construction period',
  absorption_units_per_month: 'Lease-up pace',
  concession_months: 'Lease-up concessions',
  hard_cost_psf: 'Hard cost per square foot',
  land_price: 'Land price',
  interest_rate: 'Loan interest rate',
  ltc: 'Loan to cost',
  trade_permits: 'trade permits',
  electric_utility: 'electric utility fees',
  impact_fees: 'impact fees',
  local_taxes: 'local taxes',
};

export function fieldWords(key: string): string {
  const k = key.trim();
  const known = FIELD_WORDS[k.toLowerCase()];
  if (known) return known;
  const words = k.replace(/_pct\b/g, ' percent').replace(/_psf\b/g, ' per square foot').replace(/_/g, ' ').trim();
  return words ? words[0]!.toUpperCase() + words.slice(1) : k;
}

/** True for a bare model field name such as `soft_pct` or `efficiency`. */
export const isFieldName = (s: string): boolean => /^[a-z][a-z0-9]*(_[a-z0-9]+)*$/.test(s.trim());
