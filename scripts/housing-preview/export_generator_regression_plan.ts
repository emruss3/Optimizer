/** Export the plan that owns the catalog feature replay under test. */
import { writeFileSync } from 'node:fs';
import { PORTFOLIO_FLOOR_PLANS } from '../../src/features/site-plan/housing/portfolioFloorPlans';

const [slug, output] = process.argv.slice(2);
if (!['br01', 'br02'].includes(slug ?? '') || !output || !PORTFOLIO_FLOOR_PLANS[slug!]) {
  throw new Error('Expected br01 or br02 and an output file');
}
writeFileSync(output, JSON.stringify(PORTFOLIO_FLOOR_PLANS[slug!]!, null, 2) + '\n');
