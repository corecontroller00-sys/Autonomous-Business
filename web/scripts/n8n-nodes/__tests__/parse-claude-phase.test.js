import { describe, it, expect } from 'vitest';
import { parseClaudePhaseOutput } from '../parse-claude-phase.js';

/** Build a Claude CLI --output-format json envelope around a result string. */
function envelope(resultText, overrides = {}) {
  return JSON.stringify({
    type: 'result',
    subtype: 'success',
    is_error: false,
    result: resultText,
    total_cost_usd: 0.0421,
    duration_ms: 15230,
    num_turns: 3,
    modelUsage: { 'claude-sonnet-4-6': { inputTokens: 1000, outputTokens: 500 } },
    session_id: 'abc-123',
    ...overrides,
  });
}

const ids = { submission_id: 'sub-1', process_id: 'proc-1' };

describe('parseClaudePhaseOutput', () => {
  it('parses a clean JSON result and spreads it at the top level', () => {
    const out = parseClaudePhaseOutput({
      stdout: envelope('{"gaps": [{"id": 1}], "confidence": 0.9}'),
      exitCode: 0,
      stderr: '',
      idPassthrough: ids,
    });

    expect(out.error).toBeUndefined();
    expect(out.gaps).toEqual([{ id: 1 }]);
    expect(out.confidence).toBe(0.9);
    expect(out.submission_id).toBe('sub-1');
    expect(out.process_id).toBe('proc-1');
    expect(out.metadata).toEqual({
      total_cost_usd: 0.0421,
      model_version: 'claude-sonnet-4-6',
      duration_ms: 15230,
      num_turns: 3,
    });
  });

  it('parses a result wrapped in ```json fences', () => {
    const out = parseClaudePhaseOutput({
      stdout: envelope('```json\n{"report": {"status": "on_track"}}\n```'),
      exitCode: 0,
      stderr: '',
      idPassthrough: ids,
    });

    expect(out.error).toBeUndefined();
    expect(out.report).toEqual({ status: 'on_track' });
    expect(out.submission_id).toBe('sub-1');
  });

  it('parses a result with preamble text before the JSON', () => {
    const out = parseClaudePhaseOutput({
      stdout: envelope(
        'Here is the analysis you asked for:\n\n{"summary": "looks {good}", "score": 7}\n\nLet me know if you need more.',
      ),
      exitCode: 0,
      stderr: '',
      idPassthrough: ids,
    });

    expect(out.error).toBeUndefined();
    expect(out.summary).toBe('looks {good}');
    expect(out.score).toBe(7);
  });

  it('fails with a specific message on error_max_turns envelopes', () => {
    const out = parseClaudePhaseOutput({
      stdout: envelope('', { subtype: 'error_max_turns', is_error: true, num_turns: 5 }),
      exitCode: 0,
      stderr: '',
      idPassthrough: ids,
    });

    expect(out.error).toBe(true);
    expect(out.error_message).toContain('error_max_turns');
    expect(out.error_message).toContain('5');
    expect(out.raw_output_preview.length).toBeLessThanOrEqual(500);
    expect(out.submission_id).toBe('sub-1');
  });

  it('fails with a specific message on is_error envelopes', () => {
    const out = parseClaudePhaseOutput({
      stdout: envelope('Something went wrong upstream', {
        is_error: true,
        subtype: 'error_during_execution',
      }),
      exitCode: 0,
      stderr: '',
      idPassthrough: ids,
    });

    expect(out.error).toBe(true);
    expect(out.error_message).toContain('is_error=true');
    expect(out.error_message).toContain('error_during_execution');
  });

  it('reports timeout for empty stdout with exit code 124', () => {
    const out = parseClaudePhaseOutput({
      stdout: '',
      exitCode: 124,
      stderr: '',
      idPassthrough: ids,
    });

    expect(out.error).toBe(true);
    expect(out.error_message).toContain('timed out');
    expect(out.error_message).toContain('124');
    expect(out.submission_id).toBe('sub-1');
  });

  it('reports nonzero exit code with stderr', () => {
    const out = parseClaudePhaseOutput({
      stdout: 'partial output',
      exitCode: 1,
      stderr: 'claude: command not found',
      idPassthrough: ids,
    });

    expect(out.error).toBe(true);
    expect(out.error_message).toContain('exit code 1');
    expect(out.error_message).toContain('claude: command not found');
    expect(out.raw_output_preview).toBe('partial output');
  });

  it('detects truncated JSON (brace imbalance) as a distinct failure', () => {
    const out = parseClaudePhaseOutput({
      stdout: envelope('{"gaps": [{"id": 1}, {"id": 2}, {"id": 3'),
      exitCode: 0,
      stderr: '',
      idPassthrough: ids,
    });

    expect(out.error).toBe(true);
    expect(out.error_message).toContain('truncated');
  });

  it('fails with a parse message on non-JSON result text', () => {
    const out = parseClaudePhaseOutput({
      stdout: envelope('I was unable to complete the analysis.'),
      exitCode: 0,
      stderr: '',
      idPassthrough: ids,
    });

    expect(out.error).toBe(true);
    expect(out.error_message).toContain('Could not parse JSON');
  });

  it('never clobbers idPassthrough keys with parsed keys', () => {
    const out = parseClaudePhaseOutput({
      stdout: envelope(
        '{"submission_id": "EVIL-OVERRIDE", "process_id": "ALSO-EVIL", "payload": true}',
      ),
      exitCode: 0,
      stderr: '',
      idPassthrough: ids,
    });

    expect(out.error).toBeUndefined();
    expect(out.submission_id).toBe('sub-1');
    expect(out.process_id).toBe('proc-1');
    expect(out.payload).toBe(true);
  });

  it('falls back to treating raw stdout as result text when there is no envelope', () => {
    const out = parseClaudePhaseOutput({
      stdout: '{"direct": "output"}',
      exitCode: 0,
      stderr: '',
      idPassthrough: ids,
    });

    expect(out.error).toBeUndefined();
    expect(out.direct).toBe('output');
    expect(out.metadata).toEqual({
      total_cost_usd: null,
      model_version: null,
      duration_ms: null,
      num_turns: null,
    });
  });

  it('truncates raw_output_preview to 500 chars', () => {
    const out = parseClaudePhaseOutput({
      stdout: 'x'.repeat(2000),
      exitCode: 1,
      stderr: 'boom',
      idPassthrough: ids,
    });

    expect(out.error).toBe(true);
    expect(out.raw_output_preview).toHaveLength(500);
  });
});
