import { describe, it, expect } from 'vitest';
import { getFrameworkVariant, VARIANT_KEYS } from '../variants';

describe('Framework variants', () => {
  it('has all 7 variant keys', () => {
    expect(VARIANT_KEYS).toHaveLength(7);
    expect(VARIANT_KEYS).toEqual(
      expect.arrayContaining([
        'default',
        'default_supply',
        'content',
        'platform',
        'saas',
        'community',
        'devtool',
      ]),
    );
  });

  it('unknown key returns default variant', () => {
    const variant = getFrameworkVariant('nonexistent');
    expect(variant.key).toBe('default');
  });

  it.each(VARIANT_KEYS)('variant "%s" has ≥6 stages with name, description, keyQuestions', (key) => {
    const variant = getFrameworkVariant(key);
    expect(variant.stages.length).toBeGreaterThanOrEqual(6);
    for (const stage of variant.stages) {
      expect(stage.name).toBeTruthy();
      expect(stage.description).toBeTruthy();
      expect(stage.keyQuestions.length).toBeGreaterThanOrEqual(3);
    }
  });

  it('default variant has exactly 8 stages', () => {
    const variant = getFrameworkVariant('default');
    expect(variant.stages).toHaveLength(8);
    expect(variant.stages[0].name).toBe('Market & Audience');
    expect(variant.stages[7].name).toBe('Economics & Viability');
  });

  it('default_supply includes Supply Chain & Inventory stage', () => {
    const variant = getFrameworkVariant('default_supply');
    const stageNames = variant.stages.map((s) => s.name);
    expect(stageNames).toContain('Supply Chain & Inventory');
    expect(stageNames).toContain('Shipping & Logistics');
  });

  it('content variant replaces Traffic with Audience Building', () => {
    const variant = getFrameworkVariant('content');
    const stageNames = variant.stages.map((s) => s.name);
    expect(stageNames).toContain('Audience Building');
    expect(stageNames).not.toContain('Traffic & Attention');
    expect(stageNames).toContain('Community & Engagement');
    expect(stageNames).toContain('Monetization Diversity');
  });

  it('platform variant has two-sided acquisition stages', () => {
    const variant = getFrameworkVariant('platform');
    const stageNames = variant.stages.map((s) => s.name);
    expect(stageNames).toContain('Supply Acquisition');
    expect(stageNames).toContain('Demand Acquisition');
    expect(stageNames).toContain('Chicken-and-Egg Strategy');
    expect(stageNames).toContain('Trust & Safety');
  });

  it('saas variant has Onboarding and Expansion stages', () => {
    const variant = getFrameworkVariant('saas');
    const stageNames = variant.stages.map((s) => s.name);
    expect(stageNames).toContain('Onboarding & Activation');
    expect(stageNames).toContain('Churn Analysis & Retention');
    expect(stageNames).toContain('Expansion Revenue');
  });

  it('community variant has community-first stages before monetization', () => {
    const variant = getFrameworkVariant('community');
    const stageNames = variant.stages.map((s) => s.name);
    const communityIdx = stageNames.indexOf('Engagement & Trust Building');
    const monetizationIdx = stageNames.indexOf('Monetization Strategy');
    expect(communityIdx).toBeLessThan(monetizationIdx);
  });

  it('devtool variant has Developer Experience and Commercial Conversion', () => {
    const variant = getFrameworkVariant('devtool');
    const stageNames = variant.stages.map((s) => s.name);
    expect(stageNames).toContain('Developer Experience');
    expect(stageNames).toContain('Commercial Conversion');
    expect(stageNames).toContain('Adoption & Distribution');
  });

  it('every variant ends with Economics & Viability', () => {
    for (const key of VARIANT_KEYS) {
      const variant = getFrameworkVariant(key);
      const last = variant.stages[variant.stages.length - 1];
      expect(last.name).toBe('Economics & Viability');
    }
  });
});
