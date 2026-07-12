import { describe, it, expect } from 'vitest';
import { formatRetrospectivePrompt } from '../retrospective';

const SNAPSHOT = {
  periodEnd: '2026-07-10T00:00:00.000Z',
  metrics: { costs: { totalLast24h: 1.23 }, submissionsLast24h: 2 },
};

const FAILURE = {
  eventType: 'monitoring_failed',
  entityType: 'execution_log',
  stage: 'monitor',
  createdAt: '2026-07-09T12:00:00.000Z',
  metadata: { errorMessage: 'timeout' },
};

describe('formatRetrospectivePrompt', () => {
  it('includes all sections with data embedded', () => {
    const prompt = formatRetrospectivePrompt({
      snapshots: [SNAPSHOT],
      failures: [FAILURE],
    });

    // Framing + sections
    expect(prompt).toContain("reviewing an autonomous business-testing pipeline's health trends");
    expect(prompt).toContain('## Daily Health Snapshots (oldest first)');
    expect(prompt).toContain('## Recent Failure Events (newest first)');
    expect(prompt).toContain('## Instructions');
    expect(prompt).toContain('## Output Format');

    // Data embedded
    expect(prompt).toContain('period ending 2026-07-10T00:00:00.000Z');
    expect(prompt).toContain('"totalLast24h":1.23');
    expect(prompt).toContain('monitoring_failed');
    expect(prompt).toContain('stage: monitor');
    expect(prompt).toContain('timeout');

    // JSON-only output contract with the expected keys
    expect(prompt).toContain('Return ONLY a JSON object (no markdown fences):');
    expect(prompt).toContain('"summary"');
    expect(prompt).toContain('"suggestions"');
    expect(prompt).toContain('"priority"');
    expect(prompt).toContain('"observation"');
    expect(prompt).toContain('"evidence"');

    // Never-auto-applied framing is part of the prompt
    expect(prompt).toContain('never applied automatically');
  });

  it('renders placeholders when there is no data', () => {
    const prompt = formatRetrospectivePrompt({ snapshots: [], failures: [] });
    expect(prompt).toContain('No health snapshots recorded yet.');
    expect(prompt).toContain('No failure events in the review window.');
  });
});
