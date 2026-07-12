import { describe, it, expect } from 'vitest';
import { pickWinner, type VariantMetrics } from '../experiments';

function variant(
  playbookId: string,
  metrics: [string, number, boolean?][],
): VariantMetrics {
  return {
    playbookId,
    metrics: metrics.map(([name, value, significant]) => ({
      name,
      value,
      significant: significant ?? false,
    })),
  };
}

describe('pickWinner', () => {
  it('picks a clear winner on the first shared metric', () => {
    const result = pickWinner([
      variant('a', [['conversion_rate', 2.0]]),
      variant('b', [['conversion_rate', 4.0]]),
    ]);
    expect(result).toEqual({ winnerId: 'b' });
  });

  it('uses the FIRST shared metric, not later ones', () => {
    const result = pickWinner([
      // 'clicks' is first for variant a but b lacks it → shared = signups
      variant('a', [['clicks', 100], ['signups', 10]]),
      variant('b', [['signups', 30], ['revenue', 500]]),
    ]);
    expect(result).toEqual({ winnerId: 'b' });
  });

  it('returns inconclusive when values tie within 5%', () => {
    const result = pickWinner([
      variant('a', [['conversion_rate', 100]]),
      variant('b', [['conversion_rate', 96]]), // 4% below → tie
    ]);
    expect(result).toBe('inconclusive');
  });

  it('concludes when the margin exceeds 5%', () => {
    const result = pickWinner([
      variant('a', [['conversion_rate', 100]]),
      variant('b', [['conversion_rate', 94]]), // 6% below → clear
    ]);
    expect(result).toEqual({ winnerId: 'a' });
  });

  it('returns inconclusive on exact ties (including zeros)', () => {
    expect(
      pickWinner([variant('a', [['m', 0]]), variant('b', [['m', 0]])]),
    ).toBe('inconclusive');
    expect(
      pickWinner([variant('a', [['m', 5]]), variant('b', [['m', 5]])]),
    ).toBe('inconclusive');
  });

  it('returns inconclusive when no metric is shared by all variants', () => {
    const result = pickWinner([
      variant('a', [['clicks', 100]]),
      variant('b', [['signups', 30]]),
    ]);
    expect(result).toBe('inconclusive');
  });

  it('prefers statistically significant rows within a variant', () => {
    const result = pickWinner([
      // Non-significant 100 is ignored in favor of the significant 50
      variant('a', [
        ['conversion_rate', 100, false],
        ['conversion_rate', 50, true],
      ]),
      variant('b', [['conversion_rate', 60, true]]),
    ]);
    expect(result).toEqual({ winnerId: 'b' });
  });

  it('falls back to the first row when no row is significant', () => {
    const result = pickWinner([
      variant('a', [
        ['conversion_rate', 100, false],
        ['conversion_rate', 50, false],
      ]),
      variant('b', [['conversion_rate', 60, false]]),
    ]);
    expect(result).toEqual({ winnerId: 'a' });
  });

  it('handles three variants and requires the metric on all of them', () => {
    const result = pickWinner([
      variant('a', [['signups', 10]]),
      variant('b', [['signups', 30]]),
      variant('c', [['signups', 20]]),
    ]);
    expect(result).toEqual({ winnerId: 'b' });

    const missing = pickWinner([
      variant('a', [['signups', 10]]),
      variant('b', [['signups', 30]]),
      variant('c', [['revenue', 20]]),
    ]);
    expect(missing).toBe('inconclusive');
  });

  it('is inconclusive with fewer than two variants', () => {
    expect(pickWinner([variant('a', [['m', 1]])])).toBe('inconclusive');
    expect(pickWinner([])).toBe('inconclusive');
  });
});
