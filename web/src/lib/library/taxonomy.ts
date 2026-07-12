/**
 * Category → business-function taxonomy (M4 library core).
 *
 * step_categories are the extraction-level taxonomy (15 ids, see
 * stepCategoryEnum in src/lib/schemas/extraction.ts); business_functions is
 * the coarser library-level grouping used for filtering and gap matching.
 */

export const CATEGORY_TO_FUNCTION: Record<string, string> = {
  infrastructure: 'product_development',
  tooling: 'product_development',
  market_research: 'customer_acquisition',
  audience_building: 'customer_acquisition',
  lead_generation: 'customer_acquisition',
  outreach: 'customer_acquisition',
  conversion: 'customer_acquisition',
  content_creation: 'customer_acquisition',
  distribution: 'customer_acquisition',
  pricing: 'monetization_pricing',
  fulfillment: 'fulfillment_delivery',
  retention: 'retention_growth',
  operations: 'operations',
  analytics: 'analytics_measurement',
  other: 'other',
};

/** Map a step category to its business function; unknown categories → 'other'. */
export function functionForCategory(cat: string): string {
  return CATEGORY_TO_FUNCTION[cat] ?? 'other';
}

const STAGE_KEYWORD_RULES: { pattern: RegExp; fn: string }[] = [
  {
    pattern: /acquisition|marketing|lead|outreach|audience|traffic|launch|content|distribution|conversion/i,
    fn: 'customer_acquisition',
  },
  { pattern: /pricing|monetiz|revenue/i, fn: 'monetization_pricing' },
  { pattern: /retention|churn|onboarding/i, fn: 'retention_growth' },
  { pattern: /product|build|develop|infra|tool/i, fn: 'product_development' },
  { pattern: /fulfill|deliver/i, fn: 'fulfillment_delivery' },
  { pattern: /analytic|metric|track|measure/i, fn: 'analytics_measurement' },
  { pattern: /hiring|legal|admin|operation/i, fn: 'operations' },
];

/**
 * Map a free-text gap stage to candidate business functions via keyword
 * rules. Returns all matching functions (a stage can hit several rules);
 * an empty array means "no filter" — search the whole library.
 */
export function mapGapStageToFunctions(stage: string): string[] {
  const matches: string[] = [];
  for (const rule of STAGE_KEYWORD_RULES) {
    if (rule.pattern.test(stage) && !matches.includes(rule.fn)) {
      matches.push(rule.fn);
    }
  }
  return matches;
}
