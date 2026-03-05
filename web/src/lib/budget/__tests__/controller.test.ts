import { describe, it, expect } from 'vitest';
import type { BudgetCheckResult } from '../controller';

// ---------------------------------------------------------------------------
// Budget controller — type & interface tests
// ---------------------------------------------------------------------------
// The actual checkBudget / createBudgetAuthorization / recordActualSpend
// functions hit the database. Here we verify the exported types compile
// correctly and the module can be imported without side effects.
// ---------------------------------------------------------------------------

describe('BudgetCheckResult interface', () => {
  it('represents an authorized result', () => {
    const result: BudgetCheckResult = {
      authorized: true,
      remainingBudget: 500,
      cumulativeSpend: 100,
    };
    expect(result.authorized).toBe(true);
    expect(result.remainingBudget).toBe(500);
    expect(result.cumulativeSpend).toBe(100);
    expect(result.reason).toBeUndefined();
  });

  it('represents a denied result with reason', () => {
    const result: BudgetCheckResult = {
      authorized: false,
      reason: 'Budget exceeded',
      remainingBudget: 0,
      cumulativeSpend: 600,
    };
    expect(result.authorized).toBe(false);
    expect(result.reason).toBe('Budget exceeded');
  });
});

describe('budget controller module exports', () => {
  it('exports checkBudget function', async () => {
    const mod = await import('../controller');
    expect(typeof mod.checkBudget).toBe('function');
  });

  it('exports createBudgetAuthorization function', async () => {
    const mod = await import('../controller');
    expect(typeof mod.createBudgetAuthorization).toBe('function');
  });

  it('exports recordActualSpend function', async () => {
    const mod = await import('../controller');
    expect(typeof mod.recordActualSpend).toBe('function');
  });
});
