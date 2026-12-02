/** Capital-markets audience for a generated OM / investment deck. */

export const OM_AUDIENCES = [
  'lp',
  'bank',
  'mezz',
  'pref',
  'ic',
] as const;

export type OmAudience = (typeof OM_AUDIENCES)[number];

export const OM_AUDIENCE_LABEL: Record<OmAudience, string> = {
  lp: 'LP Investor Deck',
  bank: 'Bank Senior Debt Deck',
  mezz: 'Mezzanine Deck',
  pref: 'Preferred Equity Deck',
  ic: 'Internal IC Memo',
};

export const OM_AUDIENCE_DETAIL: Record<OmAudience, string> = {
  lp: 'Equity ask, waterfall / promote, LP IRR and multiple, business plan.',
  bank: 'Loan request, LTC / debt yield / DSCR, CapEx draw and reserves — no promote.',
  mezz: 'Senior attachment, residual equity cushion, refinance path (mezz size still unmodeled).',
  pref: 'Preference vs common, NOI / exit coverage, redemption frame (coupon still unmodeled).',
  ic: 'Decision memo: recommendation, sensitivities, open diligence — not a marketed OM.',
};

export function isOmAudience(v: string): v is OmAudience {
  return (OM_AUDIENCES as readonly string[]).includes(v);
}
