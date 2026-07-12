const sshResult = $input.first().json;

// Guard: SSH command failed (non-zero exit code)
if (sshResult.code !== 0) {
  throw new Error(
    `Claude CLI failed with exit code ${sshResult.code}. ` +
    `stderr: ${(sshResult.stderr || '').slice(0, 300)}. ` +
    `stdout: ${(sshResult.stdout || '').slice(0, 300)}`
  );
}

const stdout = (sshResult.stdout || '').trim();
const startTime = new Date($('Update to Processing').first().json.processing_started_at || Date.now()).getTime();
const extractionDurationMs = Date.now() - startTime;

let sourceMetadata;
let extractedProcesses;
try {
  // Claude CLI --output-format json returns { "type": "result", "result": "<text>" }
  const outer = JSON.parse(stdout);
  const resultText = (typeof outer.result === 'string') ? outer.result : stdout;

  // Try direct parse first
  let parsed;
  try {
    parsed = JSON.parse(resultText);
  } catch {
    // Fall back 1: strip markdown fences
    const fenceMatch = resultText.match(/```(?:json)?\n?([\s\S]+?)\n?```/);
    if (fenceMatch) {
      try { parsed = JSON.parse(fenceMatch[1]); } catch {}
    }
    // Fall back 2: extract JSON object from text with preamble
    // Find first { that looks like our expected JSON structure
    if (!parsed) {
      const jsonStart = resultText.indexOf('{"source_metadata"');
      if (jsonStart >= 0) {
        // Find matching closing brace by counting braces
        let depth = 0;
        let jsonEnd = -1;
        for (let i = jsonStart; i < resultText.length; i++) {
          if (resultText[i] === '{') depth++;
          else if (resultText[i] === '}') { depth--; if (depth === 0) { jsonEnd = i + 1; break; } }
        }
        if (jsonEnd > jsonStart) {
          try { parsed = JSON.parse(resultText.slice(jsonStart, jsonEnd)); } catch {}
        }
      }
    }
    // Fall back 3: find any top-level JSON object with source_metadata key
    if (!parsed) {
      const anyJsonMatch = resultText.match(/\{[\s\S]*"source_metadata"[\s\S]*"processes"[\s\S]*\}/);
      if (anyJsonMatch) {
        try { parsed = JSON.parse(anyJsonMatch[0]); } catch {}
      }
    }
    if (!parsed) {
      throw new Error('Could not parse inner JSON from Claude result');
    }
  }
  sourceMetadata = parsed.source_metadata || {};
  extractedProcesses = parsed.processes || [];
} catch (e) {
  throw new Error(`Claude output parse failed: ${e.message}. stdout (first 500): ${stdout.slice(0, 500)}`);
}

const ytdlp = $('Parse yt-dlp Output').first().json;
const webhook = $('Webhook').first().json.body;
const sourceDocId = $('Persist Source Document').first().json.id;

return [{
  json: {
    submissionId: webhook.submission_id,
    videoId: ytdlp.videoId,
    sourceDocumentId: sourceDocId,
    sourceMetadata,
    processes: extractedProcesses,
    extractionDurationMs
  }
}];
