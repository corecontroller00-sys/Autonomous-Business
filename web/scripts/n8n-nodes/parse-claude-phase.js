// Generalized Claude CLI output parser for all pipeline phases.
//
// Generalization of parse-claude-output.js (INGEST-specific). Pure function —
// no n8n globals — so it is unit-testable with vitest and embeddable in an
// n8n Code node (see the wrapper snippet at the bottom of this file).
//
// Input:  { stdout, exitCode, stderr, idPassthrough }
//   stdout        — raw stdout from the SSH node running claude-*.sh
//                   (Claude CLI --output-format json envelope, usually)
//   exitCode      — SSH command exit code (124 = timeout)
//   stderr        — raw stderr from the SSH node
//   idPassthrough — object of ids (submission_id, process_id, ...) that must
//                   survive to the callback unclobbered
//
// Success: { ...parsedResultObject, metadata: { total_cost_usd, model_version,
//            duration_ms, num_turns }, ...idPassthrough }
//   Parsed keys are spread at the TOP level (n8n lesson: never nest under a
//   key). idPassthrough is spread LAST so parsed keys can never clobber ids.
//
// Failure: { error: true, error_message, raw_output_preview, ...idPassthrough }

/**
 * Scan `text` from the first `{` and extract the first balanced top-level
 * JSON object, tracking string literals and escapes so braces inside strings
 * don't confuse the depth counter.
 *
 * Returns { json: string | null, truncated: boolean }.
 * `truncated` is true when an object was opened but never closed — a strong
 * signal that the Claude result text was cut off mid-JSON.
 */
function extractBalancedObject(text) {
  const start = text.indexOf('{');
  if (start < 0) return { json: null, truncated: false };

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return { json: text.slice(start, i + 1), truncated: false };
    }
  }

  // Opened an object (or was mid-string) and hit end of text without closing.
  return { json: null, truncated: true };
}

/**
 * Try to parse a JSON object out of Claude's result text using the fallback
 * strategies from the hardened INGEST parser (kept generic — no
 * phase-specific key regexes):
 *   1. direct JSON.parse
 *   2. strip markdown code fences (```json ... ```)
 *   3. brace-counting scan from the first `{`
 *
 * Returns { parsed: object } on success or { truncated: boolean } on failure.
 */
function parseResultText(resultText) {
  // Strategy 1: direct parse
  try {
    return { parsed: JSON.parse(resultText) };
  } catch {
    // fall through
  }

  // Strategy 2: markdown fence strip
  const fenceMatch = resultText.match(/```(?:json)?\s*\n?([\s\S]+?)\n?\s*```/);
  if (fenceMatch) {
    try {
      return { parsed: JSON.parse(fenceMatch[1]) };
    } catch {
      // fall through
    }
  }

  // Strategy 3: balanced-brace scan from first `{` (handles preamble text)
  const scan = extractBalancedObject(resultText);
  if (scan.json != null) {
    try {
      return { parsed: JSON.parse(scan.json) };
    } catch {
      // fall through
    }
  }

  return { truncated: scan.truncated };
}

/**
 * Parse the full output of a Claude CLI phase run.
 * See file header for the input/output contract.
 */
function parseClaudePhaseOutput(input) {
  const raw = input || {};
  const idPassthrough = raw.idPassthrough || {};
  const stdout = (raw.stdout || '').trim();
  const stderr = (raw.stderr || '').trim();
  const exitCode = raw.exitCode == null ? 0 : raw.exitCode;

  const fail = (message) => ({
    error: true,
    error_message: message,
    raw_output_preview: stdout.slice(0, 500),
    ...idPassthrough,
  });

  // 1. Empty stdout — distinguish timeout (exit 124) from generic emptiness
  if (!stdout) {
    if (exitCode === 124) {
      return fail('Claude CLI timed out (exit code 124) — empty stdout');
    }
    return fail(
      `Empty stdout from Claude CLI (exit code ${exitCode})` +
        (stderr ? `. stderr: ${stderr.slice(0, 300)}` : ''),
    );
  }

  // 2. Non-zero exit code (SSH exit-code guard)
  if (exitCode !== 0) {
    return fail(
      `Claude CLI failed with exit code ${exitCode}. ` +
        `stderr: ${stderr.slice(0, 300)}. stdout: ${stdout.slice(0, 300)}`,
    );
  }

  // 3. Unwrap the Claude CLI --output-format json envelope:
  //    { type: 'result', result: '<text>', total_cost_usd, is_error, subtype, ... }
  //    If stdout isn't the envelope (e.g. plain-text output mode), treat the
  //    whole stdout as the result text.
  let outer = null;
  try {
    outer = JSON.parse(stdout);
  } catch {
    outer = null;
  }

  const isEnvelope = outer != null && typeof outer === 'object' && !Array.isArray(outer);

  const metadata = {
    total_cost_usd: isEnvelope && outer.total_cost_usd != null ? outer.total_cost_usd : null,
    model_version:
      isEnvelope
        ? outer.model ??
          (outer.modelUsage && typeof outer.modelUsage === 'object'
            ? Object.keys(outer.modelUsage)[0] ?? null
            : null)
        : null,
    duration_ms: isEnvelope && outer.duration_ms != null ? outer.duration_ms : null,
    num_turns: isEnvelope && outer.num_turns != null ? outer.num_turns : null,
  };

  // 4. Envelope-level errors
  if (isEnvelope && outer.subtype === 'error_max_turns') {
    return fail(
      `Claude CLI hit max turns (subtype=error_max_turns, num_turns=${outer.num_turns ?? 'unknown'})`,
    );
  }
  if (isEnvelope && outer.is_error) {
    return fail(
      `Claude CLI reported an error (is_error=true, subtype=${outer.subtype ?? 'unknown'}): ` +
        `${typeof outer.result === 'string' ? outer.result.slice(0, 300) : ''}`,
    );
  }

  const resultText =
    isEnvelope && typeof outer.result === 'string' ? outer.result : stdout;

  // 5. Parse the inner JSON with fallback strategies
  const attempt = parseResultText(resultText);

  if (!attempt.parsed) {
    if (attempt.truncated) {
      return fail(
        'Claude result text appears truncated — JSON ends mid-object (unbalanced braces). ' +
          'Likely output token limit hit.',
      );
    }
    return fail('Could not parse JSON from Claude result text');
  }

  if (typeof attempt.parsed !== 'object' || Array.isArray(attempt.parsed)) {
    return fail('Claude result parsed but is not a JSON object');
  }

  // 6. Success — parsed keys at TOP level, idPassthrough spread LAST so it
  //    can never be clobbered by parsed keys.
  return {
    ...attempt.parsed,
    metadata,
    ...idPassthrough,
  };
}

// Guarded so this file can be pasted verbatim into an n8n Code node
// (where `module` is not defined) while remaining requireable in tests.
if (typeof module !== 'undefined') {
  module.exports = { parseClaudePhaseOutput, parseResultText, extractBalancedObject };
}

/* ============================================================================
 * n8n CODE-NODE WRAPPER
 * ----------------------------------------------------------------------------
 * The generator script embeds this ENTIRE file into a Code node (n8n Code
 * nodes cannot require local files), then appends the 3 lines below.
 * Adjust the idPassthrough keys / upstream node name per phase workflow:
 *
 * const ssh = $input.first().json;
 * const out = parseClaudePhaseOutput({ stdout: ssh.stdout, exitCode: ssh.code, stderr: ssh.stderr, idPassthrough: { submission_id: $('Build Prompt').first().json.submission_id } });
 * return [{ json: out }];
 * ============================================================================ */
