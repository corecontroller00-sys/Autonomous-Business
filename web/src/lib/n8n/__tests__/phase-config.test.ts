import { describe, it, expect } from 'vitest';
import {
  getPhaseConfig,
  resolveCallbackPath,
  PHASE_NAMES,
  type PhaseName,
} from '../phase-config';

describe('phase-config', () => {
  it('defines all 10 phases (8 pipeline + retrospective + workflow_gen)', () => {
    expect(PHASE_NAMES.sort()).toEqual(
      [
        'analyze',
        'diagnose',
        'execute',
        'ingest',
        'monitor',
        'plan_revision',
        'research',
        'retrospective',
        'synthesize',
        'workflow_gen',
      ].sort(),
    );
  });

  it('every phase has sane bounds', () => {
    for (const phase of PHASE_NAMES) {
      const cfg = getPhaseConfig(phase);
      expect(cfg.maxTurns).toBeGreaterThanOrEqual(1);
      expect(cfg.maxTurns).toBeLessThanOrEqual(100);
      expect(cfg.timeoutSeconds).toBeGreaterThanOrEqual(60);
      expect(cfg.timeoutSeconds).toBeLessThanOrEqual(3600);
      expect(cfg.stuckAfterMinutes * 60).toBeGreaterThan(cfg.timeoutSeconds * 0.5);
      expect(cfg.model).toMatch(/^claude-/);
      expect(cfg.callbackPath).toMatch(/^\/api\//);
      expect(cfg.promptTemplate).toMatch(/\.md$/);
    }
  });

  it('research gets the long-turn budget', () => {
    const research = getPhaseConfig('research');
    expect(research.maxTurns).toBe(50);
    expect(research.timeoutSeconds).toBeGreaterThanOrEqual(1800);
  });

  it('resolves callback path templates', () => {
    expect(
      resolveCallbackPath('research', { submissionId: 'abc-123' }),
    ).toBe('/api/submissions/abc-123/research/callback');
    expect(
      resolveCallbackPath('monitor', { executionLogId: 'xyz' }),
    ).toBe('/api/executions/xyz/monitor/callback');
  });

  it('resolves the workflow_gen callback path from specId', () => {
    expect(resolveCallbackPath('workflow_gen', { specId: 'spec-1' })).toBe(
      '/api/workflow-specs/spec-1/callback',
    );
  });

  it('resolves the retrospective callback path with no placeholders', () => {
    // No {id} placeholders — resolveCallbackPath must be a no-op with empty ids
    expect(resolveCallbackPath('retrospective', {})).toBe(
      '/api/scheduler/retrospective/callback',
    );
  });

  it('throws on a missing id for the callback template', () => {
    expect(() =>
      resolveCallbackPath('analyze', { submissionId: 'wrong-key' }),
    ).toThrow(/processId/);
  });

  it('throws on an unknown phase', () => {
    expect(() => getPhaseConfig('nonsense' as PhaseName)).toThrow(
      /Unknown pipeline phase/,
    );
  });
});
