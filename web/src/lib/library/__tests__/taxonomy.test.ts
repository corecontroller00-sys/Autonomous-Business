import { describe, it, expect } from 'vitest';
import {
  CATEGORY_TO_FUNCTION,
  functionForCategory,
  mapGapStageToFunctions,
} from '../taxonomy';

const ALL_STEP_CATEGORIES = [
  'infrastructure',
  'tooling',
  'market_research',
  'audience_building',
  'content_creation',
  'lead_generation',
  'outreach',
  'conversion',
  'pricing',
  'fulfillment',
  'distribution',
  'retention',
  'analytics',
  'operations',
  'other',
];

const VALID_FUNCTIONS = [
  'product_development',
  'customer_acquisition',
  'monetization_pricing',
  'fulfillment_delivery',
  'retention_growth',
  'operations',
  'analytics_measurement',
  'other',
];

describe('CATEGORY_TO_FUNCTION', () => {
  it('covers all 15 step categories', () => {
    expect(Object.keys(CATEGORY_TO_FUNCTION).sort()).toEqual(
      [...ALL_STEP_CATEGORIES].sort(),
    );
  });

  it('maps only to valid business function ids', () => {
    for (const fn of Object.values(CATEGORY_TO_FUNCTION)) {
      expect(VALID_FUNCTIONS).toContain(fn);
    }
  });

  it('maps expected categories', () => {
    expect(functionForCategory('infrastructure')).toBe('product_development');
    expect(functionForCategory('tooling')).toBe('product_development');
    expect(functionForCategory('market_research')).toBe('customer_acquisition');
    expect(functionForCategory('audience_building')).toBe('customer_acquisition');
    expect(functionForCategory('lead_generation')).toBe('customer_acquisition');
    expect(functionForCategory('outreach')).toBe('customer_acquisition');
    expect(functionForCategory('conversion')).toBe('customer_acquisition');
    expect(functionForCategory('content_creation')).toBe('customer_acquisition');
    expect(functionForCategory('distribution')).toBe('customer_acquisition');
    expect(functionForCategory('pricing')).toBe('monetization_pricing');
    expect(functionForCategory('fulfillment')).toBe('fulfillment_delivery');
    expect(functionForCategory('retention')).toBe('retention_growth');
    expect(functionForCategory('operations')).toBe('operations');
    expect(functionForCategory('analytics')).toBe('analytics_measurement');
    expect(functionForCategory('other')).toBe('other');
  });

  it('falls back to other for unknown categories', () => {
    expect(functionForCategory('nonsense_category')).toBe('other');
    expect(functionForCategory('')).toBe('other');
  });
});

describe('mapGapStageToFunctions', () => {
  it('matches acquisition keywords', () => {
    expect(mapGapStageToFunctions('lead generation')).toContain('customer_acquisition');
    expect(mapGapStageToFunctions('marketing funnel')).toContain('customer_acquisition');
    expect(mapGapStageToFunctions('Launch strategy')).toContain('customer_acquisition');
  });

  it('matches pricing/monetization keywords', () => {
    expect(mapGapStageToFunctions('pricing strategy')).toContain('monetization_pricing');
    expect(mapGapStageToFunctions('monetization')).toContain('monetization_pricing');
    expect(mapGapStageToFunctions('revenue model')).toContain('monetization_pricing');
  });

  it('matches retention keywords', () => {
    expect(mapGapStageToFunctions('churn reduction')).toEqual(['retention_growth']);
    expect(mapGapStageToFunctions('user onboarding')).toContain('retention_growth');
  });

  it('matches product/build keywords', () => {
    expect(mapGapStageToFunctions('product build')).toContain('product_development');
    expect(mapGapStageToFunctions('infrastructure setup')).toContain('product_development');
  });

  it('matches fulfillment keywords', () => {
    expect(mapGapStageToFunctions('service delivery')).toContain('fulfillment_delivery');
  });

  it('matches analytics keywords', () => {
    expect(mapGapStageToFunctions('metrics tracking')).toContain('analytics_measurement');
    expect(mapGapStageToFunctions('measurement plan')).toContain('analytics_measurement');
  });

  it('matches operations keywords', () => {
    expect(mapGapStageToFunctions('hiring plan')).toEqual(['operations']);
    expect(mapGapStageToFunctions('legal and admin')).toEqual(['operations']);
  });

  it('returns multiple functions when several rules match', () => {
    const result = mapGapStageToFunctions('content marketing analytics tracking');
    expect(result).toContain('customer_acquisition');
    expect(result).toContain('analytics_measurement');
    expect(result.length).toBe(2);
  });

  it('does not duplicate a function matched by multiple keywords', () => {
    const result = mapGapStageToFunctions('lead outreach traffic audience');
    expect(result).toEqual(['customer_acquisition']);
  });

  it('returns empty array (no filter) when nothing matches', () => {
    expect(mapGapStageToFunctions('miscellaneous stuff')).toEqual([]);
    expect(mapGapStageToFunctions('')).toEqual([]);
  });

  it('is case-insensitive', () => {
    expect(mapGapStageToFunctions('PRICING')).toContain('monetization_pricing');
  });
});
