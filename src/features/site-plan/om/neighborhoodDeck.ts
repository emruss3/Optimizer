import type { OmDeckInput, OmSlide } from './deckModel';
import { forSaleByYear, type ForSaleResult, type ForSaleValues } from '../finance/forSaleModel';
import { saleBudget, saleDesignRows, saleStressCases, modeledSaleBasis } from '../finance/forSalePresentation';
import type { AppliedSaleEvidence } from '../finance/SaleComps';
import { pct, num, usd, usdM, mult } from './omFormat';
import { image, rect, table, text, tile, type OmPrim } from './omPrims';
import { OM_GOLD, OM_INK, OM_MUTED_TEXT, OM_RULE, OM_WASH } from './omTheme';

export interface OmSaleCase {
  values: ForSaleValues;
  result: ForSaleResult;
  supportedLand: number | null;
  askingPrice: number | null;
  landBasis: string;
  resaleSource: string;
  saleEvidence?: AppliedSaleEvidence;
}

const X = 0.65, W = 12.03;
const month = (m: number) => `Month ${m}`;
const chunks = <T,>(rows: T[], size: number): T[][] =>
  Array.from({ length: Math.ceil(rows.length / size) }, (_, n) => rows.slice(n * size, (n + 1) * size));
const short = (v: string, n: number) => v.length > n ? `${v.slice(0, n - 1).trimEnd()}…` : v;

function slide(kind: OmSlide['kind'], title: string, section: string, narrative: string, prims: OmPrim[], note?: string): OmSlide {
  return {
    kind, title, subtitle: section, narrative, ...(note ? { note } : {}),
    prims: [
      text(X, 0.35, W, 0.27, section.toUpperCase(), 12, { bold: true, track: 2 }),
      text(X, 0.81, W, 0.62, title, 33, { face: 'display', bold: true }),
      text(X, 1.59, W, 0.54, narrative, 14, { color: OM_MUTED_TEXT, leading: 1.15 }),
      ...prims,
      rect(X, 6.84, W, 0.012, OM_RULE),
      ...(note ? [text(X, 6.98, 9.2, 0.38, note, 9.5, { color: OM_MUTED_TEXT, leading: 1.1 })] : []),
      text(10.05, 6.99, 2.63, 0.2, 'PARCEL PROFORMA  /  PRELIMINARY', 8, { bold: true, align: 'right' }),
    ],
  };
}

function grid(head: string[], body: string[][], widths: number[], options: {
  x?: number; y?: number; size?: number; rowH?: number; total?: boolean; leftCols?: number[];
} = {}) {
  return table({
    x: options.x ?? X, y: options.y ?? 2.32, w: widths.reduce((a, b) => a + b, 0), colW: widths,
    rowH: options.rowH ?? 0.36, size: options.size ?? 14, head, body,
    ...(options.leftCols ? { leftCols: options.leftCols } : {}),
    ...(options.total ? { boldRows: [body.length - 1], washRows: [body.length - 1] } : {}),
  });
}

function tiles(data: Array<[string, string]>, y = 2.32) {
  const gap = 0.14, cw = (W - gap * (data.length - 1)) / data.length;
  return data.flatMap(([label, value], i) => tile(X + i * (cw + gap), y, cw, 1.3, i === 0 ? 'dark' : 'wash', value, label, 29, 12));
}

export function buildNeighborhoodSlides(input: OmDeckInput): OmSlide[] {
  const s = input.saleCase;
  const homes = input.program?.units ?? s?.values.homes;
  const noun = input.productKind === 'th' ? 'Townhomes' : 'Homes';
  const section = homes === 1 ? 'For-sale home' : 'For-sale neighborhood';
  const out: OmSlide[] = [];
  const t = s?.result.totals;

  if (s && t) {
    const { values: v, result: r } = s;
    const c = r.capital;
    const equityAudience = input.audience === 'lp' || input.audience === 'ic';
    out.push(slide('overview', input.audience === 'bank' ? 'Construction credit snapshot' : 'Investment snapshot', section,
      'A rolling construction and sales program. Closings repay the revolving loan and help fund the next starts.', [
        ...tiles([[noun + ' priced', num(v.homes)], ['Net sales', usdM(t.netSales)], ['Profit on cost', pct(t.marginOnCost)], ['Peak equity', usdM(c.peakEquity)]]),
        grid(['Acquisition decision', 'Selected case'], [
          ['Underwritten land price', usd(t.land)], ['Seller asking price', usd(s.askingPrice)],
          ['Supported land at modeled hurdle', s.supportedLand == null ? 'No supported bid' : usd(s.supportedLand)],
          ['Target profit on cost', pct(v.target_margin_on_cost)],
          ['Profit after selling costs', usd(t.profit)],
          ...(equityAudience ? [['Levered deal IRR / LP IRR', `${pct(r.returns.irr)} / ${pct(r.waterfall.lp.irr)}`]]
            : [['Peak revolving debt', usd(c.peakDebt)]]),
        ], [7.15, 4.88], { y: 3.88, total: true }),
      ], short(`Land basis: ${s.landBasis}. Pricing ${input.pricingReceipt ?? 'receipt unavailable'}.`, 145)));
  }

  const siteRows = [
    [noun + ' on plan', num(homes)], ['Site acreage', num(input.acres, 2)], ['Zoning basis', input.zoning ?? 'Not confirmed'],
    ['Homes per acre', num(input.acres && homes != null ? homes / input.acres : null, 1)],
  ];
  const map = input.media?.locator;
  const plan = input.planSvg;
  const recordedFacts = grid(['Site facts', 'Plan'], siteRows, plan || map ? [2.26, 1.56] : [7.15, 4.88], {
    x: plan || map ? 8.86 : X, leftCols: [0], size: plan || map ? 12.5 : 14,
  });
  out.push(slide('development_plan', 'The site and proposed plan', section,
    plan ? 'The selected concept plan. Dimensions and approvals remain subject to due diligence.'
      : 'The selected layout has no site-plan plate in this package.', [
      ...(plan || map ? [
        rect(X, 2.32, 7.96, 4.32, OM_WASH),
        image(X, 2.32, 7.96, 4.32, plan ? { src: plan } : map!, 'contain'),
      ] : []),
      recordedFacts,
    ], !plan && map ? short([map.caption, map.credit].filter(Boolean).join(' · '), 130) : 'Planning concept only. Not an approved subdivision or construction drawing.'));

  const street = input.media?.street ?? input.media?.approach;
  const context = plan && map && !street ? map : street;
  if (context && context.src !== input.media?.cover?.src && context.src !== input.stillDataUrl) {
    out.push(slide('location', context === map ? 'Location context' : 'Street and architecture', section,
      context === map ? 'The site in its surrounding market.' : 'Ground-level massing and proposed streetscape for the selected layout.',
      [image(X, 2.29, W, 4.38, context, 'contain')], short([context.caption, context.credit,
        context.ai ? 'AI-assisted concept, not a photograph.' : null].filter(Boolean).join(' · '), 145)));
  }

  const design = saleDesignRows(input.financials?.house_pricing);
  chunks(design, 10).forEach((part, i, all) => out.push(slide('program', all.length > 1 ? `Home mix · ${i + 1} of ${all.length}` : 'Home mix', section,
    'Assigned designs and lots carried with an area allowance are shown separately.', [
      grid(['Design on plan', 'Beds', 'Homes', 'Heated SF / home', 'Area basis'], part.map(g =>
        [short(g.label, 54), num(g.beds), num(g.homes), num(g.heatedSf), short(g.source, 38)]),
      [4.15, 0.78, 1.05, 2.32, 3.73], { size: 13, leftCols: [0, 4] }),
    ], s ? `The model uses ${num(modeledSaleBasis(s.values).sf)} weighted heated SF per home.` : undefined)));

  if (s && t) {
    const { values: v, result: r } = s;
    const c = r.capital, tl = r.timeline;
    if (r.phaseSchedule) chunks(r.phaseSchedule, 8).forEach((part, i, pages) => out.push(slide('program',
      pages.length > 1 ? `Phase assumptions · ${i + 1} of ${pages.length}` : 'Phase assumptions', 'Underwriting',
      'Phase and home-type pricing and build assumptions reconcile to the selected drawing count.', [
        grid(['Phase', 'Homes', 'Area / home', 'Base resale', 'Vertical / SF', 'Start', 'Last close'],
          part.map(({ phase: p, firstStart, lastClosing }) => [short(p.label, 27), num(p.homes), num(p.heatedSf),
            usd(p.price), usd(p.verticalPsf), month(firstStart), month(lastClosing)]), [3.05, .8, 1.35, 1.65, 1.55, 1.65, 1.98], { size: 12 }),
      ], 'For a single phase, timing still follows site readiness. See the workbook for the full monthly schedule.')));
    out.push(slide('pricing_band', 'Sales assumptions and proceeds', 'Underwriting',
      short(s.resaleSource, 175), [
        grid(['Sales bridge', 'Project', 'Per home'], [
          ['Base sale price before growth', '—', usd(modeledSaleBasis(v).price)],
          ['Gross sales at modeled closings', usd(t.revenue), usd(t.pricePerHome)],
          [`Selling costs (${pct(v.selling_cost_pct)})`, usd(-t.sellingCosts), usd(-t.sellingCosts / v.homes)],
          ['Net sales', usd(t.netSales), usd(t.netSales / v.homes)],
          ['Development cost before selling costs', usd(-t.totalCost), usd(-t.costPerHome)],
          ['Project profit', usd(t.profit), usd(t.profit / v.homes)],
        ], [6.55, 2.74, 2.74], { total: true, rowH: 0.46 }),
      ], `Modeled area: ${num(modeledSaleBasis(v).sf)} heated SF / home. Sale price growth: ${pct(v.price_growth)} / year.`));
    if (s.saleEvidence) chunks(s.saleEvidence.sales, 8).forEach((part, i, pages) => out.push(slide('pricing_band',
      pages.length > 1 ? `Selected recorded sales · ${i + 1} of ${pages.length}` : 'Selected recorded sales', 'Pricing evidence',
      `Median ${usd(s.saleEvidence!.medianPsf)} per heated SF on the selected closing set.`, [
        grid(['Address', 'Recorded close', 'Price', 'Heated SF', '$ / SF', 'Built', 'Distance'],
          part.map(x => [short(x.address, 32), x.sale_date, usd(x.sale_price), num(x.finished_sf),
            usd(x.price_psf), num(x.year_built), `${num(x.dist_mi, 2)} mi`]), [3.17, 1.6, 1.6, 1.4, 1.3, 1.2, 1.76], { size: 12 }),
      ], short(s.saleEvidence!.source, 115))));
    out.push(slide('budget', 'Development budget', 'Underwriting',
      'Selling costs are deducted from sales proceeds and are not counted again in development cost.', [
        grid(['Development use', 'Project', 'Per home'], [
          ...saleBudget(v, r).map(([k, n]) => [k, usd(n), usd(n / v.homes)]),
          ['Total development cost', usd(t.totalCost), usd(t.costPerHome)],
        ], [6.55, 2.74, 2.74], { total: true, rowH: 0.34, size: 13.5 }),
      ], 'Sitework and permit costs should be confirmed before investment approval.'));
    out.push(slide('loan_request', 'Build pace and funding peaks', 'Execution and capital',
      'Loan draws fund eligible costs. Closings pay down the loan and recycle cash into later homes.', [
        ...tiles([
          ['First closing', month(tl.firstClosing)], ['Final closing', month(tl.lastClosing)],
          ['Peak revolving debt', usdM(c.peakDebt)], ['Peak equity outstanding', usdM(c.peakEquity)],
        ]),
        grid(['Operating assumption', 'Selected case'], [
          ['Sitework period before starts', `${num(tl.siteReady)} months`],
          ['First start / last start', `${month(tl.firstStart)} / ${month(tl.lastStart)}`],
          ['Starts / closings pace', r.phaseSchedule ? 'See phase assumptions' : v.homes === 1 ? 'Single home' : `${num(v.starts_per_month, 2)} / ${num(v.sales_per_month, 2)} per month`],
          ['Modeled loan-to-cost / all-in rate', `${pct(r.facility?.terms.advance ?? v.loan_ltc)} / ${pct(r.rate, 2)}`],
          ['Peak debt month / peak equity month', `${month(c.peakDebtMonth)} / ${month(c.peakEquityMonth)}`],
          ['Peak concurrent debt + equity', usd(c.peakExposure)],
        ], [7.15, 4.88], { y: 3.84, total: true }),
      ], 'Funding peaks and cumulative equity contributions are different measures, not additive sources.'));
    if (r.facility) {
      const { terms, dueMonth, debtBeyondTerm } = r.facility;
      out.push(slide('loan_request', 'Construction facility terms', 'Execution and capital',
        `${terms.basis === 'modeled' ? 'Underwriting assumptions' : `User-identified ${terms.basis} terms`}${terms.reference ? ` · ${short(terms.reference, 90)}` : ''}.`, [
          grid(['Term', 'Selected case'], [['Borrowing cap', usd(terms.cap)], ['Advance rate', pct(terms.advance)],
            ['Equity-funded interest reserve', usd(terms.interestReserve)], ['Maturity with modeled extension', month(dueMonth)],
            ['Extension fee if exercised', usd(terms.extensionFee)], ['Debt remaining at term', debtBeyondTerm ? 'Yes · requires resolution' : 'No']],
          [7.05, 4.98], { rowH: .42 }),
        ], debtBeyondTerm ? 'Debt is projected through closing for scenario analysis. Extension or refinancing is not assured.'
          : 'Loan draws are capped before closings. Any unused interest reserve is released at payoff.'));
    }
    const annual = forSaleByYear(r);
    const sum = (key: keyof (typeof annual)[number]) => annual.reduce((a, y) => a + y[key], 0);
    const years = annual.map(y => [y.year ? `Year ${y.year}` : 'At acquisition', num(y.closings), usdM(y.netSales),
      usdM(y.draw), usdM(-y.repay), usdM(y.contribution), usdM(y.distribution), usdM(y.cf)]);
    years.push(['Project total', num(sum('closings')), usdM(sum('netSales')), usdM(sum('draw')), usdM(-sum('repay')),
      usdM(sum('contribution')), usdM(sum('distribution')), usdM(sum('cf'))]);
    chunks(years, 10).forEach((part, i, all) => out.push(slide('cashflow',
      all.length > 1 ? `Annual cash flow · ${i + 1} of ${all.length}` : 'Annual cash flow and closings', 'Execution and capital',
      'Acquisition is month zero. Net equity cash flow is distributions less equity contributions.', [
        grid(['Period', 'Closings', 'Net sales', 'Debt draws', 'Debt repaid', 'Equity in', 'Equity out', 'Equity CF'],
          part, [1.80, 0.9, 1.57, 1.57, 1.57, 1.53, 1.53, 1.56],
          { size: 12.5, total: i === all.length - 1 }),
      ], 'Rounded display. The Excel workbook carries the unrounded monthly schedule.')));

    if (input.audience === 'lp' || input.audience === 'ic') {
      if (v.homes > 1) out.push(slide('sensitivity', 'Downside sensitivity', 'Decision items',
        `Each stress changes one input. The land basis stays at ${usd(t.land)}.`, [
          grid(['Case', 'Profit', 'Profit on cost', 'Peak debt', 'Peak equity', 'Final closing'],
            saleStressCases(v, r).map(([label, x]) => [label, usdM(x.totals.profit), pct(x.totals.marginOnCost),
              usdM(x.capital.peakDebt), usdM(x.capital.peakEquity), month(x.timeline.lastClosing)]),
            [4.50, 1.42, 1.59, 1.42, 1.50, 1.60], { rowH: 0.52, size: 13 }),
        ], 'Illustrative stresses. The selected case and the three alternatives are not a probability forecast.'));
      const w = r.waterfall;
      const rows: Array<[string, number, number, number, number]> = [
        ['Project equity · before promote', c.equityIn, c.equityOut, r.returns.irr, r.returns.multiple],
        ['LP · net to investor', w.lp.invested, w.lp.distributed, w.lp.irr, w.lp.multiple],
        ['GP · including promote', w.gp.invested, w.gp.distributed, w.gp.irr, w.gp.multiple],
      ];
      out.push(slide('waterfall', 'Investor returns and waterfall', 'Equity',
        'Returns reflect the monthly contributions and distributions of the selected case.', [
          grid(['Position', 'Contributed', 'Distributed', 'IRR', 'Multiple'],
            rows.map(([label, a, b, i, m]) => [label, usd(a), usd(b), pct(i), mult(m)]), [4.72, 2.39, 2.38, 1.27, 1.27], { rowH: 0.48 }),
          ...tiles([['Modeled preferred return', pct(v.pref_rate)], ['Tier 2 IRR hurdle', pct(v.tier2_hurdle_irr)], ['GP promote', usdM(w.promote)]], 4.75),
        ], 'Modeled economics only. No investor or lender terms are represented as agreed.'));
    } else if (input.audience === 'mezz' || input.audience === 'pref') {
      out.push(slide('returns', 'Junior capital diligence', 'Capital position',
        'This case models only senior debt and common equity. It does not size, price, or repay a separate junior position.',
        [grid(['Evidence to obtain', 'Status'], [['Advance and intercreditor terms', 'Not modeled'],
          ['Coupon, accrual or distribution priority', 'Not modeled'], ['Coverage or redemption test', 'Not modeled']],
        [7.15, 4.88])], 'Use the senior funding and closing schedule as context only.'));
    }
  } else {
    out.push(slide('overview', 'Underwriting not available', section,
      input.saleBlockReason ?? 'The current plan is not priced. No financial projections are included.', []));
  }

  const diligence = input.openDiligence ?? [];
  chunks(diligence, 6).forEach((part, i, all) => out.push(slide('risks',
    all.length === 1 ? 'Open diligence' : `Open diligence · ${i + 1} of ${all.length}`, 'Decision items',
    'Open review items from the selected layout. Resolve or document each before relying on it.', [
      ...part.flatMap((finding, j) => [
        text(X + 0.1, 2.38 + j * 0.65, 0.48, 0.29, String(i * 6 + j + 1).padStart(2, '0'), 12, { color: OM_INK, bold: true }),
        text(X + 0.64, 2.38 + j * 0.65, W - 0.73, 0.49, short(finding, 240), 12.5, { leading: 1.1 }),
        rect(X, 2.94 + j * 0.65, W, 0.012, OM_GOLD),
      ]),
    ], 'Source: Code Compliance. See the project for the complete findings and evidence.')));

  const groups = new Map<string, NonNullable<OmDeckInput['floorPlans']>>();
  for (const p of input.floorPlans ?? []) {
    const id = p.home?.id ?? p.label;
    const list = groups.get(id) ?? [];
    list.push(p);
    groups.set(id, list);
  }
  const elevations = input.elevations ?? [];
  for (const group of groups.values()) {
    const name = group[0]?.home?.name ?? 'Selected home';
    const floors = [...group].sort((a, b) => (a.home?.level ?? 0) - (b.home?.level ?? 0));
    chunks(floors, 3).forEach((part, i, all) => {
      const plates = part.map(p => ({ label: p.home?.levelName ?? p.label, svg: p.svg }));
      const cw = (W - 0.16 * (plates.length - 1)) / plates.length;
      out.push({ ...slide('floor_plans', short(name, 44) + (all.length > 1 ? ` · ${i + 1} of ${all.length}` : ''), 'Design appendix / floor plans',
        input.homeAppendixLimited ? 'Representative assigned designs. Front of house is at the bottom.'
          : 'Schematic floor plans for an assigned design. Front of house is at the bottom.',
        plates.flatMap((p, j) => {
          const x = X + j * (cw + 0.16);
          return [text(x, 2.28, cw, 0.28, short(p.label, 44), 12, { bold: true }),
            image(x, 2.63, cw, 4.07, { src: p.svg }, 'contain')];
        }), 'Catalog plans are illustrative, not construction drawings.'), plates });
    });
  }
  chunks(elevations, 3).forEach((part, i, all) => {
    const plates = part.map(p => ({ label: p.label, image: p.src }));
    const cw = (W - 0.16 * (plates.length - 1)) / plates.length;
    out.push({ ...slide('elevations', all.length > 1 ? `Front elevations · ${i + 1} of ${all.length}` : 'Front elevations', 'Design appendix',
      'Catalog exterior studies for assigned designs.', plates.flatMap((p, j) => {
        const x = X + j * (cw + 0.16);
        return [text(x, 2.32, cw, 0.29, short(p.label, 42), 12, { bold: true }),
          image(x, 2.68, cw, 3.94, { src: p.image }, 'contain')];
      }), 'Illustrations are not as-built photography.'), plates });
  });
  return out;
}
