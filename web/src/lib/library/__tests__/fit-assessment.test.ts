/**
 * M6 fit assessment — unit tests.
 *
 * parseFitAssessment is pure; assessMatchFit's no-key path returns before any
 * DB or network access, so it is unit-testable too. The full mocked-fetch
 * DB-update path is covered in match.integration.test.ts.
 */

import { describe, it, expect, vi, afterEach } from 'vitest';
import { parseFitAssessment, assessMatchFit } from '../fit-assessment';

describe('parseFitAssessment', () => {
  it('parses a bare JSON strong verdict', () => {
    const result = parseFitAssessment(
      '{"verdict": "strong", "fit_score": 0.92, "rationale": "Covers all gap steps."}',
    );
    expect(result).toEqual({
      verdict: 'strong',
      fit_score: 0.92,
      rationale: 'Covers all gap steps.',
    });
  });

  it('strips markdown fences', () => {
    const result = parseFitAssessment(
      '```json\n{"verdict": "partial", "fit_score": 0.5, "rationale": "Only covers setup."}\n```',
    );
    expect(result?.verdict).toBe('partial');
    expect(result?.fit_score).toBe(0.5);
  });

  it('extracts JSON embedded in prose', () => {
    const result = parseFitAssessment(
      'Here is my assessment: {"verdict": "poor", "fit_score": 0.1, "rationale": "Different domain."} Hope that helps!',
    );
    expect(result?.verdict).toBe('poor');
  });

  it('returns null for malformed output', () => {
    expect(parseFitAssessment('I cannot assess this match.')).toBeNull();
    expect(parseFitAssessment('{"verdict": "maybe", "fit_score": 0.5}')).toBeNull();
    expect(parseFitAssessment('{"verdict": "strong", "fit_score": "high"}')).toBeNull();
    expect(parseFitAssessment('')).toBeNull();
  });

  it('clamps fit_score into [0,1] and truncates rationale to 300 chars', () => {
    const long = 'r'.repeat(400);
    const result = parseFitAssessment(
      `{"verdict": "strong", "fit_score": 1.7, "rationale": "${long}"}`,
    );
    expect(result?.fit_score).toBe(1);
    expect(result?.rationale).toHaveLength(300);

    const negative = parseFitAssessment('{"verdict": "poor", "fit_score": -0.3, "rationale": ""}');
    expect(negative?.fit_score).toBe(0);
  });
});

describe('assessMatchFit without ANTHROPIC_API_KEY', () => {
  const originalKey = process.env.ANTHROPIC_API_KEY;

  afterEach(() => {
    if (originalKey === undefined) delete process.env.ANTHROPIC_API_KEY;
    else process.env.ANTHROPIC_API_KEY = originalKey;
    vi.unstubAllGlobals();
  });

  it('is a no-op: resolves without calling fetch', async () => {
    delete process.env.ANTHROPIC_API_KEY;
    const fetchSpy = vi.fn(() => {
      throw new Error('fetch must not be called without an API key');
    });
    vi.stubGlobal('fetch', fetchSpy);

    await expect(
      assessMatchFit(['a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11']),
    ).resolves.toBeUndefined();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('is a no-op for an empty match list even with a key', async () => {
    process.env.ANTHROPIC_API_KEY = 'test-key';
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    await assessMatchFit([]);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
