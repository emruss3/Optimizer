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
  bank: 'Loan request, LTC / debt yield / DSCR, CapEx draw and reserves.',
  mezz: 'Attachment above senior; equity cushion. Thin until mezz terms are modeled.',
  pref: 'Coupon / preference framing. Thin until pref terms are modeled.',
  ic: 'Decision memo: recommendation, key risks, open diligence and compliance.',
};

export function isOmAudience(v: string): v is OmAudience {
  return (OM_AUDIENCES as readonly string[]).includes(v);
}
