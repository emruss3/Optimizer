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

export const OM_SALE_AUDIENCE_DETAIL: Record<OmAudience, string> = {
  lp: 'A build-and-sell case with equity funding, closing proceeds and modeled LP returns.',
  bank: 'Revolving construction funding, peak exposure and repayment from home closings.',
  mezz: 'Senior funding and closing proceeds as context for junior debt. No junior terms are modeled.',
  pref: 'Senior funding and closing proceeds as context for preferred equity. No separate preference is modeled.',
  ic: 'The land bid, projected profit, funding peaks and open diligence for the investment decision.',
};
