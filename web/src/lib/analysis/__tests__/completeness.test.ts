import { describe, it, expect } from 'vitest';
import {
  computePostResearchCompleteness,
  gapCreditFactor,
} from '../completeness';

describe('gapCreditFactor', () => {
  it('gives full credit for researched / resolved / resolved_by_library', () => {
    expect(gapCreditFactor('researched')).toBe(1.0);
    expect(gapCreditFactor('resolved')).toBe(1.0);
    expect(gapCreditFactor('resolved_by_library')).toBe(1.0);
  });

  it('gives half credit for partially_researched', () => {
    expect(gapCreditFactor('partially_researched')).toBe(0.5);
  });

  it('gives zero credit for open and non-researchable statuses', () => {
    expect(gapCreditFactor('open')).toBe(0);
    expect(gapCreditFactor('unresolvable')).toBe(0);
    expect(gapCreditFactor('requires_experimentation')).toBe(0);
    expect(gapCreditFactor('anything_else')).toBe(0);
  });
});

describe('computePostResearchCompleteness', () => {
  it('returns null when the process has no gaps', () => {
    expect(computePostResearchCompleteness(0.6, [])).toBeNull();
  });

  it('returns null when all gaps are still open (pre-research UI unchanged)', () => {
    const gaps = [
      { severity: 5, status: 'open' },
      { severity: 3, status: 'open' },
      { severity: 1, status: 'requires_experimentation' },
    ];
    expect(computePostResearchCompleteness(0.4, gaps)).toBeNull();
  });

  it('returns 1.0 when all gaps are fully researched', () => {
    const gaps = [
      { severity: 5, status: 'researched' },
      { severity: 2, status: 'researched' },
    ];
    // effective = 0.5 + (1 - 0.5) * 7/7 = 1.0
    expect(computePostResearchCompleteness(0.5, gaps)).toBe(1.0);
  });

  it('weights closed credit by severity for mixed gaps', () => {
    const gaps = [
      { severity: 5, status: 'researched' }, // credit 5
      { severity: 3, status: 'open' },       // credit 0
      { severity: 2, status: 'open' },       // credit 0
    ];
    // totalWeight = 10, closedCredit = 5
    // effective = 0.4 + 0.6 * 0.5 = 0.7
    expect(computePostResearchCompleteness(0.4, gaps)).toBe(0.7);
  });

  it('gives half credit for partially_researched gaps', () => {
    const gaps = [
      { severity: 4, status: 'partially_researched' }, // credit 2
      { severity: 4, status: 'open' },                 // credit 0
    ];
    // totalWeight = 8, closedCredit = 2
    // effective = 0.2 + 0.8 * 0.25 = 0.4
    expect(computePostResearchCompleteness(0.2, gaps)).toBe(0.4);
  });

  it('counts resolved_by_library as fully closed', () => {
    const gaps = [
      { severity: 3, status: 'resolved_by_library' }, // credit 3
      { severity: 3, status: 'open' },                 // credit 0
    ];
    // effective = 0.5 + 0.5 * 0.5 = 0.75
    expect(computePostResearchCompleteness(0.5, gaps)).toBe(0.75);
  });

  it('counts resolved as fully closed', () => {
    const gaps = [{ severity: 2, status: 'resolved' }];
    // effective = 0.3 + 0.7 * 1 = 1.0
    expect(computePostResearchCompleteness(0.3, gaps)).toBe(1.0);
  });

  it('rounds to 2 decimal places', () => {
    const gaps = [
      { severity: 1, status: 'researched' },
      { severity: 2, status: 'open' },
    ];
    // effective = 0.33 + 0.67 * (1/3) = 0.55333... → 0.55
    expect(computePostResearchCompleteness(0.33, gaps)).toBe(0.55);
  });

  it('clamps out-of-range originals into [0, 1]', () => {
    const gaps = [{ severity: 5, status: 'researched' }];
    // original > 1 clamps to 1 → effective 1
    expect(computePostResearchCompleteness(1.7, gaps)).toBe(1.0);
    // original < 0 clamps to 0 → effective = 0 + 1 * 1 = 1
    expect(computePostResearchCompleteness(-0.5, gaps)).toBe(1.0);
  });

  it('never exceeds 1.0', () => {
    const gaps = [
      { severity: 5, status: 'researched' },
      { severity: 5, status: 'resolved' },
    ];
    expect(computePostResearchCompleteness(0.99, gaps)).toBe(1.0);
  });
});
