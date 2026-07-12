import { describe, it, expect } from 'vitest';

// Test the pure logic of percent change calculation and threshold
describe('regression detection logic', () => {
  function isRegression(currentValue: number, priorValue: number, threshold = -10): boolean {
    if (priorValue === 0) return false;
    const percentChange = ((currentValue - priorValue) / Math.abs(priorValue)) * 100;
    return percentChange < threshold;
  }

  it('detects regression when current is 15% worse', () => {
    expect(isRegression(85, 100)).toBe(true);
  });

  it('does not flag small decline as regression', () => {
    expect(isRegression(95, 100)).toBe(false);
  });

  it('does not flag improvement as regression', () => {
    expect(isRegression(110, 100)).toBe(false);
  });

  it('does not flag exact threshold as regression', () => {
    expect(isRegression(90, 100)).toBe(false);
  });

  it('handles zero prior value without error', () => {
    expect(isRegression(10, 0)).toBe(false);
  });

  it('detects regression with small values', () => {
    // From 50 to 40 is a 20% decline
    expect(isRegression(40, 50)).toBe(true);
  });

  it('does not flag increase as regression', () => {
    // From 50 to 70 is a 40% increase
    expect(isRegression(70, 50)).toBe(false);
  });

  it('detects large regression', () => {
    // From 100 to 10 is a 90% decline
    expect(isRegression(10, 100)).toBe(true);
  });

  it('handles negative prior value correctly', () => {
    // If prior is -50 and current is -70, percent change = ((-70 - -50) / |-50|) * 100 = -40%
    expect(isRegression(-70, -50)).toBe(true);
  });
});

describe('oscillation detection logic', () => {
  function isOscillating(recommendations: string[]): boolean {
    if (recommendations.length < 3) return false;
    return recommendations[0] === recommendations[2] && recommendations[0] !== recommendations[1];
  }

  it('detects A->B->A oscillation', () => {
    expect(isOscillating(['tweak', 'pivot', 'tweak'])).toBe(true);
  });

  it('does not flag consistent recommendations', () => {
    expect(isOscillating(['tweak', 'tweak', 'tweak'])).toBe(false);
  });

  it('does not flag too few iterations', () => {
    expect(isOscillating(['tweak', 'pivot'])).toBe(false);
  });

  it('detects pivot->tweak->pivot pattern', () => {
    expect(isOscillating(['pivot', 'tweak', 'pivot'])).toBe(true);
  });

  it('detects research->tweak->research pattern', () => {
    expect(isOscillating(['research', 'tweak', 'research'])).toBe(true);
  });

  it('does not flag progressive sequence', () => {
    expect(isOscillating(['tweak', 'pivot', 'abandon'])).toBe(false);
  });
});
