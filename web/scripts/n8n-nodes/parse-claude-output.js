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
  try {
    const parsed = JSON.parse(resultText);
    sourceMetadata = parsed.source_metadata || {};
    extractedProcesses = parsed.processes || [];
  } catch {
    // Fall back: strip markdown fences if LLM ignored instructions
    const fenceMatch = resultText.match(/```(?:json)?\n?([\s\S]+?)\n?```/);
    if (fenceMatch) {
      const parsed = JSON.parse(fenceMatch[1]);
      sourceMetadata = parsed.source_metadata || {};
      extractedProcesses = parsed.processes || [];
    } else {
      throw new Error('Could not parse inner JSON from Claude result');
    }
  }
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
