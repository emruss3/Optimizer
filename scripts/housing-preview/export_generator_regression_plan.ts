/** Export the plan and optional drawings for a pinned catalog feature replay. */
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import PortfolioPlanDiagram from '../../src/features/site-plan/housing/PortfolioPlanDiagram';
import { portfolioPlanForRevision, PORTFOLIO_FLOOR_PLANS } from '../../src/features/site-plan/housing/portfolioFloorPlans';

const [slug, output, revision] = process.argv.slice(2);
const plan = slug && (revision ? portfolioPlanForRevision(slug, revision) : PORTFOLIO_FLOOR_PLANS[slug]);
if (!slug || !output || !plan) {
  throw new Error('Expected a registered catalog home slug and an output file');
}
writeFileSync(output, JSON.stringify(plan, null, 2) + '\n');
if (revision) {
  plan.floors.forEach((floor, i) => {
    const name = `${slug.toUpperCase()} · catalog v${revision}`;
    const markup = renderToStaticMarkup(createElement(PortfolioPlanDiagram, { name, floor }));
    writeFileSync(join(dirname(output), `floor-${i+1}.svg`), markup + '\n');
  });
}
